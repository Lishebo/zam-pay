// ============================================
// Checkout Service - one payment link per merchant reference
// ============================================

import { randomBytes } from 'crypto';
import { CheckoutSession, Prisma, PrismaClient } from '@prisma/client';
import { config } from '../config';
import { PaymentResponse, Provider } from '../types/payment';
import { CheckoutError, DuplicateReferenceError } from '../utils/errors';
import { paymentService } from './payment.service';

const prisma = new PrismaClient();

const LINK_LIFETIME_MS = 30 * 60 * 1000; // 30 minutes
const MAX_ATTEMPTS = 5;

// The only outcomes that allow another attempt: the provider has confirmed that
// the customer was not charged. TIMEOUT is one of them, because it means the
// provider closed the request before the customer approved it. A provider that
// does not answer us leaves the payment PENDING instead.
const NOT_CHARGED = ['FAILED', 'CANCELLED', 'TIMEOUT'];

export type CheckoutStatus =
  | 'OPEN' // Waiting for the customer to pay, or to try again
  | 'PENDING' // A payment was started and may still go through
  | 'PAID'
  | 'FAILED' // Every allowed attempt failed
  | 'EXPIRED'; // Not paid in time

export interface CheckoutRequest {
  amount: number;
  reference: string;
  description?: string;
}

export interface Checkout {
  checkoutId: string;
  url: string;
  status: CheckoutStatus;
  amount: number;
  currency: string;
  reference: string;
  description?: string;
  expiresAt: Date;
  /** The payment that decides the status: the one that may charge, or the last failed one */
  payment?: PaymentResponse;
}

export class CheckoutService {
  /**
   * Create a checkout, or return the one that already has this reference.
   * Asking again also reopens a link that has expired.
   */
  async create(request: CheckoutRequest, merchantApiKey: string): Promise<Checkout> {
    const { amount, reference, description } = request;

    // A payment made without a link already uses this reference
    const existingPayment = await prisma.transaction.findUnique({
      where: { merchantApiKey_externalId: { merchantApiKey, externalId: reference } },
    });
    if (existingPayment && !existingPayment.checkoutSessionId) {
      throw new DuplicateReferenceError(reference);
    }

    const expiresAt = new Date(Date.now() + LINK_LIFETIME_MS);
    try {
      const session = await prisma.checkoutSession.create({
        data: {
          token: randomBytes(32).toString('base64url'),
          merchantApiKey,
          reference,
          amount,
          description,
          expiresAt,
        },
      });
      return this.describe(session);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error;
      }
    }

    let session = await prisma.checkoutSession.findUniqueOrThrow({
      where: { merchantApiKey_reference: { merchantApiKey, reference } },
    });
    if (session.amount !== amount || session.description !== (description ?? null)) {
      throw new DuplicateReferenceError(reference);
    }
    if (session.expiresAt <= new Date()) {
      session = await prisma.checkoutSession.update({
        where: { id: session.id },
        data: { expiresAt },
      });
    }
    return this.describe(session);
  }

  /** For the merchant's server */
  async getForMerchant(checkoutId: string, merchantApiKey: string): Promise<Checkout> {
    const session = await prisma.checkoutSession.findFirst({
      where: { id: checkoutId, merchantApiKey },
    });
    if (!session) throw new CheckoutError('NOT_FOUND', 'Checkout not found', 404);
    return this.describe(session);
  }

  /** For the customer's browser, which only has the token from the link */
  async getForCustomer(token: string): Promise<Checkout> {
    return this.describe(await this.findByToken(token));
  }

  /**
   * Charge the customer, unless this checkout already has a payment that went
   * through or still might. In that case the existing payment is returned.
   */
  async pay(token: string, provider: Provider, phoneNumber: string): Promise<Checkout> {
    const session = await this.findByToken(token);
    const { checkout, attempts } = await this.inspect(session);

    if (checkout.status === 'PAID' || checkout.status === 'PENDING') return checkout;
    if (checkout.status === 'EXPIRED') {
      throw new CheckoutError('CHECKOUT_EXPIRED', 'This payment link has expired', 410);
    }
    if (checkout.status === 'FAILED') {
      throw new CheckoutError(
        'TOO_MANY_ATTEMPTS',
        'This payment link has been tried too many times',
        409
      );
    }

    // Each attempt has a predictable reference, so requests that arrive together
    // compete for the same one and the database lets only one of them charge.
    // The number must come from the same read that found nothing to wait for:
    // counting again here could include another request's attempt and skip past it.
    const externalId = attempts === 0 ? session.reference : `${session.reference}-try${attempts + 1}`;

    try {
      await paymentService.initiatePayment(
        {
          provider,
          phoneNumber,
          amount: session.amount,
          currency: 'ZMW',
          externalId,
          payerMessage: session.description || `Payment ${session.reference}`,
        },
        session.merchantApiKey,
        session.id
      );
    } catch (error) {
      if (!(error instanceof DuplicateReferenceError)) throw error;
      // Another request took this attempt first. If it came from this checkout
      // its payment is the answer; otherwise the reference is used elsewhere.
    }

    const started = await prisma.transaction.findFirst({
      where: { checkoutSessionId: session.id, externalId },
    });
    if (!started) throw new DuplicateReferenceError(externalId);
    return this.describe(session);
  }

  private async findByToken(token: string): Promise<CheckoutSession> {
    const session = await prisma.checkoutSession.findUnique({ where: { token } });
    if (!session) throw new CheckoutError('NOT_FOUND', 'This payment link is not valid', 404);
    return session;
  }

  private async describe(session: CheckoutSession): Promise<Checkout> {
    return (await this.inspect(session)).checkout;
  }

  /** Work out where a checkout stands, asking the provider about an unfinished payment. */
  private async inspect(
    session: CheckoutSession
  ): Promise<{ checkout: Checkout; attempts: number }> {
    const attempts = await prisma.transaction.findMany({
      where: { checkoutSessionId: session.id },
      orderBy: { createdAt: 'asc' },
    });
    const current =
      attempts.find((attempt) => !NOT_CHARGED.includes(attempt.status)) ??
      attempts[attempts.length - 1];
    const payment = current && (await paymentService.getTransactionStatus(current.id));

    let status: CheckoutStatus;
    if (payment?.status === 'SUCCESSFUL') status = 'PAID';
    else if (payment && !NOT_CHARGED.includes(payment.status)) status = 'PENDING';
    else if (attempts.length >= MAX_ATTEMPTS) status = 'FAILED';
    else if (session.expiresAt <= new Date()) status = 'EXPIRED';
    else status = 'OPEN';

    const checkout: Checkout = {
      checkoutId: session.id,
      // After the # so that browsers do not send the token to servers, where it
      // would end up in access logs.
      url: `${config.checkoutUrl}/#${session.token}`,
      status,
      amount: session.amount,
      currency: 'ZMW',
      reference: session.reference,
      description: session.description ?? undefined,
      expiresAt: session.expiresAt,
      payment,
    };
    return { checkout, attempts: attempts.length };
  }
}

export const checkoutService = new CheckoutService();

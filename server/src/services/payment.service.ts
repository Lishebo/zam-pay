// ============================================
// Payment Service - Core Business Logic
// ============================================

import { Prisma, PrismaClient, Transaction } from '@prisma/client';
import {
  PaymentRequest,
  PaymentResponse,
  ProviderPaymentResult,
  TransactionStatus,
  Provider,
} from '../types/payment';
import { getProvider } from '../providers/factory';
import { normalizePhone, detectProvider } from '../utils/phone';
import { generateUUID } from '../utils/crypto';
import { DuplicateReferenceError } from '../utils/errors';
import { logger } from '../config/logger';

const prisma = new PrismaClient();

const UNFINISHED: string[] = ['INITIATED', 'PENDING'];

export class PaymentService {
  /**
   * Initiate a new payment.
   *
   * externalId is the idempotency key: a merchant can charge each one once.
   * Repeating a request returns the original payment, whatever its status, and
   * never calls the provider again.
   */
  async initiatePayment(
    request: PaymentRequest,
    merchantApiKey: string,
    checkoutSessionId?: string
  ): Promise<PaymentResponse> {
    // Normalize phone & auto-detect provider if set to 'auto'
    const phone = normalizePhone(request.phoneNumber);
    const providerId: Provider = request.provider || detectProvider(phone);

    // Get the provider implementation
    const provider = getProvider(providerId);

    // Create transaction record. This must happen before the provider is called:
    // the unique constraint lets only one of several simultaneous requests through.
    const transactionId = generateUUID();
    try {
      await prisma.transaction.create({
        data: {
          id: transactionId,
          provider: providerId,
          amount: request.amount,
          currency: request.currency || 'ZMW',
          phoneNumber: phone,
          externalId: request.externalId,
          payerMessage: request.payerMessage,
          merchantApiKey,
          checkoutSessionId,
          status: 'INITIATED',
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.findDuplicate(request, providerId, phone, merchantApiKey);
        if (existing) return this.toPaymentResponse(existing);
      }
      throw error;
    }

    logger.info('Transaction created', {
      transactionId,
      provider: providerId,
      amount: request.amount,
      phone,
    });

    // Call the provider
    let result: ProviderPaymentResult;
    try {
      result = await provider.initiatePayment({
        ...request,
        phoneNumber: phone,
        provider: providerId,
      });
    } catch (error) {
      // Providers only throw before sending the charge (e.g. the access token
      // request failed), so nobody was charged. An unknown outcome is returned
      // as PENDING instead. Record it, or repeats would see INITIATED forever.
      logger.error('Provider could not start payment', {
        transactionId,
        error: (error as Error).message,
      });
      result = {
        providerTransactionId: '',
        status: 'FAILED',
        errorCode: 'PROVIDER_ERROR',
        errorMessage: 'The payment provider could not be reached',
      };
    }

    // Update transaction with provider response
    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        providerTxId: result.providerTransactionId || null,
        status: result.status,
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
        ...(result.status === 'SUCCESSFUL' || result.status === 'FAILED'
          ? { completedAt: new Date() }
          : {}),
      },
    });

    return this.toPaymentResponse(updated);
  }

  /**
   * Find the payment that already uses this reference. Throws if its details
   * differ, because returning it would hide a merchant mistake.
   */
  private async findDuplicate(
    request: PaymentRequest,
    provider: Provider,
    phoneNumber: string,
    merchantApiKey: string
  ): Promise<Transaction | null> {
    const existing = await prisma.transaction.findUnique({
      where: {
        merchantApiKey_externalId: { merchantApiKey, externalId: request.externalId },
      },
    });
    if (!existing) return null;

    if (
      existing.amount !== request.amount ||
      existing.phoneNumber !== phoneNumber ||
      existing.provider !== provider
    ) {
      throw new DuplicateReferenceError(request.externalId);
    }

    logger.info('Duplicate payment request, returning the original', {
      transactionId: existing.id,
    });
    return existing;
  }

  /**
   * Check transaction status (polls provider if still pending)
   */
  async getTransactionStatus(transactionId: string): Promise<PaymentResponse> {
    const transaction = await prisma.transaction.findUnique({
      where: { id: transactionId },
    });

    if (!transaction) {
      throw new Error(`Transaction not found: ${transactionId}`);
    }

    try {
      return this.toPaymentResponse(await this.refreshFromProvider(transaction));
    } catch (error) {
      logger.warn('Failed to check provider status', {
        transactionId,
        error: (error as Error).message,
      });
      return this.toPaymentResponse(transaction);
    }
  }

  /**
   * Handle an incoming provider callback.
   *
   * Callbacks are not authenticated, so one is only a prompt to ask the
   * provider for the real status. Nothing it claims is trusted.
   */
  async handleWebhook(providerId: Provider, payload: unknown): Promise<void> {
    const { field, value } = getProvider(providerId).parseCallback(payload);

    // Anything but text must be rejected: Prisma ignores an undefined filter and
    // treats an object as a query, so either could match unrelated payments.
    if (typeof value !== 'string' || value === '') {
      logger.warn('Webhook without a valid payment reference', { provider: providerId });
      return;
    }

    // Merchants may share an externalId, so there can be more than one match.
    const transactions = await prisma.transaction.findMany({
      where: { provider: providerId, [field]: value, status: { in: UNFINISHED } },
    });

    if (transactions.length === 0) {
      logger.warn('Webhook matched no unfinished payment', { provider: providerId });
      return;
    }

    for (const transaction of transactions) {
      const updated = await this.refreshFromProvider(transaction, payload);
      logger.info('Webhook processed', {
        transactionId: updated.id,
        provider: providerId,
        status: updated.status,
      });
    }
  }

  /**
   * Ask the provider for the status of an unfinished payment and save it.
   * A payment that has already finished is never changed.
   */
  private async refreshFromProvider(
    transaction: Transaction,
    callbackPayload?: unknown
  ): Promise<Transaction> {
    if (!UNFINISHED.includes(transaction.status) || !transaction.providerTxId) {
      return transaction;
    }

    const provider = getProvider(transaction.provider as Provider);
    const result = await provider.checkStatus(transaction.providerTxId);
    if (result.status === transaction.status) return transaction;

    // Checking the status again here stops a slow check from overwriting a
    // payment that finished in the meantime.
    await prisma.transaction.updateMany({
      where: { id: transaction.id, status: { in: UNFINISHED } },
      data: {
        status: result.status,
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
        ...(callbackPayload !== undefined
          ? { callbackPayload: JSON.stringify(callbackPayload) }
          : {}),
        ...(result.status === 'SUCCESSFUL' || result.status === 'FAILED'
          ? { completedAt: new Date() }
          : {}),
      },
    });
    return prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
  }

  private toPaymentResponse(tx: any): PaymentResponse {
    return {
      transactionId: tx.id,
      providerTransactionId: tx.providerTxId || '',
      provider: tx.provider as Provider,
      status: tx.status as TransactionStatus,
      amount: tx.amount,
      currency: tx.currency,
      phoneNumber: tx.phoneNumber,
      externalId: tx.externalId,
      createdAt: tx.createdAt,
      updatedAt: tx.updatedAt,
      completedAt: tx.completedAt || undefined,
      errorCode: tx.errorCode || undefined,
      errorMessage: tx.errorMessage || undefined,
    };
  }
}

export const paymentService = new PaymentService();

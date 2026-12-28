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
    merchantApiKey: string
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
      // request failed). Record it, or repeats would see INITIATED forever.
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

    // If still pending, check with provider for latest status
    if (transaction.status === 'PENDING' || transaction.status === 'INITIATED') {
      if (transaction.providerTxId) {
        try {
          const provider = getProvider(transaction.provider as Provider);
          const result = await provider.checkStatus(transaction.providerTxId);

          if (result.status !== transaction.status) {
            const updated = await prisma.transaction.update({
              where: { id: transactionId },
              data: {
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
        } catch (error) {
          logger.warn('Failed to check provider status', {
            transactionId,
            error: (error as Error).message,
          });
        }
      }
    }

    return this.toPaymentResponse(transaction);
  }

  /**
   * Handle incoming webhook from provider
   */
  async handleWebhook(
    providerId: Provider,
    payload: unknown,
    headers: Record<string, string>
  ): Promise<void> {
    const provider = getProvider(providerId);
    const result = await provider.handleCallback(payload, headers);

    // Find transaction by provider transaction ID
    const transaction = await prisma.transaction.findFirst({
      where: { providerTxId: result.providerTransactionId },
    });

    if (!transaction) {
      logger.warn('Webhook received for unknown transaction', {
        provider: providerId,
        providerTxId: result.providerTransactionId,
      });
      return;
    }

    // Update transaction
    await prisma.transaction.update({
      where: { id: transaction.id },
      data: {
        status: result.status,
        callbackPayload: JSON.stringify(result.rawPayload),
        ...(result.status === 'SUCCESSFUL' || result.status === 'FAILED'
          ? { completedAt: new Date() }
          : {}),
      },
    });

    logger.info('Webhook processed', {
      transactionId: transaction.id,
      provider: providerId,
      newStatus: result.status,
    });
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

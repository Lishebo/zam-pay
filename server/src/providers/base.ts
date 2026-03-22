// ============================================
// Abstract Payment Provider Interface
// ============================================

import { PaymentRequest, ProviderPaymentResult, Provider, TransactionStatus } from '../types/payment';

export abstract class PaymentProvider {
  abstract readonly id: Provider;
  abstract readonly name: string;

  /**
   * Initiate a payment request (USSD push to customer's phone)
   */
  abstract initiatePayment(request: PaymentRequest): Promise<ProviderPaymentResult>;

  /**
   * Check the status of an existing transaction
   */
  abstract checkStatus(providerTransactionId: string): Promise<ProviderPaymentResult>;

  /**
   * Process an incoming webhook/callback from the provider
   */
  abstract handleCallback(
    payload: unknown,
    headers: Record<string, string>
  ): Promise<{ providerTransactionId: string; status: TransactionStatus; rawPayload: unknown }>;

  /**
   * Validate that a phone number can be used with this provider
   */
  abstract validatePhone(phone: string): boolean;
}

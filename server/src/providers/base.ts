// ============================================
// Abstract Payment Provider Interface
// ============================================

import { CallbackReference, PaymentRequest, ProviderPaymentResult, Provider } from '../types/payment';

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
   * Read which payment an incoming callback refers to
   */
  abstract parseCallback(payload: unknown): CallbackReference;

  /**
   * Validate that a phone number can be used with this provider
   */
  abstract validatePhone(phone: string): boolean;
}

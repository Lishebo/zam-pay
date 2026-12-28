// ============================================
// Abstract Payment Provider Interface
// ============================================

import { CallbackReference, PaymentRequest, ProviderPaymentResult, Provider } from '../types/payment';

// The connection was never made, so the provider cannot have received the charge.
const NEVER_CONNECTED = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'];

/**
 * Whether the customer may have been charged even though the charge request
 * failed. Only a clear rejection, or never connecting, rules that out.
 */
export function isOutcomeUnknown(error: any): boolean {
  const httpStatus = error.response?.status;
  if (httpStatus === undefined) return !NEVER_CONNECTED.includes(error.code);
  return !isRejection(httpStatus);
}

/** Whether an HTTP status clearly says that nothing was charged. */
export function isRejection(httpStatus: number): boolean {
  // 408: the provider timed out. 409: it already has a charge with this ID.
  return httpStatus >= 400 && httpStatus < 500 && ![408, 409].includes(httpStatus);
}

/** Providers may send a result code as text or as a number. */
export function readCode(code: unknown): string | undefined {
  return code === undefined || code === null ? undefined : String(code);
}

export abstract class PaymentProvider {
  abstract readonly id: Provider;
  abstract readonly name: string;

  /**
   * Initiate a payment request (USSD push to customer's phone).
   *
   * If the outcome is unknown (see isOutcomeUnknown), return PENDING with the
   * transaction ID that was sent, so the payment can be looked up later. Throw
   * only when the charge was never sent.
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

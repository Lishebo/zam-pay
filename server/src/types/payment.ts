// ============================================
// ZamPay Core Payment Types
// ============================================

export type Provider = 'mtn' | 'airtel' | 'zamtel';

export type TransactionStatus =
  | 'INITIATED'
  | 'PENDING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'CANCELLED'
  | 'TIMEOUT';

export interface PaymentRequest {
  amount: number;
  currency: 'ZMW';
  phoneNumber: string;        // Zambian number in any format
  provider: Provider;
  externalId: string;         // Merchant's invoice/order reference
  payerMessage?: string;
  metadata?: Record<string, string>;
}

export interface PaymentResponse {
  transactionId: string;      // ZamPay internal UUID
  providerTransactionId: string;
  provider: Provider;
  status: TransactionStatus;
  amount: number;
  currency: string;
  phoneNumber: string;
  externalId: string;
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;
  errorCode?: string;
  errorMessage?: string;
}

export interface ProviderPaymentResult {
  providerTransactionId: string;
  status: TransactionStatus;
  rawResponse?: unknown;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Which payment a callback refers to. Callbacks are not authenticated, so any
 * status they contain is deliberately left out, and these values are untrusted.
 */
export interface CallbackReference {
  field: 'providerTxId' | 'externalId';
  value: unknown;
}

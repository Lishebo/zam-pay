// ============================================
// ZamPay SDK — Merchant Integration Library
// ============================================
//
// Usage:
//   import { ZamPay } from 'zampay-sdk';
//
//   const zampay = new ZamPay({
//     apiKey: 'zpk_live_your_key',
//     apiSecret: 'zps_live_your_secret',
//     baseUrl: 'https://api.zampay.zm',  // or your self-hosted gateway
//   });
//
//   // Initiate a payment
//   const payment = await zampay.pay({
//     provider: 'mtn',          // 'mtn' | 'airtel' | 'zamtel'
//     amount: 150.00,
//     phoneNumber: '0961234567',
//     reference: 'INV-001',
//   });
//
//   // Check status
//   const status = await zampay.getStatus(payment.transactionId);
//
//   // Wait for completion (polls automatically)
//   const result = await zampay.waitForCompletion(payment.transactionId, {
//     pollInterval: 3000,       // ms
//     timeout: 300000,          // 5 minutes
//   });
//

import crypto from 'crypto';

// ---- Types ----

export type Provider = 'mtn' | 'airtel' | 'zamtel';

export type TransactionStatus =
  | 'INITIATED'
  | 'PENDING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'CANCELLED'
  | 'TIMEOUT';

export interface ZamPayConfig {
  apiKey: string;
  apiSecret: string;
  baseUrl: string;
}

export interface PaymentRequest {
  provider: Provider;
  amount: number;
  phoneNumber: string;
  reference: string;
  message?: string;
}

export interface PaymentResponse {
  transactionId: string;
  providerTransactionId: string;
  provider: Provider;
  status: TransactionStatus;
  amount: number;
  currency: string;
  phoneNumber: string;
  externalId: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface WaitOptions {
  pollInterval?: number;  // Default: 3000ms
  timeout?: number;       // Default: 300000ms (5 min)
  onStatusChange?: (status: TransactionStatus) => void;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

// Errors that asking again cannot fix. Anything else may be temporary.
const PERMANENT_ERRORS = ['UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND'];

// ---- SDK Client ----

export class ZamPay {
  private apiKey: string;
  private apiSecret: string;
  private baseUrl: string;

  constructor(config: ZamPayConfig) {
    if (!config.apiKey || !config.apiSecret || !config.baseUrl) {
      throw new Error('ZamPay SDK requires apiKey, apiSecret, and baseUrl');
    }
    this.apiKey = config.apiKey;
    this.apiSecret = config.apiSecret;
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
  }

  /**
   * Initiate a mobile money payment
   */
  async pay(request: PaymentRequest): Promise<PaymentResponse> {
    const body = {
      provider: request.provider,
      amount: request.amount,
      phoneNumber: request.phoneNumber,
      externalId: request.reference,
      payerMessage: request.message || `Payment ${request.reference}`,
    };

    const result = await this.request<PaymentResponse>('POST', '/api/v1/payments/initiate', body);

    if (!result.success || !result.data) {
      throw new ZamPayError(
        result.error?.message || 'Payment initiation failed',
        result.error?.code || 'UNKNOWN'
      );
    }

    return result.data;
  }

  /**
   * Check the status of a transaction
   */
  async getStatus(transactionId: string): Promise<PaymentResponse> {
    const result = await this.request<PaymentResponse>(
      'GET',
      `/api/v1/payments/${transactionId}/status`
    );

    if (!result.success || !result.data) {
      throw new ZamPayError(
        result.error?.message || 'Status check failed',
        result.error?.code || 'UNKNOWN'
      );
    }

    return result.data;
  }

  /**
   * Poll until payment reaches a terminal state (SUCCESSFUL, FAILED, CANCELLED, TIMEOUT)
   *
   * Rejects with PAYMENT_UNCONFIRMED if that takes longer than options.timeout.
   * The payment may still go through, so check it again with getStatus() and do
   * not charge the customer again under a new reference.
   */
  async waitForCompletion(
    transactionId: string,
    options: WaitOptions = {}
  ): Promise<PaymentResponse> {
    const pollInterval = options.pollInterval || 3000;
    const timeout = options.timeout || 300000;
    const startTime = Date.now();
    let lastStatus: TransactionStatus | null = null;

    return new Promise((resolve, reject) => {
      const poll = async () => {
        if (Date.now() - startTime > timeout) {
          reject(
            new ZamPayError(
              `Payment ${transactionId} is not confirmed yet and may still go through. ` +
                'Check its status again later; do not charge again under a new reference.',
              'PAYMENT_UNCONFIRMED'
            )
          );
          return;
        }

        try {
          const result = await this.getStatus(transactionId);

          if (result.status !== lastStatus) {
            lastStatus = result.status;
            options.onStatusChange?.(result.status);
          }

          if (['SUCCESSFUL', 'FAILED', 'CANCELLED', 'TIMEOUT'].includes(result.status)) {
            resolve(result);
            return;
          }
        } catch (error) {
          if (error instanceof ZamPayError && PERMANENT_ERRORS.includes(error.code)) {
            reject(error);
            return;
          }
          // Network or server error — keep polling
        }

        setTimeout(poll, pollInterval);
      };

      poll();
    });
  }

  // ---- Internal ----

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${path}`;
    const bodyStr = body ? JSON.stringify(body) : '';
    const signature = this.sign(bodyStr);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-API-Key': this.apiKey,
      'X-Signature': signature,
      'X-Timestamp': Date.now().toString(),
    };

    const options: RequestInit = { method, headers };
    if (body && method !== 'GET') {
      options.body = bodyStr;
    }

    const response = await fetch(url, options);
    return (await response.json()) as ApiResponse<T>;
  }

  private sign(payload: string): string {
    return crypto
      .createHmac('sha256', this.apiSecret)
      .update(payload)
      .digest('hex');
  }
}

// ---- Error Class ----

export class ZamPayError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'ZamPayError';
    this.code = code;
  }
}

// ---- Default Export ----
export default ZamPay;

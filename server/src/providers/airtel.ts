// ============================================
// Airtel Money Collection API
// Docs: https://developers.airtel.africa
// ============================================

import axios, { AxiosInstance } from 'axios';
import { PaymentProvider, isOutcomeUnknown, isRejection, readCode } from './base';
import {
  CallbackReference,
  PaymentRequest,
  ProviderPaymentResult,
  TransactionStatus,
} from '../types/payment';
import { normalizePhone, toLocalNumber, validatePhoneForProvider } from '../utils/phone';
import { generateUUID } from '../utils/crypto';
import { config } from '../config';
import { logger } from '../config/logger';

interface TokenCache {
  token: string;
  expiresAt: number;
}

export class AirtelProvider extends PaymentProvider {
  readonly id = 'airtel' as const;
  readonly name = 'Airtel Money';

  private client: AxiosInstance;
  private tokenCache: TokenCache | null = null;

  constructor() {
    super();
    this.client = axios.create({
      baseURL: config.airtel.baseUrl,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  // ---- Authentication ----

  /**
   * Get OAuth2 access token (cached with auto-refresh)
   */
  private async getAccessToken(): Promise<string> {
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }

    const response = await this.client.post('/auth/oauth2/token', {
      client_id: config.airtel.clientId,
      client_secret: config.airtel.clientSecret,
      grant_type: 'client_credentials',
    });

    const { access_token, expires_in } = response.data;

    this.tokenCache = {
      token: access_token,
      expiresAt: Date.now() + (expires_in - 60) * 1000,
    };

    logger.info('Airtel access token refreshed', { expiresIn: expires_in });
    return access_token;
  }

  // ---- Payment Operations ----

  async initiatePayment(request: PaymentRequest): Promise<ProviderPaymentResult> {
    const token = await this.getAccessToken();
    const transactionId = generateUUID();
    const phone = normalizePhone(request.phoneNumber);
    const localPhone = toLocalNumber(request.phoneNumber);

    try {
      const response = await this.client.post(
        '/merchant/v1/payments/',
        {
          reference: request.externalId,
          subscriber: {
            country: config.airtel.country,
            currency: config.airtel.currency,
            msisdn: localPhone, // Airtel requires number WITHOUT country code
          },
          transaction: {
            amount: request.amount,
            country: config.airtel.country,
            currency: config.airtel.currency,
            id: transactionId,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Country': config.airtel.country,
            'X-Currency': config.airtel.currency,
          },
        }
      );

      const data = response.data;
      // The code is an HTTP status. Like a reply without one, a server error
      // is not a rejection: the outcome is unknown.
      const code = readCode(data.status?.code);
      const rejected =
        code !== undefined && code !== '200' && (isNaN(Number(code)) || isRejection(Number(code)));

      logger.info('Airtel payment initiated', {
        transactionId,
        phone,
        amount: request.amount,
        responseStatus: code,
      });

      return {
        providerTransactionId: transactionId,
        status: rejected ? 'FAILED' : 'PENDING',
        rawResponse: data,
        ...(rejected && {
          errorCode: code,
          errorMessage: data.status?.message,
        }),
      };
    } catch (error: any) {
      const outcomeUnknown = isOutcomeUnknown(error);
      logger.error('Airtel payment initiation failed', {
        transactionId,
        outcomeUnknown,
        error: error.response?.data || error.message,
        phone,
        amount: request.amount,
      });

      if (outcomeUnknown) {
        return { providerTransactionId: transactionId, status: 'PENDING' };
      }

      return {
        providerTransactionId: transactionId,
        status: 'FAILED',
        errorCode: error.response?.status?.toString() || 'NETWORK_ERROR',
        errorMessage: error.response?.data?.status?.message || error.message,
        rawResponse: error.response?.data,
      };
    }
  }

  async checkStatus(providerTransactionId: string): Promise<ProviderPaymentResult> {
    const token = await this.getAccessToken();

    try {
      const response = await this.client.get(
        `/standard/v1/payments/${providerTransactionId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Country': config.airtel.country,
            'X-Currency': config.airtel.currency,
          },
        }
      );

      const data = response.data;
      const status = this.mapAirtelStatus(data.data?.transaction?.status);

      return {
        providerTransactionId,
        status,
        rawResponse: data,
        ...(status === 'FAILED' && {
          errorCode: readCode(data.status?.code),
          errorMessage: data.status?.message,
        }),
      };
    } catch (error: any) {
      logger.error('Airtel status check failed', {
        providerTransactionId,
        error: error.response?.data || error.message,
      });
      throw error;
    }
  }

  parseCallback(payload: any): CallbackReference {
    const transaction = payload?.transaction || payload;
    return { field: 'providerTxId', value: transaction?.id };
  }

  validatePhone(phone: string): boolean {
    return validatePhoneForProvider(phone, 'airtel');
  }

  private mapAirtelStatus(airtelStatus: string): TransactionStatus {
    switch (airtelStatus?.toUpperCase()) {
      case 'TS':
      case 'SUCCESS':
        return 'SUCCESSFUL';
      case 'TF':
      case 'FAILED':
        return 'FAILED';
      case 'TIP':
      case 'PENDING':
      case 'IN PROGRESS':
        return 'PENDING';
      case 'TA':
        return 'PENDING'; // Ambiguous — treat as pending, recheck
      default:
        return 'PENDING';
    }
  }
}

// ============================================
// Airtel Money Collection API
// Docs: https://developers.airtel.africa
// ============================================

import axios, { AxiosInstance } from 'axios';
import { PaymentProvider } from './base';
import { PaymentRequest, ProviderPaymentResult, TransactionStatus } from '../types/payment';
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

      logger.info('Airtel payment initiated', {
        transactionId,
        phone,
        amount: request.amount,
        responseStatus: data.status?.code,
      });

      return {
        providerTransactionId: transactionId,
        status: data.status?.code === '200' ? 'PENDING' : 'FAILED',
        rawResponse: data,
        ...(data.status?.code !== '200' && {
          errorCode: data.status?.code,
          errorMessage: data.status?.message,
        }),
      };
    } catch (error: any) {
      logger.error('Airtel payment initiation failed', {
        error: error.response?.data || error.message,
        phone,
        amount: request.amount,
      });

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
          errorCode: data.status?.code,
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

  async handleCallback(
    payload: any,
    _headers: Record<string, string>
  ): Promise<{ providerTransactionId: string; status: TransactionStatus; rawPayload: unknown }> {
    const transaction = payload.transaction || payload;
    const providerTransactionId = transaction.id || transaction.airtel_money_id;
    const status = this.mapAirtelStatus(transaction.status_code || transaction.status);

    return {
      providerTransactionId,
      status,
      rawPayload: payload,
    };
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

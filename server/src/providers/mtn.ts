// ============================================
// MTN Mobile Money (MoMo) Collection API
// Docs: https://momodeveloper.mtn.com
// ============================================

import axios, { AxiosInstance } from 'axios';
import { PaymentProvider } from './base';
import { PaymentRequest, ProviderPaymentResult, TransactionStatus } from '../types/payment';
import { normalizePhone, validatePhoneForProvider } from '../utils/phone';
import { generateUUID } from '../utils/crypto';
import { config } from '../config';
import { logger } from '../config/logger';

interface TokenCache {
  token: string;
  expiresAt: number;
}

export class MTNProvider extends PaymentProvider {
  readonly id = 'mtn' as const;
  readonly name = 'MTN Mobile Money';

  private client: AxiosInstance;
  private tokenCache: TokenCache | null = null;

  constructor() {
    super();
    this.client = axios.create({
      baseURL: config.mtn.baseUrl,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
        'Ocp-Apim-Subscription-Key': config.mtn.subscriptionKey,
      },
    });
  }

  // ---- Authentication ----

  /**
   * Sandbox only: Create an API user (one-time provisioning)
   */
  async provisionSandboxUser(): Promise<{ userId: string; apiKey: string }> {
    const userId = generateUUID();

    // Step 1: Create API User
    await this.client.post(
      '/v1_0/apiuser',
      { providerCallbackHost: config.mtn.callbackUrl || 'https://webhook.site' },
      { headers: { 'X-Reference-Id': userId } }
    );

    // Step 2: Get API Key
    const keyResponse = await this.client.post(`/v1_0/apiuser/${userId}/apikey`);
    const apiKey = keyResponse.data.apiKey;

    logger.info('MTN sandbox user provisioned', { userId });
    return { userId, apiKey };
  }

  /**
   * Get OAuth2 access token (cached with auto-refresh)
   */
  private async getAccessToken(): Promise<string> {
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }

    const credentials = Buffer.from(
      `${config.mtn.apiUserId}:${config.mtn.apiKey}`
    ).toString('base64');

    const response = await this.client.post('/collection/token/', null, {
      headers: {
        Authorization: `Basic ${credentials}`,
      },
    });

    const { access_token, expires_in } = response.data;

    this.tokenCache = {
      token: access_token,
      expiresAt: Date.now() + (expires_in - 60) * 1000, // Refresh 60s early
    };

    logger.info('MTN access token refreshed', {
      expiresIn: expires_in,
    });

    return access_token;
  }

  // ---- Payment Operations ----

  async initiatePayment(request: PaymentRequest): Promise<ProviderPaymentResult> {
    const token = await this.getAccessToken();
    const referenceId = generateUUID();
    const phone = normalizePhone(request.phoneNumber);

    try {
      await this.client.post(
        '/collection/v1_0/requesttopay',
        {
          amount: request.amount.toString(),
          currency: config.mtn.targetEnvironment === 'sandbox' ? 'EUR' : 'ZMW',
          externalId: request.externalId,
          payer: {
            partyIdType: 'MSISDN',
            partyId: phone,
          },
          payerMessage: request.payerMessage || `Payment ${request.externalId}`,
          payeeNote: 'ZamPay Collection',
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Reference-Id': referenceId,
            'X-Target-Environment': config.mtn.targetEnvironment,
            ...(config.mtn.callbackUrl && {
              'X-Callback-Url': config.mtn.callbackUrl,
            }),
          },
        }
      );

      logger.info('MTN payment initiated', {
        referenceId,
        phone,
        amount: request.amount,
      });

      return {
        providerTransactionId: referenceId,
        status: 'PENDING',
      };
    } catch (error: any) {
      logger.error('MTN payment initiation failed', {
        error: error.response?.data || error.message,
        phone,
        amount: request.amount,
      });

      return {
        providerTransactionId: referenceId,
        status: 'FAILED',
        errorCode: error.response?.status?.toString() || 'NETWORK_ERROR',
        errorMessage: error.response?.data?.message || error.message,
        rawResponse: error.response?.data,
      };
    }
  }

  async checkStatus(providerTransactionId: string): Promise<ProviderPaymentResult> {
    const token = await this.getAccessToken();

    try {
      const response = await this.client.get(
        `/collection/v1_0/requesttopay/${providerTransactionId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Target-Environment': config.mtn.targetEnvironment,
          },
        }
      );

      const data = response.data;
      const status = this.mapMTNStatus(data.status);

      return {
        providerTransactionId,
        status,
        rawResponse: data,
        ...(status === 'FAILED' && {
          errorCode: data.reason?.code,
          errorMessage: data.reason?.message,
        }),
      };
    } catch (error: any) {
      logger.error('MTN status check failed', {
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
    // MTN sends the reference ID and status in the callback body
    const providerTransactionId = payload.externalId || payload.referenceId;
    const status = this.mapMTNStatus(payload.status);

    return {
      providerTransactionId,
      status,
      rawPayload: payload,
    };
  }

  validatePhone(phone: string): boolean {
    return validatePhoneForProvider(phone, 'mtn');
  }

  private mapMTNStatus(mtnStatus: string): TransactionStatus {
    switch (mtnStatus?.toUpperCase()) {
      case 'SUCCESSFUL':
        return 'SUCCESSFUL';
      case 'FAILED':
        return 'FAILED';
      case 'PENDING':
        return 'PENDING';
      case 'EXPIRED':
        return 'TIMEOUT';
      default:
        return 'PENDING';
    }
  }
}

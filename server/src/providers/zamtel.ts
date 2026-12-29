// ============================================
// Zamtel Kwacha (Mobile Money) Pay Bill API
// Note: Zamtel has no public sandbox. This provider
// includes a simulation mode for development.
// Contact Zamtel commercial team for production credentials.
// ============================================

import axios, { AxiosInstance } from 'axios';
import { PaymentProvider, isOutcomeUnknown, readCode } from './base';
import {
  CallbackReference,
  PaymentRequest,
  ProviderPaymentResult,
  TransactionStatus,
} from '../types/payment';
import { normalizePhone, validatePhoneForProvider } from '../utils/phone';
import { generateUUID } from '../utils/crypto';
import { config } from '../config';
import { logger } from '../config/logger';

export class ZamtelProvider extends PaymentProvider {
  readonly id = 'zamtel' as const;
  readonly name = 'Zamtel Kwacha';

  private client: AxiosInstance;
  private simulatedTransactions = new Map<string, TransactionStatus>();

  constructor() {
    super();
    this.client = axios.create({
      baseURL: config.zamtel.baseUrl,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  // ---- Payment Operations ----

  async initiatePayment(request: PaymentRequest): Promise<ProviderPaymentResult> {
    const phone = normalizePhone(request.phoneNumber);
    const conversationId = generateUUID();

    // --- Simulation Mode ---
    if (config.zamtel.simulate) {
      logger.info('Zamtel SIMULATED payment initiated', {
        conversationId,
        phone,
        amount: request.amount,
      });

      this.simulatedTransactions.set(conversationId, 'PENDING');

      // Auto-complete after 5 seconds in simulation
      setTimeout(() => {
        this.simulatedTransactions.set(conversationId, 'SUCCESSFUL');
        logger.info('Zamtel SIMULATED payment completed', { conversationId });
      }, 5000);

      return {
        providerTransactionId: conversationId,
        status: 'PENDING',
      };
    }

    // --- Real API Call ---
    try {
      const now = new Date();
      const timestamp = now.toISOString().replace(/[-:T]/g, '').substring(0, 14);

      const response = await this.client.post(
        '/payment/checkout',
        {
          ThirdPartyID: config.zamtel.thirdPartyId,
          Password: config.zamtel.password,
          Shortcode: config.zamtel.shortcode,
          MSISDN: phone,
          ConversationId: conversationId,
          Amount: request.amount.toString(),
          TransactionDateTime: timestamp,
          Description: request.payerMessage || `Payment ${request.externalId}`,
          ExternalReference: request.externalId,
        },
        {
          auth: {
            username: config.zamtel.thirdPartyId,
            password: config.zamtel.password,
          },
        }
      );

      const data = response.data;
      // A reply without a code is not a rejection: the outcome is unknown.
      const code = readCode(data.ResponseCode);
      const rejected = code !== undefined && code !== '0';

      logger.info('Zamtel payment initiated', {
        conversationId,
        phone,
        amount: request.amount,
        responseCode: code,
      });

      return {
        providerTransactionId: data.ConversationId || conversationId,
        status: rejected ? 'FAILED' : 'PENDING',
        rawResponse: data,
        ...(rejected && {
          errorCode: code,
          errorMessage: data.ResponseDescription,
        }),
      };
    } catch (error: any) {
      const outcomeUnknown = isOutcomeUnknown(error);
      logger.error('Zamtel payment initiation failed', {
        conversationId,
        outcomeUnknown,
        error: error.response?.data || error.message,
        phone,
        amount: request.amount,
      });

      if (outcomeUnknown) {
        return { providerTransactionId: conversationId, status: 'PENDING' };
      }

      return {
        providerTransactionId: conversationId,
        status: 'FAILED',
        errorCode: error.response?.status?.toString() || 'NETWORK_ERROR',
        errorMessage: error.response?.data?.ResponseDescription || error.message,
        rawResponse: error.response?.data,
      };
    }
  }

  async checkStatus(providerTransactionId: string): Promise<ProviderPaymentResult> {
    // --- Simulation Mode ---
    if (config.zamtel.simulate) {
      const status = this.simulatedTransactions.get(providerTransactionId) || 'PENDING';
      return {
        providerTransactionId,
        status,
      };
    }

    // --- Real API Call ---
    try {
      const response = await this.client.get(
        `/payment/status/${providerTransactionId}`,
        {
          auth: {
            username: config.zamtel.thirdPartyId,
            password: config.zamtel.password,
          },
        }
      );

      const data = response.data;
      const code = readCode(data.ResponseCode);
      const status = this.mapZamtelStatus(code, data.TransactionStatus);

      return {
        providerTransactionId,
        status,
        rawResponse: data,
        ...(status === 'FAILED' && {
          errorCode: code,
          errorMessage: data.ResponseDescription,
        }),
      };
    } catch (error: any) {
      logger.error('Zamtel status check failed', {
        providerTransactionId,
        error: error.response?.data || error.message,
      });
      throw error;
    }
  }

  parseCallback(payload: any): CallbackReference {
    return {
      field: 'providerTxId',
      value: payload?.ConversationId || payload?.TransactionId,
    };
  }

  validatePhone(phone: string): boolean {
    return validatePhoneForProvider(phone, 'zamtel');
  }

  private mapZamtelStatus(responseCode?: string, transactionStatus?: string): TransactionStatus {
    if (responseCode === '0' && transactionStatus === 'Completed') return 'SUCCESSFUL';
    if (responseCode === '0') return 'PENDING';
    if (transactionStatus === 'Failed') return 'FAILED';
    if (transactionStatus === 'Cancelled') return 'CANCELLED';
    return 'PENDING';
  }
}

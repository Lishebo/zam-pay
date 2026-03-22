// ============================================
// Application Configuration
// ============================================

import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: parseInt(process.env.API_PORT || '3001', 10),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  mtn: {
    subscriptionKey: process.env.MTN_SUBSCRIPTION_KEY || '',
    apiUserId: process.env.MTN_API_USER_ID || '',
    apiKey: process.env.MTN_API_KEY || '',
    targetEnvironment: process.env.MTN_TARGET_ENVIRONMENT || 'sandbox',
    baseUrl: process.env.MTN_BASE_URL || 'https://sandbox.momodeveloper.mtn.com',
    callbackUrl: process.env.MTN_CALLBACK_URL || '',
  },

  airtel: {
    clientId: process.env.AIRTEL_CLIENT_ID || '',
    clientSecret: process.env.AIRTEL_CLIENT_SECRET || '',
    baseUrl: process.env.AIRTEL_BASE_URL || 'https://openapiuat.airtel.africa',
    country: process.env.AIRTEL_COUNTRY || 'ZM',
    currency: process.env.AIRTEL_CURRENCY || 'ZMW',
  },

  zamtel: {
    thirdPartyId: process.env.ZAMTEL_THIRD_PARTY_ID || '',
    password: process.env.ZAMTEL_PASSWORD || '',
    shortcode: process.env.ZAMTEL_SHORTCODE || '',
    baseUrl: process.env.ZAMTEL_BASE_URL || '',
    simulate: process.env.ZAMTEL_SIMULATE === 'true',
  },

  merchant: {
    apiKey: process.env.MERCHANT_API_KEY || 'zpk_test_zampaydemo2024',
    apiSecret: process.env.MERCHANT_API_SECRET || 'zps_test_secret',
  },

  database: {
    url: process.env.DATABASE_URL || 'file:./dev.db',
  },
};

// ============================================
// Payment Provider Factory
// ============================================

import { Provider } from '../types/payment';
import { PaymentProvider } from './base';
import { MTNProvider } from './mtn';
import { AirtelProvider } from './airtel';
import { ZamtelProvider } from './zamtel';
import { detectProvider } from '../utils/phone';

// Singleton instances
const providers: Record<Provider, PaymentProvider> = {
  mtn: new MTNProvider(),
  airtel: new AirtelProvider(),
  zamtel: new ZamtelProvider(),
};

/**
 * Get a payment provider by ID
 */
export function getProvider(providerId: Provider): PaymentProvider {
  const provider = providers[providerId];
  if (!provider) {
    throw new Error(`Unknown payment provider: ${providerId}`);
  }
  return provider;
}

/**
 * Auto-detect provider from phone number and return it
 */
export function getProviderByPhone(phone: string): PaymentProvider {
  const providerId = detectProvider(phone);
  return getProvider(providerId);
}

/**
 * Get all available providers
 */
export function getAllProviders(): PaymentProvider[] {
  return Object.values(providers);
}

// ============================================
// Zambian Phone Number Utilities
// ============================================

import { Provider } from '../types/payment';

const PROVIDER_PREFIXES: Record<string, Provider> = {
  '096': 'mtn',
  '076': 'mtn',
  '097': 'airtel',
  '077': 'airtel',
  '095': 'zamtel',
  '075': 'zamtel',
};

/**
 * Normalize any Zambian phone number to international format: 260XXXXXXXXX
 * Accepts: 0961234567, +260961234567, 260961234567, 961234567
 */
export function normalizePhone(phone: string): string {
  // Strip all non-digit characters
  let digits = phone.replace(/\D/g, '');

  // Remove leading + if it was there (already stripped)
  // Handle formats:
  if (digits.startsWith('260') && digits.length === 12) {
    return digits; // Already normalized
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return '260' + digits.substring(1);
  }
  if (digits.length === 9 && (digits.startsWith('9') || digits.startsWith('7'))) {
    return '260' + digits;
  }

  throw new Error(
    `Invalid Zambian phone number: "${phone}". Expected format: 0961234567, +260961234567, or 260961234567`
  );
}

/**
 * Strip to local 9-digit format (no country code, no leading 0)
 * Required by Airtel API: e.g., "961234567"
 */
export function toLocalNumber(phone: string): string {
  const normalized = normalizePhone(phone);
  return normalized.substring(3); // Strip "260"
}

/**
 * Detect provider from phone number prefix
 */
export function detectProvider(phone: string): Provider {
  const normalized = normalizePhone(phone);
  const localWithZero = '0' + normalized.substring(3);
  const prefix = localWithZero.substring(0, 3);

  const provider = PROVIDER_PREFIXES[prefix];
  if (!provider) {
    throw new Error(`Cannot detect provider for number: ${phone} (prefix: ${prefix})`);
  }
  return provider;
}

/**
 * Validate that a phone number belongs to the expected provider
 */
export function validatePhoneForProvider(phone: string, provider: Provider): boolean {
  try {
    const detected = detectProvider(phone);
    return detected === provider;
  } catch {
    return false;
  }
}

/**
 * Format phone number for display: +260 96 123 4567
 */
export function formatPhoneDisplay(phone: string): string {
  const normalized = normalizePhone(phone);
  return `+${normalized.substring(0, 3)} ${normalized.substring(3, 5)} ${normalized.substring(5, 8)} ${normalized.substring(8)}`;
}

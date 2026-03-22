import crypto from 'crypto';

/**
 * Generate HMAC-SHA256 signature
 */
export function generateHmac(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Verify HMAC-SHA256 signature (timing-safe comparison)
 */
export function verifyHmac(payload: string, secret: string, signature: string): boolean {
  const expected = generateHmac(payload, secret);
  if (expected.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

/**
 * Generate a UUID v4
 */
export function generateUUID(): string {
  return crypto.randomUUID();
}

/**
 * Generate a transaction reference: ZP-XXXXXX
 */
export function generateTransactionRef(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let ref = 'ZP-';
  for (let i = 0; i < 8; i++) {
    ref += chars[crypto.randomInt(chars.length)];
  }
  return ref;
}

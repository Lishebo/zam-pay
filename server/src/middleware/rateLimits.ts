// ============================================
// Rate Limits (per IP address)
// ============================================

import rateLimit from 'express-rate-limit';

const options = {
  message: { success: false, error: { code: 'RATE_LIMIT', message: 'Too many requests' } },
  standardHeaders: true,
  legacyHeaders: false,
};

// Each call returns a limiter with its own count.

/** For requests that start something, such as a payment */
export const startLimiter = () =>
  rateLimit({
    ...options,
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
  });

/**
 * For status checks. Counted separately, so waiting for slow payments cannot
 * block new ones. Each waiting payment is checked about 20 times a minute, and
 * a merchant's server uses one address for all its customers.
 */
export const statusLimiter = () =>
  rateLimit({
    ...options,
    windowMs: 60 * 1000, // 1 minute
    max: 600,
  });

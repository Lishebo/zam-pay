import { Request, Response, NextFunction } from 'express';
import { config } from '../config';
import { logger } from '../config/logger';

/**
 * API Key authentication middleware
 * Validates X-API-Key header against configured merchant keys
 */
export function apiKeyAuth(req: Request, res: Response, next: NextFunction): void {
  const apiKey = req.headers['x-api-key'] as string;

  if (!apiKey) {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Missing X-API-Key header' },
    });
    return;
  }

  // In production, look up the merchant in the database
  if (apiKey !== config.merchant.apiKey) {
    logger.warn('Invalid API key attempt', {
      providedKey: apiKey.substring(0, 8) + '...',
    });
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: 'Invalid API key' },
    });
    return;
  }

  next();
}

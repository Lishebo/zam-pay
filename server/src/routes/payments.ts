// ============================================
// Payment Routes
// ============================================

import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { paymentService } from '../services/payment.service';
import { apiKeyAuth } from '../middleware/auth';
import { logger } from '../config/logger';

const router = Router();

const limitOptions = {
  message: { success: false, error: { code: 'RATE_LIMIT', message: 'Too many requests' } },
  standardHeaders: true,
  legacyHeaders: false,
};

const initiateLimiter = rateLimit({
  ...limitOptions,
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
});

// Counted separately, so waiting for slow payments cannot block new ones.
// Each waiting payment is checked about 20 times a minute, and a merchant's
// server uses one address for all its customers.
const statusLimiter = rateLimit({
  ...limitOptions,
  windowMs: 60 * 1000, // 1 minute
  max: 600,
});

// Validation schemas
const initiateSchema = z.object({
  provider: z.enum(['mtn', 'airtel', 'zamtel']),
  amount: z.number().positive().max(999999),
  phoneNumber: z.string().min(9).max(15),
  externalId: z.string().min(1).max(100),
  payerMessage: z.string().max(255).optional(),
  metadata: z.record(z.string()).optional(),
});

/**
 * POST /api/v1/payments/initiate
 * Start a mobile money payment
 */
router.post(
  '/initiate',
  initiateLimiter,
  apiKeyAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = initiateSchema.parse(req.body);
      const apiKey = req.headers['x-api-key'] as string;

      const result = await paymentService.initiatePayment(
        {
          ...data,
          currency: 'ZMW',
        },
        apiKey
      );

      logger.info('Payment initiation response sent', {
        transactionId: result.transactionId,
        status: result.status,
      });

      res.status(201).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/payments/:txId/status
 * Check payment status
 */
router.get(
  '/:txId/status',
  statusLimiter,
  apiKeyAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { txId } = req.params;
      const result = await paymentService.getTransactionStatus(txId);

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      if (error.message?.includes('not found')) {
        res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: error.message },
        });
        return;
      }
      next(error);
    }
  }
);

export default router;

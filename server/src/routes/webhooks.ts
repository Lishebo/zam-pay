// ============================================
// Webhook Routes — Provider Callbacks
// ============================================

import { Router, Request, Response, NextFunction } from 'express';
import { paymentService } from '../services/payment.service';
import { Provider } from '../types/payment';
import { logger } from '../config/logger';

const router = Router();

/**
 * POST /api/v1/webhooks/:provider
 * Receive payment callbacks from MTN, Airtel, or Zamtel
 */
router.post(
  '/:provider',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const provider = req.params.provider as Provider;

      if (!['mtn', 'airtel', 'zamtel'].includes(provider)) {
        res.status(400).json({ error: 'Unknown provider' });
        return;
      }

      logger.info('Webhook received', {
        provider,
        body: JSON.stringify(req.body).substring(0, 500),
      });

      await paymentService.handleWebhook(
        provider,
        req.body,
        req.headers as Record<string, string>
      );

      // Always return 200 to acknowledge receipt
      res.status(200).json({ received: true });
    } catch (error) {
      logger.error('Webhook processing error', {
        provider: req.params.provider,
        error: (error as Error).message,
      });
      // Still return 200 so the provider doesn't retry
      res.status(200).json({ received: true });
    }
  }
);

export default router;

// ============================================
// Webhook Routes — Provider Callbacks
// ============================================

import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { paymentService } from '../services/payment.service';
import { Provider } from '../types/payment';
import { logger } from '../config/logger';

const router = Router();

// Callbacks are unauthenticated and can trigger a provider status check.
// A dropped callback is not lost: the status endpoint also asks the provider.
router.use(
  rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 120,
    message: { error: 'Too many requests' },
    standardHeaders: true,
    legacyHeaders: false,
  })
);

/**
 * Receive payment callbacks from MTN, Airtel, or Zamtel
 */
async function receiveCallback(req: Request, res: Response): Promise<void> {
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

    await paymentService.handleWebhook(provider, req.body);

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

router.post('/:provider', receiveCallback);
// MTN may deliver callbacks with PUT instead of POST
router.put('/:provider(mtn)', receiveCallback);

export default router;

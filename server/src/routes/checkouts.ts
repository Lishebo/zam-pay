// ============================================
// Checkout Routes
// ============================================

import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { checkoutService, Checkout } from '../services/checkout.service';
import { apiKeyAuth } from '../middleware/auth';
import { startLimiter, statusLimiter } from '../middleware/rateLimits';
import { normalizePhone } from '../utils/phone';

const createSchema = z.object({
  amount: z.number().positive().max(999999),
  reference: z.string().min(1).max(90), // Leaves room for the "-try2" suffix
  description: z.string().min(1).max(100).optional(),
});

const paySchema = z.object({
  provider: z.enum(['mtn', 'airtel', 'zamtel']),
  phoneNumber: z.string().refine((phone) => {
    try {
      return Boolean(normalizePhone(phone));
    } catch {
      return false;
    }
  }, 'Enter a Zambian mobile number, such as 0961234567'),
});

const handle =
  (action: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await action(req, res);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

// ---- For the merchant's server, which has the API key ----

export const merchantCheckoutRoutes = Router();

/**
 * POST /api/v1/checkouts
 * Create a payment link
 */
merchantCheckoutRoutes.post(
  '/',
  startLimiter(),
  apiKeyAuth,
  handle((req, res) => {
    res.status(201);
    return checkoutService.create(createSchema.parse(req.body), req.headers['x-api-key'] as string);
  })
);

/**
 * GET /api/v1/checkouts/:checkoutId
 * Check whether a checkout has been paid
 */
merchantCheckoutRoutes.get(
  '/:checkoutId',
  statusLimiter(),
  apiKeyAuth,
  handle((req) =>
    checkoutService.getForMerchant(req.params.checkoutId, req.headers['x-api-key'] as string)
  )
);

// ---- For the customer's browser, which only has the token from the link ----

export const customerCheckoutRoutes = Router();

const tokenFrom = (req: Request) => {
  const token = req.headers['x-checkout-token'];
  return typeof token === 'string' ? token : '';
};

/** Only what the page shows. Anyone who is sent the link can read this. */
const customerView = ({ checkoutId, url, payment, ...checkout }: Checkout) => ({
  ...checkout,
  payment: payment && {
    status: payment.status,
    provider: payment.provider,
    phoneNumber: `******${payment.phoneNumber.slice(-3)}`,
    errorMessage: payment.errorMessage,
  },
});

customerCheckoutRoutes.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/**
 * GET /api/v1/checkout
 * What to pay, and how the payment is going
 */
customerCheckoutRoutes.get(
  '/',
  statusLimiter(),
  handle(async (req) => customerView(await checkoutService.getForCustomer(tokenFrom(req))))
);

/**
 * POST /api/v1/checkout/pay
 * Send the payment prompt to the customer's phone
 */
customerCheckoutRoutes.post(
  '/pay',
  startLimiter(),
  handle(async (req) => {
    const { provider, phoneNumber } = paySchema.parse(req.body);
    return customerView(await checkoutService.pay(tokenFrom(req), provider, phoneNumber));
  })
);

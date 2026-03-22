// ============================================
// ZamPay Gateway — Express Server Entry Point
// ============================================

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { logger } from './config/logger';
import { errorHandler } from './middleware/errorHandler';
import paymentRoutes from './routes/payments';
import webhookRoutes from './routes/webhooks';
import healthRoutes from './routes/health';

const app = express();

// ---- Global Middleware ----
app.use(helmet());
app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(express.json({ limit: '1mb' }));

// Rate limiting for payment endpoints
const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: { success: false, error: { code: 'RATE_LIMIT', message: 'Too many requests' } },
  standardHeaders: true,
  legacyHeaders: false,
});

// Request logging
app.use((req, _res, next) => {
  if (req.path !== '/api/v1/health') {
    logger.info(`${req.method} ${req.path}`, {
      ip: req.ip,
      userAgent: req.headers['user-agent']?.substring(0, 80),
    });
  }
  next();
});

// ---- Routes ----
app.use('/api/v1/payments', paymentLimiter, paymentRoutes);
app.use('/api/v1/webhooks', webhookRoutes);
app.use('/api/v1/health', healthRoutes);

// Root route
app.get('/', (_req, res) => {
  res.json({
    name: 'ZamPay Payment Gateway',
    version: '1.0.0',
    docs: '/api/v1/health',
    endpoints: {
      initiate: 'POST /api/v1/payments/initiate',
      status: 'GET /api/v1/payments/:txId/status',
      webhooks: 'POST /api/v1/webhooks/:provider',
      health: 'GET /api/v1/health',
    },
  });
});

// ---- Error Handler ----
app.use(errorHandler);

// ---- Start Server ----
app.listen(config.port, () => {
  logger.info(`ZamPay Gateway running on port ${config.port}`, {
    environment: process.env.NODE_ENV || 'development',
    cors: config.corsOrigin,
  });
  logger.info('Provider status:', {
    mtn: config.mtn.subscriptionKey ? 'configured' : 'not configured',
    airtel: config.airtel.clientId ? 'configured' : 'not configured',
    zamtel: config.zamtel.simulate ? 'simulation mode' : 'configured',
  });
});

export default app;

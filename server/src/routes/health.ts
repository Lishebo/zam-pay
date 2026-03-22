import { Router, Request, Response } from 'express';

const router = Router();

router.get('/', (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    service: 'zampay-gateway',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    providers: {
      mtn: { status: 'configured', sandbox: true },
      airtel: { status: 'configured', sandbox: true },
      zamtel: { status: 'simulation', sandbox: true },
    },
  });
});

export default router;

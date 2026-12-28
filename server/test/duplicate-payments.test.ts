// Runs against a throwaway SQLite database so the real unique constraint is
// exercised. Providers are mocked, and axios is blocked as a safety net, so no
// live provider API can be called.
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import axios from 'axios';
import express from 'express';
import { PrismaClient } from '@prisma/client';
import type { PaymentRequest } from '../src/types/payment';

const MERCHANT = 'zpk_test_merchant_a';
const dbDir = mkdtempSync(path.join(tmpdir(), 'zampay-test-'));

// Must be set before any application module is imported.
process.env.DATABASE_URL = `file:${path.join(dbDir, 'test.db').replace(/\\/g, '/')}`;
process.env.MERCHANT_API_KEY = MERCHANT;
process.env.LOG_LEVEL = 'silent-in-tests';
axios.defaults.adapter = async () => {
  throw new Error('Tests must not make provider HTTP calls');
};

let prisma: PrismaClient;
let service: typeof import('../src/services/payment.service').paymentService;
let server: Server;
let baseUrl: string;

// Stands in for the provider's "charge the customer" call.
const charge = mock.fn(async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { providerTransactionId: `provider-${charge.mock.callCount()}`, status: 'PENDING' as const };
});

const request = (overrides: Partial<PaymentRequest> = {}): PaymentRequest => ({
  provider: 'mtn',
  amount: 150,
  currency: 'ZMW',
  phoneNumber: '0961234567',
  externalId: 'INV-001',
  ...overrides,
});

before(async () => {
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'pipe',
  });

  const { getProvider } = await import('../src/providers/factory');
  for (const id of ['mtn', 'airtel', 'zamtel'] as const) {
    mock.method(getProvider(id), 'initiatePayment', charge);
  }
  ({ paymentService: service } = await import('../src/services/payment.service'));
  const { default: paymentRoutes } = await import('../src/routes/payments');
  const { errorHandler } = await import('../src/middleware/errorHandler');

  const app = express();
  app.use(express.json());
  app.use('/payments', paymentRoutes);
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  prisma = new PrismaClient();
});

beforeEach(async () => {
  await prisma.transaction.deleteMany();
  charge.mock.resetCalls();
});

after(async () => {
  server?.close();
  await prisma?.$disconnect();
  try {
    rmSync(dbDir, { recursive: true, force: true });
  } catch {
    // Windows may still hold the SQLite file; it lives in the OS temp folder.
  }
});

test('a repeated request returns the original payment and charges once', async () => {
  const first = await service.initiatePayment(request(), MERCHANT);
  // Same number written differently is still the same request.
  const second = await service.initiatePayment(request({ phoneNumber: '+260961234567' }), MERCHANT);

  assert.equal(second.transactionId, first.transactionId);
  assert.equal(charge.mock.callCount(), 1);
  assert.equal(await prisma.transaction.count(), 1);
});

test('simultaneous identical requests charge once', async () => {
  const results = await Promise.all(
    Array.from({ length: 10 }, () => service.initiatePayment(request(), MERCHANT))
  );

  assert.equal(new Set(results.map((r) => r.transactionId)).size, 1);
  assert.equal(charge.mock.callCount(), 1);
  assert.equal(await prisma.transaction.count(), 1);
});

test('reusing a reference with different details is rejected without charging', async () => {
  await service.initiatePayment(request(), MERCHANT);

  for (const change of [
    { amount: 151 },
    { phoneNumber: '0967654321' },
    { provider: 'airtel' as const },
  ]) {
    await assert.rejects(service.initiatePayment(request(change), MERCHANT), /already been used/);
  }
  assert.equal(charge.mock.callCount(), 1);
});

test('two merchants can use the same reference', async () => {
  const a = await service.initiatePayment(request(), MERCHANT);
  const b = await service.initiatePayment(request(), 'zpk_test_merchant_b');

  assert.notEqual(a.transactionId, b.transactionId);
  assert.equal(charge.mock.callCount(), 2);
});

test('a failed payment is not charged again under the same reference', async () => {
  charge.mock.mockImplementationOnce(async () => {
    throw new Error('token request failed');
  });
  const first = await service.initiatePayment(request(), MERCHANT);
  const second = await service.initiatePayment(request(), MERCHANT);

  assert.equal(first.status, 'FAILED');
  assert.equal(second.status, 'FAILED');
  assert.equal(second.transactionId, first.transactionId);
  assert.equal(charge.mock.callCount(), 1);
});

test('POST /initiate replays a duplicate and returns 409 for a conflict', async () => {
  const post = async (amount: number) => {
    const response = await fetch(`${baseUrl}/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': MERCHANT },
      body: JSON.stringify({
        provider: 'mtn',
        amount,
        phoneNumber: '0961234567',
        externalId: 'INV-HTTP',
      }),
    });
    return { status: response.status, body: (await response.json()) as any };
  };

  const first = await post(150);
  const duplicate = await post(150);
  const conflict = await post(200);

  assert.equal(first.status, 201);
  assert.equal(duplicate.status, 201);
  assert.equal(duplicate.body.data.transactionId, first.body.data.transactionId);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'DUPLICATE_REFERENCE');
  assert.equal(charge.mock.callCount(), 1);
});

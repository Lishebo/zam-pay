// Forged and genuine provider callbacks, against a throwaway SQLite database.
// The provider status check is mocked and axios is blocked as a safety net, so
// no live provider API can be called.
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
import type { Provider, TransactionStatus } from '../src/types/payment';

const dbDir = mkdtempSync(path.join(tmpdir(), 'zampay-test-'));

// Must be set before any application module is imported.
process.env.DATABASE_URL = `file:${path.join(dbDir, 'test.db').replace(/\\/g, '/')}`;
process.env.LOG_LEVEL = 'silent-in-tests';
axios.defaults.adapter = async () => {
  throw new Error('Tests must not make provider HTTP calls');
};

const PROVIDER_REF = 'provider-ref-1';
const MERCHANT_REF = 'INV-001';

// What each provider sends to report success for the payment created below.
const successCallback: Record<Provider, unknown> = {
  mtn: { externalId: MERCHANT_REF, status: 'SUCCESSFUL' },
  airtel: { transaction: { id: PROVIDER_REF, status_code: 'TS' } },
  zamtel: { ConversationId: PROVIDER_REF, ResponseCode: '0', TransactionStatus: 'Completed' },
};
const providers = Object.keys(successCallback) as Provider[];

let prisma: PrismaClient;
let server: Server;
let baseUrl: string;

// What the provider answers when asked directly.
let actualStatus: TransactionStatus;
const checkStatus = mock.fn(async (providerTransactionId: string) => ({
  providerTransactionId,
  status: actualStatus,
}));

const createPayment = (provider: Provider, status: TransactionStatus = 'PENDING') =>
  prisma.transaction.create({
    data: {
      provider,
      status,
      amount: 150,
      phoneNumber: '260961234567',
      externalId: MERCHANT_REF,
      providerTxId: PROVIDER_REF,
    },
  });

const sendCallback = (provider: string, body: unknown, method = 'POST') =>
  fetch(`${baseUrl}/webhooks/${provider}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const storedStatus = async () => (await prisma.transaction.findFirstOrThrow()).status;

before(async () => {
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'pipe',
  });

  const { getProvider } = await import('../src/providers/factory');
  for (const id of providers) {
    mock.method(getProvider(id), 'checkStatus', checkStatus);
  }
  const { default: webhookRoutes } = await import('../src/routes/webhooks');

  const app = express();
  app.use(express.json());
  app.use('/webhooks', webhookRoutes);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  prisma = new PrismaClient();
});

beforeEach(async () => {
  await prisma.transaction.deleteMany();
  checkStatus.mock.resetCalls();
  actualStatus = 'PENDING';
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

for (const provider of providers) {
  test(`${provider}: a callback claiming success is ignored unless the provider confirms it`, async () => {
    await createPayment(provider);
    const response = await sendCallback(provider, successCallback[provider]);

    assert.equal(response.status, 200);
    assert.equal(checkStatus.mock.callCount(), 1);
    assert.equal(await storedStatus(), 'PENDING');
  });

  test(`${provider}: a callback completes the payment when the provider confirms it`, async () => {
    actualStatus = 'SUCCESSFUL';
    await createPayment(provider);
    await sendCallback(provider, successCallback[provider]);

    const payment = await prisma.transaction.findFirstOrThrow();
    assert.equal(payment.status, 'SUCCESSFUL');
    assert.ok(payment.completedAt);
    assert.deepEqual(checkStatus.mock.calls[0].arguments, [PROVIDER_REF]);
  });
}

test('PUT callbacks are accepted for MTN only', async () => {
  actualStatus = 'SUCCESSFUL';
  await createPayment('mtn');

  assert.equal((await sendCallback('airtel', successCallback.airtel, 'PUT')).status, 404);
  assert.equal((await sendCallback('mtn', successCallback.mtn, 'PUT')).status, 200);
  assert.equal(await storedStatus(), 'SUCCESSFUL');
});

test('callbacks with a missing or non-text ID match nothing', async () => {
  actualStatus = 'SUCCESSFUL';
  await createPayment('mtn');

  for (const externalId of [undefined, null, '', 1, { contains: '' }, { not: 'x' }, ['INV-001']]) {
    await sendCallback('mtn', { externalId, status: 'SUCCESSFUL' });
  }
  assert.equal(checkStatus.mock.callCount(), 0);
  assert.equal(await storedStatus(), 'PENDING');
});

test("a callback cannot touch another provider's payment", async () => {
  actualStatus = 'SUCCESSFUL';
  await createPayment('mtn');
  await sendCallback('airtel', successCallback.airtel);
  await sendCallback('zamtel', successCallback.zamtel);

  assert.equal(checkStatus.mock.callCount(), 0);
  assert.equal(await storedStatus(), 'PENDING');
});

test('a finished payment never changes', async () => {
  actualStatus = 'SUCCESSFUL';
  await createPayment('airtel', 'FAILED');
  await sendCallback('airtel', successCallback.airtel);

  assert.equal(await storedStatus(), 'FAILED');
});

test('a payment that finishes during the provider check is not overwritten', async () => {
  const payment = await createPayment('mtn');
  checkStatus.mock.mockImplementationOnce(async (providerTransactionId: string) => {
    await prisma.transaction.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
    return { providerTransactionId, status: 'SUCCESSFUL' as const };
  });
  await sendCallback('mtn', successCallback.mtn);

  assert.equal(await storedStatus(), 'FAILED');
});

test('the payment is unchanged when the provider cannot be asked', async () => {
  await createPayment('mtn');
  checkStatus.mock.mockImplementationOnce(async () => {
    throw new Error('provider unavailable');
  });
  const response = await sendCallback('mtn', successCallback.mtn);

  assert.equal(response.status, 200);
  assert.equal(await storedStatus(), 'PENDING');
});

// Last, because it uses up the rate limit for this process.
test('webhook requests are rate limited', async () => {
  const responses = await Promise.all(
    Array.from({ length: 130 }, () => sendCallback('unknown', {}))
  );
  assert.ok(responses.some((response) => response.status === 429));
});

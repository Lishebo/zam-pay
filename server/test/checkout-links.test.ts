// Payment links, through the real API and a throwaway SQLite database. The
// provider is mocked and axios is blocked as a safety net, so no live provider
// API can be called.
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
import type { TransactionStatus } from '../src/types/payment';

const MERCHANT = 'zpk_test_merchant_a';
const dbDir = mkdtempSync(path.join(tmpdir(), 'zampay-test-'));

// Must be set before any application module is imported.
process.env.DATABASE_URL = `file:${path.join(dbDir, 'test.db').replace(/\\/g, '/')}`;
process.env.MERCHANT_API_KEY = MERCHANT;
process.env.CHECKOUT_URL = 'https://pay.example.test/';
process.env.LOG_LEVEL = 'silent-in-tests';
axios.defaults.adapter = async () => {
  throw new Error('Tests must not make provider HTTP calls');
};

let prisma: PrismaClient;
let server: Server;
let baseUrl: string;

// What the provider answers when asked about a payment.
let actualStatus: TransactionStatus;
const charge = mock.fn(async (_request: any) => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { providerTransactionId: `provider-${charge.mock.callCount()}`, status: 'PENDING' as const };
});
const checkStatus = mock.fn(async (providerTransactionId: string) => ({
  providerTransactionId,
  status: actualStatus,
}));

async function call(method: string, url: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(baseUrl + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await res.json();
  return { status: res.status, data: json.data, code: json.error?.code };
}

const order = { amount: 150, reference: 'INV-001', description: 'Two bags of maize' };
const create = (overrides = {}, key = MERCHANT) =>
  call('POST', '/checkouts', { 'X-API-Key': key }, { ...order, ...overrides });
const result = (id: string) => call('GET', `/checkouts/${id}`, { 'X-API-Key': MERCHANT });

const newLink = async () => {
  const { data } = await create();
  return { id: data.checkoutId as string, token: data.url.split('#')[1] as string };
};
const open = (token: string) => call('GET', '/checkout', { 'X-Checkout-Token': token });
const pay = (token: string, body = {}) =>
  call('POST', '/checkout/pay', { 'X-Checkout-Token': token }, {
    provider: 'mtn',
    phoneNumber: '0961234567',
    ...body,
  });
const expire = (id: string) =>
  prisma.checkoutSession.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });

before(async () => {
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'pipe',
  });

  const { getProvider } = await import('../src/providers/factory');
  for (const id of ['mtn', 'airtel', 'zamtel'] as const) {
    mock.method(getProvider(id), 'initiatePayment', charge);
    mock.method(getProvider(id), 'checkStatus', checkStatus);
  }
  const { default: paymentRoutes } = await import('../src/routes/payments');
  const { customerCheckoutRoutes, merchantCheckoutRoutes } = await import('../src/routes/checkouts');
  const { errorHandler } = await import('../src/middleware/errorHandler');

  const app = express();
  app.use(express.json());
  app.use('/payments', paymentRoutes);
  app.use('/checkouts', merchantCheckoutRoutes);
  app.use('/checkout', customerCheckoutRoutes);
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  prisma = new PrismaClient();
});

beforeEach(async () => {
  await prisma.transaction.deleteMany();
  await prisma.checkoutSession.deleteMany();
  charge.mock.resetCalls();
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

test('a customer pays through the link and the merchant sees the result', async () => {
  const created = await create();
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'OPEN');
  assert.match(created.data.url, /^https:\/\/pay\.example\.test\/#[\w-]{43}$/);
  const token = created.data.url.split('#')[1];

  assert.equal((await pay(token)).data.status, 'PENDING');
  assert.equal((await result(created.data.checkoutId)).data.status, 'PENDING');

  actualStatus = 'SUCCESSFUL';
  assert.equal((await open(token)).data.status, 'PAID');
  const final = (await result(created.data.checkoutId)).data;
  assert.equal(final.status, 'PAID');
  assert.equal(final.payment.externalId, 'INV-001');
  assert.equal(charge.mock.callCount(), 1);
});

test('the amount comes from the merchant, whatever the page sends', async () => {
  const { token } = await newLink();
  await pay(token, { amount: 1, externalId: 'OTHER' });

  const sent = charge.mock.calls[0].arguments[0];
  assert.equal(sent.amount, 150);
  assert.equal(sent.externalId, 'INV-001');
  assert.equal((await prisma.transaction.findFirstOrThrow()).amount, 150);
});

test('the customer view leaves out the full phone number and internal IDs', async () => {
  const { token } = await newLink();
  await pay(token);
  const { data } = await open(token);

  assert.deepEqual(Object.keys(data).sort(), [
    'amount', 'currency', 'description', 'expiresAt', 'payment', 'reference', 'status',
  ]);
  assert.deepEqual(data.payment, { status: 'PENDING', provider: 'mtn', phoneNumber: '******567' });
});

test('paying many times at once charges once, even with different phones', async () => {
  const { token } = await newLink();
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => pay(token, { phoneNumber: `096123456${i}` }))
  );

  assert.deepEqual(results.map((r) => r.status), Array(10).fill(200));
  assert.equal(charge.mock.callCount(), 1);
});

test('a paid or unconfirmed payment is never charged again, even after the link expires', async () => {
  const { id, token } = await newLink();
  await pay(token);
  await expire(id);

  assert.equal((await pay(token, { provider: 'airtel' })).data.status, 'PENDING');
  actualStatus = 'SUCCESSFUL';
  assert.equal((await pay(token)).data.status, 'PAID');
  assert.equal(charge.mock.callCount(), 1);
});

test('the customer can try again after each outcome that means nothing was charged', async () => {
  for (const outcome of ['FAILED', 'CANCELLED', 'TIMEOUT'] as const) {
    await prisma.transaction.deleteMany();
    await prisma.checkoutSession.deleteMany();
    charge.mock.resetCalls();
    actualStatus = 'PENDING';
    const { id, token } = await newLink();
    await pay(token);
    actualStatus = outcome;
    assert.equal((await open(token)).data.status, 'OPEN', outcome);

    actualStatus = 'PENDING';
    // Simultaneous retries also compete for a single charge
    await Promise.all([pay(token), pay(token), pay(token)]);
    assert.equal(charge.mock.callCount(), 2, outcome);
    assert.equal(charge.mock.calls[1].arguments[0].externalId, 'INV-001-try2');

    actualStatus = 'SUCCESSFUL';
    assert.equal((await result(id)).data.status, 'PAID', outcome);
  }
});

test('a link stops working after 5 failed attempts', async () => {
  const { id, token } = await newLink();
  actualStatus = 'FAILED';
  for (let i = 0; i < 5; i++) assert.equal((await pay(token)).status, 200);

  assert.deepEqual(await pay(token), { status: 409, data: undefined, code: 'TOO_MANY_ATTEMPTS' });
  assert.equal((await result(id)).data.status, 'FAILED');
  assert.equal(charge.mock.callCount(), 5);
});

test('an expired link cannot start a payment until the merchant renews it', async () => {
  const { id, token } = await newLink();
  await expire(id);
  assert.equal((await open(token)).data.status, 'EXPIRED');
  assert.deepEqual(await pay(token), { status: 410, data: undefined, code: 'CHECKOUT_EXPIRED' });
  assert.equal(charge.mock.callCount(), 0);

  const renewed = await create();
  assert.equal(renewed.data.checkoutId, id);
  assert.equal((await pay(token)).data.status, 'PENDING');
});

test('creating a checkout twice returns the same link, and different details are refused', async () => {
  const [first, second] = await Promise.all([create(), create()]);
  assert.equal(second.data.url, first.data.url);

  for (const change of [{ amount: 200 }, { description: 'Something else' }]) {
    assert.equal((await create(change)).code, 'DUPLICATE_REFERENCE');
  }
  assert.equal(await prisma.checkoutSession.count(), 1);
});

test('a reference cannot be charged both with and without a link', async () => {
  const direct = (reference: string) =>
    call('POST', '/payments/initiate', { 'X-API-Key': MERCHANT }, {
      provider: 'mtn', amount: 150, phoneNumber: '0971234567', externalId: reference,
    });

  await direct('INV-001');
  assert.equal((await create()).code, 'DUPLICATE_REFERENCE');

  const { data } = await create({ reference: 'INV-002' });
  await direct('INV-002');
  assert.equal((await pay(data.url.split('#')[1])).code, 'DUPLICATE_REFERENCE');
  assert.equal(charge.mock.callCount(), 2);
});

test('wrong keys, tokens and phone numbers are refused', async () => {
  const { id, token } = await newLink();
  assert.equal((await create({}, 'wrong')).status, 403);
  assert.equal((await call('GET', `/checkouts/${id}`, {})).status, 401);
  for (const wrong of ['', 'wrong', id]) {
    assert.equal((await open(wrong)).status, 404);
    assert.equal((await pay(wrong)).status, 404);
  }
  assert.equal((await pay(token, { phoneNumber: '12345' })).code, 'VALIDATION_ERROR');
  assert.equal(charge.mock.callCount(), 0);
});

// What happens when a charge request gets no clear answer, against a throwaway
// SQLite database. The real provider classes run, but axios is replaced by a
// fake, so no live provider API can be called.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { PrismaClient } from '@prisma/client';
import type { Provider } from '../src/types/payment';

const MERCHANT = 'zpk_test_merchant_a';
const dbDir = mkdtempSync(path.join(tmpdir(), 'zampay-test-'));

// Must be set before any application module is imported.
process.env.DATABASE_URL = `file:${path.join(dbDir, 'test.db').replace(/\\/g, '/')}`;
process.env.LOG_LEVEL = 'silent-in-tests';
process.env.ZAMTEL_SIMULATE = 'false';

type Reply = { status: number; data: unknown };
type Handler = (config: InternalAxiosRequestConfig) => Reply;

// How the fake provider answers each kind of request.
let onToken: Handler;
let onCharge: Handler;
let onStatus: Handler;
let charges: InternalAxiosRequestConfig[];
let statusUrls: string[];

axios.defaults.adapter = async (config) => {
  let reply: Reply;
  if (config.url!.includes('token')) {
    reply = onToken(config);
  } else if (config.method === 'post') {
    charges.push(config);
    reply = onCharge(config);
  } else {
    statusUrls.push(config.url!);
    reply = onStatus(config);
  }
  const response = { ...reply, statusText: '', headers: {}, config };
  if (reply.status >= 400) {
    throw new AxiosError(`HTTP ${reply.status}`, 'ERR_BAD_RESPONSE', config, null, response);
  }
  return response;
};

const noResponse = (code: string): Handler => (config) => {
  throw new AxiosError(code, code, config);
};
const http = (status: number, data: unknown = {}): Handler => () => ({ status, data });

const phones: Record<Provider, string> = {
  mtn: '0961234567',
  airtel: '0971234567',
  zamtel: '0951234567',
};
const providers = Object.keys(phones) as Provider[];

// The transaction ID we generated and sent with the charge.
const sentId: Record<Provider, (charge: InternalAxiosRequestConfig) => string> = {
  mtn: (charge) => charge.headers['X-Reference-Id'],
  airtel: (charge) => JSON.parse(charge.data).transaction.id,
  zamtel: (charge) => JSON.parse(charge.data).ConversationId,
};
const successStatus: Record<Provider, unknown> = {
  mtn: { status: 'SUCCESSFUL' },
  airtel: { data: { transaction: { status: 'TS' } } },
  zamtel: { ResponseCode: '0', TransactionStatus: 'Completed' },
};
const callback = (provider: Provider, id: string) =>
  ({
    mtn: { externalId: 'INV-001' },
    airtel: { transaction: { id } },
    zamtel: { ConversationId: id },
  })[provider];

let prisma: PrismaClient;
let service: typeof import('../src/services/payment.service').paymentService;

const pay = (provider: Provider) =>
  service.initiatePayment(
    {
      provider,
      amount: 150,
      currency: 'ZMW',
      phoneNumber: phones[provider],
      externalId: 'INV-001',
    },
    MERCHANT
  );

before(async () => {
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'pipe',
  });
  ({ paymentService: service } = await import('../src/services/payment.service'));
  prisma = new PrismaClient();
});

beforeEach(async () => {
  await prisma.transaction.deleteMany();
  charges = [];
  statusUrls = [];
  onToken = http(200, { access_token: 'fake', expires_in: 0 }); // 0 = never cached
  onCharge = noResponse('ECONNABORTED');
  onStatus = noResponse('ECONNABORTED');
});

after(async () => {
  await prisma?.$disconnect();
  try {
    rmSync(dbDir, { recursive: true, force: true });
  } catch {
    // Windows may still hold the SQLite file; it lives in the OS temp folder.
  }
});

for (const provider of providers) {
  test(`${provider}: an unknown outcome stays unfinished with the ID that was sent`, async () => {
    for (const [name, handler] of Object.entries({
      timeout: noResponse('ECONNABORTED'),
      'dropped connection': noResponse('ECONNRESET'),
      'gateway timeout': http(504),
      'request timeout': http(408),
      'reference already exists': http(409),
      'unreadable reply': http(200, '{"status":'),
    })) {
      await prisma.transaction.deleteMany();
      charges = [];
      onCharge = handler;
      const payment = await pay(provider);

      assert.equal(payment.status, 'PENDING', name);
      assert.equal(payment.completedAt, undefined, name);
      assert.equal(payment.errorCode, undefined, name);
      assert.equal(payment.providerTransactionId, sentId[provider](charges[0]), name);
    }
  });

  test(`${provider}: a status check resolves a timed-out payment without charging again`, async () => {
    const first = await pay(provider);
    // The provider cannot be asked yet, so nothing is decided.
    assert.equal((await service.getTransactionStatus(first.transactionId)).status, 'PENDING');

    onStatus = http(200, successStatus[provider]);
    const resolved = await service.getTransactionStatus(first.transactionId);
    const repeated = await pay(provider);

    assert.equal(resolved.status, 'SUCCESSFUL');
    assert.ok(resolved.completedAt);
    assert.ok(statusUrls.at(-1)!.endsWith(`/${sentId[provider](charges[0])}`));
    assert.equal(repeated.transactionId, first.transactionId);
    assert.equal(charges.length, 1);
  });

  test(`${provider}: a webhook resolves a timed-out payment`, async () => {
    const { transactionId } = await pay(provider);
    onStatus = http(200, successStatus[provider]);
    await service.handleWebhook(provider, callback(provider, sentId[provider](charges[0])));

    const stored = await prisma.transaction.findUniqueOrThrow({ where: { id: transactionId } });
    assert.equal(stored.status, 'SUCCESSFUL');
  });

  test(`${provider}: a definite rejection or an unsent request is FAILED`, async () => {
    for (const [errorCode, handler] of Object.entries({
      400: http(400),
      401: http(401),
      ECONNREFUSED: noResponse('ECONNREFUSED'),
      ENOTFOUND: noResponse('ENOTFOUND'),
    })) {
      await prisma.transaction.deleteMany();
      onCharge = handler;
      const payment = await pay(provider);

      assert.equal(payment.status, 'FAILED', errorCode);
      assert.ok(payment.completedAt, errorCode);
      assert.equal(payment.errorCode, /^\d+$/.test(errorCode) ? errorCode : 'NETWORK_ERROR');
    }
  });
}

test('a rejection inside a successful HTTP reply is FAILED', async () => {
  onCharge = http(200, { status: { code: '400', message: 'Rejected' } });
  assert.equal((await pay('airtel')).status, 'FAILED');

  await prisma.transaction.deleteMany();
  onCharge = http(200, { ResponseCode: '1', ResponseDescription: 'Rejected' });
  assert.equal((await pay('zamtel')).status, 'FAILED');
});

test('a timed-out token request is FAILED, because no charge was sent', async () => {
  onToken = noResponse('ECONNABORTED');
  for (const provider of ['mtn', 'airtel'] as const) {
    await prisma.transaction.deleteMany();
    const payment = await pay(provider);
    assert.equal(payment.status, 'FAILED');
    assert.equal(payment.errorCode, 'PROVIDER_ERROR');
  }
  assert.equal(charges.length, 0);
});

test('an Airtel server error inside a successful HTTP reply stays unfinished', async () => {
  for (const code of ['500', '503', '408', 500]) {
    await prisma.transaction.deleteMany();
    onCharge = http(200, { status: { code, message: 'Internal error' } });
    const payment = await pay('airtel');
    assert.equal(payment.status, 'PENDING', String(code));
    assert.equal(payment.errorCode, undefined, String(code));
  }
});

test('result codes sent as numbers are read like text', async () => {
  const replies: [Provider, unknown, unknown][] = [
    ['airtel', { status: { code: 200 } }, { status: { code: 400, message: 'Rejected' } }],
    ['zamtel', { ResponseCode: 0 }, { ResponseCode: 1, ResponseDescription: 'Rejected' }],
  ];
  for (const [provider, accepted, rejected] of replies) {
    await prisma.transaction.deleteMany();
    onCharge = http(200, accepted);
    const payment = await pay(provider);
    assert.equal(payment.status, 'PENDING', provider);
    assert.ok(payment.providerTransactionId, provider);

    await prisma.transaction.deleteMany();
    onCharge = http(200, rejected);
    const failed = await pay(provider);
    assert.equal(failed.status, 'FAILED', provider);
    assert.equal(typeof failed.errorCode, 'string', provider);
  }
});

test('a status check reads result codes sent as numbers', async () => {
  const { transactionId } = await pay('zamtel');
  onStatus = http(200, { ResponseCode: 0, TransactionStatus: 'Completed' });
  assert.equal((await service.getTransactionStatus(transactionId)).status, 'SUCCESSFUL');

  const replies: [Provider, unknown][] = [
    ['zamtel', { ResponseCode: 1, TransactionStatus: 'Failed' }],
    ['airtel', { status: { code: 200 }, data: { transaction: { status: 'TF' } } }],
  ];
  for (const [provider, reply] of replies) {
    await prisma.transaction.deleteMany();
    onCharge = noResponse('ECONNABORTED');
    const pending = await pay(provider);
    onStatus = http(200, reply);
    assert.equal((await service.getTransactionStatus(pending.transactionId)).status, 'FAILED', provider);
  }
});

// How the merchant SDK waits for a payment and uses payment links. fetch is replaced by a fake, so
// nothing leaves this process.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ZamPay } from '../../sdk/src/index';

const zampay = new ZamPay({ apiKey: 'key', apiSecret: 'secret', baseUrl: 'http://gateway.test' });
const status = (value: string) => ({ success: true, data: { transactionId: 'tx-1', status: value } });
const failure = (code: string) => ({ success: false, error: { code, message: `Refused: ${code}` } });

let replies: (object | Error)[]; // in order; the last one repeats
let calls: number;
let lastRequest: { url: string; method: string; body: any; headers: any };

globalThis.fetch = (async (url: string, { method, headers, body }: any) => {
  lastRequest = { url, method, headers, body: body && JSON.parse(body) };
  const reply = replies[Math.min(calls++, replies.length - 1)];
  if (reply instanceof Error) throw reply;
  return { json: async () => reply };
}) as any;

const wait = (timeout: number) => zampay.waitForCompletion('tx-1', { pollInterval: 5, timeout });

beforeEach(() => {
  calls = 0;
});

test('giving up says the payment is unconfirmed, not that it failed', async () => {
  replies = [status('PENDING')];
  await assert.rejects(wait(40), (error: any) => {
    assert.equal(error.code, 'PAYMENT_UNCONFIRMED');
    assert.match(error.message, /tx-1 .*may still go through/);
    assert.match(error.message, /do not charge again/i);
    return true;
  });
  assert.ok(calls > 1);
});

test('a payment the provider timed out is a result, not an error', async () => {
  replies = [status('PENDING'), status('TIMEOUT')];
  assert.equal((await wait(2000)).status, 'TIMEOUT');
});

test('errors that waiting cannot fix are reported straight away', async () => {
  for (const code of ['UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND']) {
    calls = 0;
    replies = [failure(code)];
    await assert.rejects(wait(100), { code, message: `Refused: ${code}` });
    assert.equal(calls, 1, code);
  }
});

test('temporary problems are retried', async () => {
  replies = [new Error('Network error'), failure('INTERNAL_ERROR'), failure('RATE_LIMIT'), status('SUCCESSFUL')];
  assert.equal((await wait(2000)).status, 'SUCCESSFUL');
  assert.equal(calls, 4);
});

// ---- Payment links ----

const checkout = (value: string) => ({ success: true, data: { checkoutId: 'co-1', status: value } });
const waitForCheckout = (timeout: number, onStatusChange?: (status: string) => void) =>
  zampay.waitForCheckout('co-1', { pollInterval: 5, timeout, onStatusChange });

test('creating a payment link sends the order and returns the link', async () => {
  const data = { checkoutId: 'co-1', url: 'http://pay.test/#token', status: 'OPEN' };
  replies = [{ success: true, data }];
  const order = { amount: 150, reference: 'INV-001', description: 'Two bags of maize' };

  assert.deepEqual(await zampay.createCheckout(order), data);
  assert.equal(lastRequest.method, 'POST');
  assert.equal(lastRequest.url, 'http://gateway.test/api/v1/checkouts');
  assert.equal(lastRequest.headers['X-API-Key'], 'key');
  assert.deepEqual(lastRequest.body, order);
});

test('a refused payment link gives the error code from the server', async () => {
  replies = [failure('DUPLICATE_REFERENCE')];
  await assert.rejects(zampay.createCheckout({ amount: 1, reference: 'INV-001' }), {
    name: 'ZamPayError',
    code: 'DUPLICATE_REFERENCE',
  });
});

test('getting a checkout asks for it by ID', async () => {
  replies = [checkout('PAID')];
  assert.equal((await zampay.getCheckout('co-1')).status, 'PAID');
  assert.equal(lastRequest.method, 'GET');
  assert.equal(lastRequest.url, 'http://gateway.test/api/v1/checkouts/co-1');
});

test('waiting for a checkout continues while the customer can still pay', async () => {
  // OPEN after PENDING: the first attempt failed and the customer tried again
  replies = ['OPEN', 'PENDING', 'OPEN', 'PENDING', 'PAID'].map(checkout);
  const seen: string[] = [];
  assert.equal((await waitForCheckout(2000, (value) => seen.push(value))).status, 'PAID');
  assert.deepEqual(seen, ['OPEN', 'PENDING', 'OPEN', 'PENDING', 'PAID']);
});

test('a checkout that failed or expired is a result, not an error', async () => {
  for (const value of ['FAILED', 'EXPIRED']) {
    calls = 0;
    replies = [checkout('OPEN'), checkout(value)];
    assert.equal((await waitForCheckout(2000)).status, value);
  }
});

test('giving up on a checkout says it may still be paid', async () => {
  replies = [checkout('PENDING')];
  await assert.rejects(waitForCheckout(40), (error: any) => {
    assert.equal(error.code, 'PAYMENT_UNCONFIRMED');
    assert.match(error.message, /co-1 .*may still be paid/);
    return true;
  });
});

test('waiting for a checkout stops on a wrong key but retries network errors', async () => {
  replies = [new Error('Network error'), failure('UNAUTHORIZED')];
  await assert.rejects(waitForCheckout(2000), { code: 'UNAUTHORIZED' });
  assert.equal(calls, 2);
});

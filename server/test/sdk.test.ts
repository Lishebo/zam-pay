// How the merchant SDK waits for a payment. fetch is replaced by a fake, so
// nothing leaves this process.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ZamPay } from '../../sdk/src/index';

const zampay = new ZamPay({ apiKey: 'key', apiSecret: 'secret', baseUrl: 'http://gateway.test' });
const status = (value: string) => ({ success: true, data: { transactionId: 'tx-1', status: value } });
const failure = (code: string) => ({ success: false, error: { code, message: `Refused: ${code}` } });

let replies: (object | Error)[]; // in order; the last one repeats
let calls: number;

globalThis.fetch = (async () => {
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

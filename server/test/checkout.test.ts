// How the checkout page submits payments while an earlier one is unresolved.
// The API is replaced by a fake that treats references like the real one, so
// nothing leaves this process.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { CheckoutDetails, loadUnresolved, submitCheckout } from '../../client/src/api/checkout';

const stored = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  },
});

let payments: any[]; // every payment the API created, so every charge
let loseReply: 'before' | 'after' | null; // drop the connection around the charge

globalThis.fetch = (async (url: string, options: RequestInit) => {
  const reply = (body: unknown) => ({ json: async () => body });
  if (options.method !== 'POST') {
    const payment = payments.find((p) => url.includes(`/${p.transactionId}/`));
    return reply(
      payment ? { success: true, data: { ...payment } } : { success: false, error: { code: 'NOT_FOUND' } }
    );
  }
  if (loseReply === 'before') throw new Error('Network error');
  const request = JSON.parse(options.body as string);
  if (!(request.amount > 0)) return reply({ success: false, error: { code: 'VALIDATION_ERROR' } });

  let payment = payments.find((p) => p.externalId === request.externalId);
  if (payment && (payment.amount !== request.amount || payment.phoneNumber !== request.phoneNumber)) {
    return reply({ success: false, error: { code: 'DUPLICATE_REFERENCE', message: 'Already used' } });
  }
  if (!payment) {
    payment = { ...request, transactionId: `tx-${payments.length + 1}`, status: 'PENDING' };
    payments.push(payment);
  }
  if (loseReply === 'after') throw new Error('Network error');
  return reply({ success: true, data: { ...payment } });
}) as any;

const pay = (changes: Partial<CheckoutDetails> = {}) =>
  submitCheckout({ provider: 'mtn', amount: 100, phoneNumber: '0961234567', reference: '', ...changes });

beforeEach(() => {
  stored.clear();
  payments = [];
  loseReply = null;
});

test('retrying an unconfirmed payment follows it without charging again', async () => {
  await pay();
  const retry = await pay({ phoneNumber: '+260 96 1234567' });
  assert.equal(retry.kind === 'started' && retry.payment.transactionId, 'tx-1');
  assert.equal(payments.length, 1);
});

test('typing a reference before retrying does not charge again', async () => {
  await pay();
  assert.equal((await pay({ reference: 'INV-7' })).kind, 'started');
  assert.equal(payments.length, 1);
});

test('an earlier success is never shown as the result of a new payment', async () => {
  for (const amount of [100, 50]) {
    stored.clear();
    payments = [];
    await pay();
    payments[0].status = 'SUCCESSFUL';

    const notice = await pay({ amount });
    assert.equal(notice.kind, 'notice');
    assert.match(notice.kind === 'notice' ? notice.message : '', /earlier payment of K100\.00/);
    assert.equal(payments.length, 1);

    // Once told, the customer can pay again.
    assert.equal((await pay({ amount })).kind, 'started');
    assert.equal(payments.length, 2);
  }
});

test('a different payment waits until the earlier one is settled', async () => {
  await pay();
  assert.equal((await pay({ amount: 50 })).kind, 'notice');
  assert.equal(payments.length, 1);

  for (const status of ['FAILED', 'CANCELLED', 'TIMEOUT']) {
    payments.at(-1).status = status;
    assert.equal((await pay({ amount: 50 })).kind, 'started', status);
  }
  assert.equal(payments.length, 4);
});

test('a lost reply does not lead to a second charge', async () => {
  for (const amount of [100, 50]) {
    stored.clear();
    payments = [];
    loseReply = 'after';
    await assert.rejects(pay());
    loseReply = null;

    // Same details follow the payment; other details have to wait for it.
    assert.equal((await pay({ amount })).kind, amount === 100 ? 'started' : 'notice');
    assert.equal(payments.length, 1);

    payments[0].status = 'SUCCESSFUL';
    assert.equal((await pay({ amount })).kind, 'notice');
    assert.equal(payments.length, 1);
  }
});

test('a request that never arrived does not block the next one', async () => {
  loseReply = 'before';
  await assert.rejects(pay());
  loseReply = null;
  assert.equal((await pay({ amount: 50 })).kind, 'started');
  assert.equal(payments.length, 1);
});

test('refused requests are not remembered as unresolved', async () => {
  assert.equal((await pay({ amount: 0, reference: 'INV-1' })).kind, 'failed');
  assert.equal(loadUnresolved(), null);

  await pay({ reference: 'INV-1' });
  stored.clear(); // a new tab
  assert.equal((await pay({ amount: 50, reference: 'INV-1' })).kind, 'failed');
  assert.equal(loadUnresolved(), null);
});

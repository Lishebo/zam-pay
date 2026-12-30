// Which merchant API keys the server accepts at startup.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const DEMO_KEY = 'zpk_test_zampaydemo2024';
const REFUSED = /MERCHANT_API_KEY/;

// Loads the config again, as a fresh start would. A missing key is given as ''
// so that a developer's own server/.env cannot fill it in.
function start(nodeEnv: string, merchantKey: string): string {
  process.env.NODE_ENV = nodeEnv;
  process.env.MERCHANT_API_KEY = merchantKey;
  delete require.cache[require.resolve('../src/config')];
  return require('../src/config').config.merchant.apiKey;
}

test('production refuses to start without a merchant key', () => {
  assert.throws(() => start('production', ''), REFUSED);
  assert.throws(() => start('production', '   '), REFUSED);
});

test('production refuses to start with the public demo key', () => {
  assert.throws(() => start('production', DEMO_KEY), REFUSED);
  assert.throws(() => start('production', ` ${DEMO_KEY} `), REFUSED);
});

test('production starts with a key of its own', () => {
  assert.equal(start('production', 'example-key-for-this-test'), 'example-key-for-this-test');
});

test('development still falls back to the demo key', () => {
  assert.equal(start('development', ''), DEMO_KEY);
});

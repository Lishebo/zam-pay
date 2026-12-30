// Rate limits on the real app. Requests carry no API key, so each one is
// refused with 401 until its limit is reached and 429 after that. Nothing
// reaches the database or a provider.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import axios from 'axios';
import express from 'express';

process.env.LOG_LEVEL = 'silent-in-tests';
axios.defaults.adapter = async () => {
  throw new Error('Tests must not make provider HTTP calls');
};

// The app starts listening when it is imported; the test picks its own port.
(express.application as any).listen = () => undefined;

let server: Server;
let baseUrl: string;

// A fresh copy of the app for each test, so the counters start at zero.
beforeEach(async () => {
  server?.close();
  for (const id of Object.keys(require.cache)) {
    if (/[\\/]server[\\/]src[\\/]/.test(id)) delete require.cache[id];
  }
  const app = require('../src/index').default;
  server = createServer(app).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/payments`;
});

after(() => {
  server.close();
  server.closeAllConnections();
});

const startPayment = () => send('/initiate', 'POST');
const checkStatus = () => send('/some-payment/status', 'GET');

async function send(path: string, method: string) {
  const res = await fetch(baseUrl + path, { method });
  const body: any = await res.json();
  return { status: res.status, code: body.error.code };
}

async function repeat(times: number, request: typeof startPayment) {
  for (let i = 0; i < times; i++) assert.equal((await request()).status, 401, `request ${i + 1}`);
}

test('waiting for slow payments does not block new payments', async () => {
  await repeat(300, checkStatus);
  assert.equal((await startPayment()).status, 401);
});

test('starting payments is still limited to 100 per 15 minutes', async () => {
  await repeat(100, startPayment);
  assert.deepEqual(await startPayment(), { status: 429, code: 'RATE_LIMIT' });
});

test('payments already started can be checked after the payment limit is reached', async () => {
  await repeat(100, startPayment);
  assert.equal((await startPayment()).status, 429);
  assert.equal((await checkStatus()).status, 401);
});

test('status checks have a limit of their own', async () => {
  await repeat(600, checkStatus);
  assert.deepEqual(await checkStatus(), { status: 429, code: 'RATE_LIMIT' });
});

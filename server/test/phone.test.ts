import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectProvider,
  normalizePhone,
  toLocalNumber,
  validatePhoneForProvider,
} from '../src/utils/phone';

test('normalizePhone converts every accepted format to 260XXXXXXXXX', () => {
  const cases: [string, string][] = [
    ['0961234567', '260961234567'],
    ['961234567', '260961234567'],
    ['771234567', '260771234567'],
    ['260961234567', '260961234567'],
    ['+260971234567', '260971234567'],
    ['095 123 4567', '260951234567'],
    ['+260 (95) 123-4567', '260951234567'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizePhone(input), expected, input);
  }
});

test('normalizePhone rejects numbers that are not Zambian mobile formats', () => {
  const invalid = [
    '',
    'not a number',
    '096123456', // one digit short
    '09612345678', // one digit long
    '26096123456', // country code, one digit short
    '861234567', // nine digits, wrong leading digit
    '+27821234567', // South Africa
  ];
  for (const input of invalid) {
    assert.throws(() => normalizePhone(input), /Invalid Zambian phone number/, input);
  }
});

test('toLocalNumber strips the country code for Airtel', () => {
  assert.equal(toLocalNumber('+260971234567'), '971234567');
  assert.equal(toLocalNumber('0971234567'), '971234567');
});

test('detectProvider maps each supported prefix', () => {
  const cases: [string, string][] = [
    ['0961234567', 'mtn'],
    ['0761234567', 'mtn'],
    ['0971234567', 'airtel'],
    ['0771234567', 'airtel'],
    ['0951234567', 'zamtel'],
    ['0751234567', 'zamtel'],
    ['+260971234567', 'airtel'],
    ['951234567', 'zamtel'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(detectProvider(input), expected, input);
  }
});

test('detectProvider rejects an unsupported prefix', () => {
  assert.throws(() => detectProvider('0991234567'), /Cannot detect provider/);
});

test('validatePhoneForProvider matches only the owning provider', () => {
  assert.equal(validatePhoneForProvider('0961234567', 'mtn'), true);
  assert.equal(validatePhoneForProvider('0961234567', 'airtel'), false);
  assert.equal(validatePhoneForProvider('invalid', 'mtn'), false);
});

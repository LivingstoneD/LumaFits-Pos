'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { toKobo, validDate, cleanText } = require('../utils/ownerFinanceValidation');

test('currency input is converted to integer kobo', () => {
  assert.equal(toKobo('1250.50'), 125050);
  assert.equal(toKobo('0.01'), 1);
  assert.equal(toKobo('10.999'), 1100);
});

test('invalid, zero and excessive transaction amounts are rejected', () => {
  assert.equal(toKobo('0'), null);
  assert.equal(toKobo('-20'), null);
  assert.equal(toKobo('abc'), null);
  assert.equal(toKobo('100000000001'), null);
});

test('date validation rejects malformed and impossible calendar dates', () => {
  assert.equal(validDate('2027-01-01'), true);
  assert.equal(validDate('2027-02-29'), false);
  assert.equal(validDate('2027-13-01'), false);
  assert.equal(validDate('01-01-2027'), false);
});

test('text fields are trimmed and bounded', () => {
  assert.equal(cleanText('  note  '), 'note');
  assert.equal(cleanText('x'.repeat(10), 4), 'xxxx');
  assert.equal(cleanText(null), '');
});

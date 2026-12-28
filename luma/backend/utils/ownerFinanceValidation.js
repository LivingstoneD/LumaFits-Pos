'use strict';

function toKobo(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 100000000000) return null;
  return Math.round((n + Number.EPSILON) * 100);
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function cleanText(value, max = 100) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
module.exports = { toKobo, validDate, cleanText };

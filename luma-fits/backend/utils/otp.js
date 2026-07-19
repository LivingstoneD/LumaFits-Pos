const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { db } = require('../config/firebase');
const { COLLECTIONS } = require('../config/constants');

const OTP_TTL_MINUTES = 10;

function hashOtp(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 999999)); // 6 digits
}

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  if (!process.env.SMTP_HOST) return null; // email not configured yet
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

/**
 * Generates an OTP, stores its hash + expiry on the user's Firestore doc under
 * a named "purpose" (so different actions can't reuse each other's codes),
 * and emails it. Throws if SMTP isn't configured.
 */
async function issueOtp(uid, email, purpose) {
  const t = getTransporter();
  if (!t) {
    throw Object.assign(new Error('Email delivery is not configured on the server yet (SMTP env vars missing)'), { statusCode: 500 });
  }

  const code = generateOtpCode();
  const expiresAt = Date.now() + OTP_TTL_MINUTES * 60 * 1000;

  await db.collection(COLLECTIONS.USERS).doc(uid).update({
    otp: { purpose, codeHash: hashOtp(code), expiresAt },
  });

  await t.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: 'Luma Fits — Your verification code',
    text: `Your verification code is ${code}. It expires in ${OTP_TTL_MINUTES} minutes. If you didn't request this, you can ignore this email.`,
    html: `<p>Your verification code is:</p><h2 style="letter-spacing:4px;">${code}</h2><p>It expires in ${OTP_TTL_MINUTES} minutes. If you didn't request this, you can ignore this email.</p>`,
  });

  return true;
}

/**
 * Verifies a submitted code against the stored hash for the given purpose,
 * checks expiry, and clears it on success so it can't be reused.
 */
async function verifyOtp(uid, purpose, submittedCode) {
  const doc = await db.collection(COLLECTIONS.USERS).doc(uid).get();
  const stored = doc.data()?.otp;

  if (!stored || stored.purpose !== purpose) {
    throw Object.assign(new Error('No verification code was requested. Please request a new one.'), { statusCode: 400 });
  }
  if (Date.now() > stored.expiresAt) {
    throw Object.assign(new Error('This code has expired. Please request a new one.'), { statusCode: 400 });
  }
  if (hashOtp(String(submittedCode)) !== stored.codeHash) {
    throw Object.assign(new Error('Incorrect code. Please try again.'), { statusCode: 400 });
  }

  await db.collection(COLLECTIONS.USERS).doc(uid).update({ otp: null });
  return true;
}

module.exports = { issueOtp, verifyOtp };

const admin = require('firebase-admin');

// Initialize Firebase Admin using service account credentials from env vars.
// In Render, set these as environment variables in the Web Service dashboard
// (never commit a service account JSON file to source control).
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      // Render env vars store \n as literal characters, so we convert them back
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    }),
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
  });
}

const db = admin.firestore();
const auth = admin.auth();
const bucket = admin.storage().bucket();

// Firestore settings: ignore undefined properties instead of throwing
db.settings({ ignoreUndefinedProperties: true });

module.exports = { admin, db, auth, bucket };

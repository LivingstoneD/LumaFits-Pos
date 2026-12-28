const admin = require('firebase-admin');
const fs = require('fs');

// Preferred: read the whole service account JSON from a Render "Secret File".
// This avoids ever hand-pasting the private key into a text box, which is where
// corruption (autocorrect, line-break mangling, stray characters) tends to happen.
// Fallback: build credentials from individual env vars (older setup).
const SECRET_FILE_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS || '/etc/secrets/serviceAccountKey.json';

function loadCredential() {
  if (fs.existsSync(SECRET_FILE_PATH)) {
    const serviceAccount = JSON.parse(fs.readFileSync(SECRET_FILE_PATH, 'utf8'));
    return admin.credential.cert(serviceAccount);
  }
  return admin.credential.cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  });
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: loadCredential(),
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
  });
}

const db = admin.firestore();
const auth = admin.auth();
const bucket = admin.storage().bucket();

// Firestore settings: ignore undefined properties instead of throwing
db.settings({ ignoreUndefinedProperties: true });

module.exports = { admin, db, auth, bucket };

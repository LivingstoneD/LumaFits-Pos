// frontend/js/firebase-config.js
// Initializes the Firebase client SDK used for Authentication (Firestore/Storage
// reads on the client are intentionally NOT used for sensitive data — all business
// data goes through the backend REST API so RBAC is enforced server-side).

var firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
var fbAuth = firebase.auth();

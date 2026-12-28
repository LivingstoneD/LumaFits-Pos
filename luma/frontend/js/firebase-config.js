// frontend/js/firebase-config.js
// Initializes the Firebase client SDK used for Authentication (Firestore/Storage
// reads on the client are intentionally NOT used for sensitive data — all business
// data goes through the backend REST API so RBAC is enforced server-side).

var firebaseConfig = {
  apiKey: "AIzaSyAmUTCsUsP2A6W0mKkQ9TrZeiU3FPXvqvc",
  authDomain: "lumafits-pos.firebaseapp.com",
  projectId: "lumafits-pos",
  storageBucket: "lumafits-pos.firebasestorage.app",
  messagingSenderId: "289621374868",
  appId: "1:289621374868:web:05ce8607c0e4bdd75e8181"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
var fbAuth = firebase.auth();

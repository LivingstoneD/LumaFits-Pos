// frontend/js/storage.js
// Uploads a file to Firebase Storage and returns its public download URL.
// Requires firebase-storage-compat.js to be loaded before this script.

async function uploadImage(file, pathPrefix) {
  if (!file) return null;
  const storageRef = firebase.storage().ref();
  const ext = file.name.split('.').pop();
  const fileName = `${pathPrefix}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const ref = storageRef.child(fileName);
  const snapshot = await ref.put(file);
  return await snapshot.ref.getDownloadURL();
}

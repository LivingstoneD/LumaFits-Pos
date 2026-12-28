// frontend/js/storage.js
// Uploads a file to Cloudinary (free tier, no card needed) and returns its
// public URL. Requires js/cloudinary-config.js to be loaded before this script.

async function uploadImage(file, folder) {
  if (!file) return null;

  if (!CLOUDINARY_CLOUD_NAME || CLOUDINARY_CLOUD_NAME === 'YOUR_CLOUD_NAME') {
    throw new Error('Image uploads are not configured yet — set up Cloudinary in js/cloudinary-config.js first.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  formData.append('folder', `luma-fits/${folder}`);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
    method: 'POST',
    body: formData,
  });

  const data = await res.json();
  if (!res.ok || !data.secure_url) {
    throw new Error(data.error?.message || 'Image upload failed');
  }
  return data.secure_url;
}

// frontend/js/cloudinary-config.js
//
// Cloudinary is used for product/category/store-logo image uploads instead of
// Firebase Storage, since Firebase now requires a paid (Blaze) plan for Storage
// even to stay within the free usage tier. Cloudinary's free tier needs no card.
//
// SETUP (one-time, ~2 minutes):
// 1. Create a free account at https://cloudinary.com/users/register_free
// 2. On your Cloudinary Dashboard, copy your "Cloud name" (shown at the top).
// 3. Go to Settings (gear icon) → Upload tab → scroll to "Upload presets" →
//    click "Add upload preset".
//    - Set "Signing Mode" to "Unsigned" (required — this lets the browser
//      upload directly without exposing any secret key).
//    - Give it a name you'll remember, e.g. "luma_fits_unsigned".
//    - Save.
// 4. Paste your Cloud name and preset name below.

var CLOUDINARY_CLOUD_NAME = "YOUR_CLOUD_NAME";
var CLOUDINARY_UPLOAD_PRESET = "YOUR_UPLOAD_PRESET";

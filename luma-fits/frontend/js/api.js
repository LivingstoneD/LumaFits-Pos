// frontend/js/api.js
// Thin wrapper around fetch that attaches the current Firebase ID token
// and points at the Render backend URL.

if (typeof API_BASE_URL === 'undefined') {
  var API_BASE_URL = "https://luma-fits-api.onrender.com/api";
}

async function apiRequest(path, { method = 'GET', body, params } = {}) {
  const user = fbAuth.currentUser;
  if (!user) {
    window.location.href = 'index.html';
    return;
  }
  const token = await user.getIdToken();

  let url = `${API_BASE_URL}${path}`;
  if (params) {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''));
    if ([...query].length) url += `?${query.toString()}`;
  }

  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const json = await res.json().catch(() => ({ success: false, message: 'Unexpected server response' }));

  if (!res.ok || !json.success) {
    throw new Error(json.message || 'Request failed');
  }
  return json.data;
}

const api = {
  get: (path, params) => apiRequest(path, { method: 'GET', params }),
  post: (path, body) => apiRequest(path, { method: 'POST', body }),
  patch: (path, body) => apiRequest(path, { method: 'PATCH', body }),
  delete: (path) => apiRequest(path, { method: 'DELETE' }),
};

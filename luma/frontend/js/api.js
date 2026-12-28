// frontend/js/api.js
// Thin wrapper around fetch that attaches the current Firebase ID token
// and points at the Render backend URL.

var API_BASE_URL = "https://lumafits-pos-api.onrender.com/api";

async function apiRequest(path, { method = 'GET', body, params, idempotencyKey } = {}) {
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
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const json = await res.json().catch(() => ({ success: false, message: 'Unexpected server response' }));

  if (!res.ok || !json.success) {
    const error = new Error(json.message || 'Request failed');
    error.status = res.status;
    error.response = json;
    throw error;
  }
  return json.data;
}

var api = {
  get: (path, params) => apiRequest(path, { method: 'GET', params }),
  post: (path, body, options = {}) => apiRequest(path, { method: 'POST', body, ...options }),
  patch: (path, body) => apiRequest(path, { method: 'PATCH', body }),
  put: (path, body) => apiRequest(path, { method: 'PUT', body }),
  remove: (path) => apiRequest(path, { method: 'DELETE' }),
};

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

let authToken = localStorage.getItem('token') || '';

export function setApiToken(token) {
  authToken = token || '';
  if (token) {
    localStorage.setItem('token', token);
  } else {
    localStorage.removeItem('token');
  }
}

export function getApiToken() {
  return authToken;
}

export async function apiRequest(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && path !== '/api/auth/login') {
    setApiToken('');
    window.dispatchEvent(new Event('auth:unauthorized'));
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }

  return data;
}

export const api = {
  login: (email, password) =>
    apiRequest('/api/auth/login', { method: 'POST', body: { email, password } }),
  getMe: () => apiRequest('/api/auth/me'),
  getUsers: () => apiRequest('/api/users'),
  createUser: (payload) => apiRequest('/api/users', { method: 'POST', body: payload }),
  getMeetings: () => apiRequest('/api/meetings'),
  getMeeting: (id) => apiRequest(`/api/meetings/${id}`),
  createMeeting: (payload) => apiRequest('/api/meetings', { method: 'POST', body: payload }),
  deleteMeeting: (id) => apiRequest(`/api/meetings/${id}`, { method: 'DELETE' }),
  getMom: (meetingId) => apiRequest(`/api/meetings/${meetingId}/mom`),
  generateMom: (meetingId) =>
    apiRequest(`/api/meetings/${meetingId}/mom/generate`, { method: 'POST' }),
  updateMom: (meetingId, payload) =>
    apiRequest(`/api/meetings/${meetingId}/mom`, { method: 'PUT', body: payload }),
  finalizeMom: (meetingId) =>
    apiRequest(`/api/meetings/${meetingId}/mom/finalize`, { method: 'POST' }),
  toggleActionItem: (meetingId, itemId, completed) =>
    apiRequest(`/api/meetings/${meetingId}/mom/action-items/${itemId}`, {
      method: 'PATCH',
      body: { completed },
    }),
};

export { API_BASE };

'use client';

export async function apiRequest(path, data, method) {
  const token = typeof window !== 'undefined' ? window.sessionStorage.getItem('token') || '' : '';
  const options = {
    method: method || (data !== undefined ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    }
  };
  if (data !== undefined) options.body = JSON.stringify(data);
  const r = await fetch('/api/' + path, options);
  if (r.status === 401 && typeof window !== 'undefined') {
    const t = window.prompt('Workspace access token');
    if (t) {
      window.sessionStorage.setItem('token', t);
      return apiRequest(path, data, method);
    }
  }
  const result = await r.json();
  if (!r.ok) throw Error(result.error || 'Request failed');
  return result;
}

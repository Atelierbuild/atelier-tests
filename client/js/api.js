// Thin wrapper around fetch for the Atelier JSON API.
export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code; // e.g. 'plan_limit'
  }
}

async function request(method, url, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) {
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch('/api' + url, opts);
  } catch {
    throw new ApiError('You appear to be offline. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => ({}));
  // Any change to your account (profile, plan, password…) forgets the copy pages draw from,
  // as does the server saying you're signed out.
  if ((method !== 'GET' && url.startsWith('/auth/')) || res.status === 401) {
    try {
      if (data.user) sessionStorage.setItem('atelier.me', JSON.stringify(data.user));
      else sessionStorage.removeItem('atelier.me');
    } catch {
      /* storage blocked */
    }
  }
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/auth/')) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.href = `/login.html?next=${next}`;
    }
    throw new ApiError(data.error || 'Something went wrong.', res.status, data.code);
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  patch: (url, body = {}) => request('PATCH', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  del: (url, body) => request('DELETE', url, body),
  upload: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('POST', '/uploads', fd);
  },
  uploadAudio: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('POST', '/uploads/audio', fd);
  },
};

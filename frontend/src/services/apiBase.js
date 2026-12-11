export function resolveApiBase(configuredBase, { production = false, pageOrigin } = {}) {
  const configured = typeof configuredBase === 'string' ? configuredBase.trim() : '';
  const apiBase = (configured || '/api').replace(/\/+$/, '') || '/';

  let target;
  try {
    target = new URL(apiBase, pageOrigin);
  } catch {
    throw new Error('VITE_API_BASE_URL must be a valid HTTP(S) API URL.');
  }

  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash) {
    throw new Error('VITE_API_BASE_URL must be a valid HTTP(S) API URL without credentials or query parameters.');
  }
  if (!target.pathname.replace(/\/+$/, '').endsWith('/api')) {
    throw new Error('VITE_API_BASE_URL must include the backend /api path.');
  }
  if (production && target.protocol !== 'https:') {
    throw new Error('VITE_API_BASE_URL must use HTTPS in production.');
  }

  return apiBase;
}

export function buildApiUrl(apiBase, endpoint) {
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/')) {
    throw new Error('API endpoint must be a root-relative path.');
  }

  const normalizedEndpoint = endpoint.startsWith('/api/') ? endpoint.slice('/api'.length) : endpoint;
  const normalizedBase = apiBase.replace(/\/+$/, '');
  return `${normalizedBase}${normalizedEndpoint}`;
}

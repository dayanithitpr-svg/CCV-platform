export function buildContentSecurityPolicy(apiBase, pageOrigin = 'https://blockcert.invalid') {
  const configured = typeof apiBase === 'string' && apiBase.trim() ? apiBase.trim() : '/api';
  let apiUrl;
  try {
    apiUrl = new URL(configured, pageOrigin);
  } catch {
    throw new Error('VITE_API_BASE_URL must be valid before the frontend CSP can be built.');
  }

  if (!['http:', 'https:'].includes(apiUrl.protocol) || apiUrl.username || apiUrl.password ||
      apiUrl.search || apiUrl.hash || !apiUrl.pathname.replace(/\/+$/, '').endsWith('/api')) {
    throw new Error('VITE_API_BASE_URL is not valid for the frontend CSP.');
  }
  if (new URL(pageOrigin).protocol === 'https:' && apiUrl.protocol !== 'https:') {
    throw new Error('A production frontend CSP cannot allow an insecure API origin.');
  }

  const apiSource = apiUrl.origin === new URL(pageOrigin).origin ? '' : ` ${apiUrl.origin}`;
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    `connect-src 'self'${apiSource}`,
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    'upgrade-insecure-requests',
  ].join('; ');
}

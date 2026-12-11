import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApiUrl, resolveApiBase } from '../src/services/apiBase.js';

test('API base defaults to the same-origin API path', () => {
  assert.equal(resolveApiBase(undefined, { pageOrigin: 'http://localhost:5173' }), '/api');
});

test('API base trims whitespace and trailing slashes', () => {
  assert.equal(
    resolveApiBase('  https://api.example.edu/api///  ', { production: true, pageOrigin: 'https://credentials.example.edu' }),
    'https://api.example.edu/api',
  );
});

test('production API base rejects insecure HTTP URLs', () => {
  assert.throws(
    () => resolveApiBase('http://api.example.edu/api', { production: true, pageOrigin: 'https://credentials.example.edu' }),
    /must use HTTPS in production/,
  );
});

test('API base must include the backend API path', () => {
  assert.throws(
    () => resolveApiBase('https://api.example.edu', { production: true, pageOrigin: 'https://credentials.example.edu' }),
    /must include the backend \/api path/,
  );
});

test('API base rejects credentials, query strings, and unsupported schemes', () => {
  for (const base of [
    'https://user:password@api.example.edu/api',
    'https://api.example.edu/api?token=secret',
    'ftp://api.example.edu/api',
  ]) {
    assert.throws(
      () => resolveApiBase(base, { production: true, pageOrigin: 'https://credentials.example.edu' }),
      /valid HTTP\(S\) API URL/,
    );
  }
});

test('API request and download paths use the configured API origin consistently', () => {
  const apiBase = resolveApiBase('https://api.example.edu/api/', {
    production: true,
    pageOrigin: 'https://credentials.example.edu',
  });

  assert.equal(buildApiUrl(apiBase, '/auth/login'), 'https://api.example.edu/api/auth/login');
  assert.equal(buildApiUrl(apiBase, '/api/documents/ipfs/bafybeigdyrzt'), 'https://api.example.edu/api/documents/ipfs/bafybeigdyrzt');
  assert.throws(() => buildApiUrl(apiBase, 'https://other.example.edu/api/auth/login'), /root-relative path/);
});

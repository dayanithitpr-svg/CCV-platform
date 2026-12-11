import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContentSecurityPolicy } from '../src/security/contentSecurityPolicy.js';

test('default same-origin API policy allows only app scripts and same-origin connections', () => {
  const policy = buildContentSecurityPolicy('/api');
  assert.match(policy, /script-src 'self'/);
  assert.match(policy, /connect-src 'self'/);
  assert.doesNotMatch(policy, /connect-src[^;]*https:\/\//);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /base-uri 'self'/);
});

test('separate HTTPS API is explicitly added to connect-src', () => {
  const policy = buildContentSecurityPolicy('https://api.example.edu/api');
  assert.match(policy, /connect-src 'self' https:\/\/api\.example\.edu/);
});

test('CSP rejects insecure production API origins and malformed API paths', () => {
  assert.throws(() => buildContentSecurityPolicy('http://api.example.edu/api'), /insecure API origin/);
  assert.throws(() => buildContentSecurityPolicy('https://api.example.edu/other'), /not valid for the frontend CSP/);
});

test('policy keeps the existing Google Fonts assets explicit and blocks plugin objects', () => {
  const policy = buildContentSecurityPolicy('/api');
  assert.match(policy, /https:\/\/fonts\.googleapis\.com/);
  assert.match(policy, /https:\/\/fonts\.gstatic\.com/);
  assert.match(policy, /object-src 'none'/);
});

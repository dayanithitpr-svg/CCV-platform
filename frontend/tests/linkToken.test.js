import assert from 'node:assert/strict';
import test from 'node:test';
import { getBearerLinkToken, stripBearerLinkTokenFromUrl } from '../src/utils/linkToken.js';

test('bearer link parsing prefers the fragment and keeps legacy query links readable', () => {
  assert.equal(getBearerLinkToken('?token=legacy-token', '#token=fragment-token'), 'fragment-token');
  assert.equal(getBearerLinkToken('?token=legacy-token', ''), 'legacy-token');
  assert.equal(getBearerLinkToken('', ''), '');
});

test('bearer link cleanup removes tokens from query and fragment while preserving unrelated URL state', () => {
  const cleaned = stripBearerLinkTokenFromUrl(
    'https://credentials.example/reset-password?campaign=mail&token=secret-value#token=secret-value&step=confirm',
  );

  assert.equal(cleaned, '/reset-password?campaign=mail#step=confirm');
  assert.doesNotMatch(cleaned, /secret-value|token=/);
});

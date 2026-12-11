import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  assertAmoyNetwork,
  createCredentialContract,
  rejectBrowserLifecycleWrite,
  resolveCredentialContractAddress,
} from '../src/services/contractConfig.js';

const configuredMetadata = JSON.parse(await readFile(
  fileURLToPath(new URL('../src/contracts/contractAddress.json', import.meta.url)),
  'utf8'
));

test('credential contract configuration never falls back to the generic batch address', () => {
  assert.equal(resolveCredentialContractAddress(configuredMetadata), '');
  assert.equal(resolveCredentialContractAddress({
    address: '0x8ED130360DB4eCabCAAa3Eb9cf4afAb107c16f59',
    batchRegistryAddress: '0x8ED130360DB4eCabCAAa3Eb9cf4afAb107c16f59',
  }), '');
  assert.equal(
    resolveCredentialContractAddress({
      credentialVerificationAddress: '0x0000000000000000000000000000000000000001',
    }),
    '0x0000000000000000000000000000000000000001'
  );
  assert.throws(
    () => resolveCredentialContractAddress({
      address: '0x00000000000000000000000000000000000000a1',
      credentialVerificationAddress: '0x00000000000000000000000000000000000000a1',
    }),
    /must be distinct from the batch registry address/
  );
  assert.throws(
    () => resolveCredentialContractAddress({ credentialVerificationAddress: 'not-an-address' }),
    /CredentialVerification contract address is invalid/
  );
});

test('contract access requires an explicitly configured address and Polygon Amoy', async () => {
  await assert.rejects(
    createCredentialContract('', [{}], { getNetwork: async () => ({ chainId: 80002n }) }),
    /CredentialVerification contract address is not configured/
  );
  await assert.rejects(
    createCredentialContract('0x0000000000000000000000000000000000000001', [{}], {
      getNetwork: async () => ({ chainId: 31337n }),
    }),
    /require Polygon Amoy \(chain ID 80002\)/
  );
  await assert.doesNotReject(
    assertAmoyNetwork({ getNetwork: async () => ({ chainId: 80002n }) })
  );
  const contract = await createCredentialContract(
    '0x0000000000000000000000000000000000000001',
    [{ type: 'function', name: 'ping', inputs: [], outputs: [], stateMutability: 'view' }],
    { getNetwork: async () => ({ chainId: 80002n }) }
  );
  assert.equal(contract.target, '0x0000000000000000000000000000000000000001');
});

test('browser wallets cannot bypass the authenticated certificate lifecycle API', () => {
  assert.throws(rejectBrowserLifecycleWrite, /must use the authenticated backend API/);
});

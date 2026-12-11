import { ethers } from 'ethers';

const AMOY_CHAIN_ID = 80002n;

export function resolveCredentialContractAddress(metadata = {}) {
  const address = metadata?.credentialVerificationAddress;
  if (address === undefined || address === null || address === '') return '';
  if (typeof address !== 'string' || !ethers.isAddress(address)) {
    throw new Error('CredentialVerification contract address is invalid.');
  }
  const batchAddress = metadata?.batchRegistryAddress || metadata?.address;
  if (typeof batchAddress === 'string' && ethers.isAddress(batchAddress) &&
      ethers.getAddress(address) === ethers.getAddress(batchAddress)) {
    throw new Error('CredentialVerification address must be distinct from the batch registry address.');
  }
  return ethers.getAddress(address);
}

export async function assertAmoyNetwork(runner) {
  const provider = runner?.provider || runner;
  if (!provider || typeof provider.getNetwork !== 'function') {
    throw new Error('A provider connected to Polygon Amoy is required.');
  }

  let network;
  try {
    network = await provider.getNetwork();
  } catch {
    throw new Error('Polygon Amoy network could not be confirmed.');
  }

  if (network.chainId !== AMOY_CHAIN_ID) {
    throw new Error('Credential contract operations require Polygon Amoy (chain ID 80002).');
  }
  return provider;
}

export async function createCredentialContract(address, abi, runner) {
  if (!address) throw new Error('CredentialVerification contract address is not configured.');
  if (typeof address !== 'string' || !ethers.isAddress(address)) {
    throw new Error('CredentialVerification contract address is invalid.');
  }
  if (!Array.isArray(abi) || abi.length === 0) {
    throw new Error('CredentialVerification contract ABI is missing or invalid.');
  }
  await assertAmoyNetwork(runner);
  return new ethers.Contract(ethers.getAddress(address), abi, runner);
}

export function rejectBrowserLifecycleWrite() {
  throw new Error('Certificate lifecycle operations must use the authenticated backend API.');
}

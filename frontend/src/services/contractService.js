import contractAddressData from '../contracts/contractAddress.json';
import abiData from '../contracts/CredentialVerificationAbi.json';
import {
  createCredentialContract,
  rejectBrowserLifecycleWrite,
  resolveCredentialContractAddress,
} from './contractConfig.js';

export const CONTRACT_ADDRESS = resolveCredentialContractAddress(contractAddressData);
export const CONTRACT_ABI = abiData;

export async function getContractInstance(runner) {
  return createCredentialContract(CONTRACT_ADDRESS, CONTRACT_ABI, runner);
}

// Certificate lifecycle mutations go through the authenticated backend API so
// application roles, review state, audit records, and receipt reconciliation
// cannot be bypassed by a browser wallet helper.
export const anchorBatchOnChain = rejectBrowserLifecycleWrite;
export const issueCertificateOnChain = rejectBrowserLifecycleWrite;
export const revokeCertificateOnChain = rejectBrowserLifecycleWrite;

export async function verifyCertificateOnChain(provider, certificateId, candidateHashHex) {
  try {
    const contract = await getContractInstance(provider);
    const formattedHash = candidateHashHex.startsWith('0x')
      ? candidateHashHex
      : `0x${candidateHashHex}`;

    const exists = await contract.certificateExists(certificateId);
    if (!exists) {
      return { exists: false, valid: false, hashMatches: false };
    }

    const [isValid, isHashMatching, issuer, issuedAt] = await contract.verifyCertificate(
      certificateId,
      formattedHash
    );
    return {
      exists: true,
      valid: isValid,
      hashMatches: isHashMatching,
      issuer,
      issuedAt: new Date(Number(issuedAt) * 1000).toISOString(),
    };
  } catch {
    return {
      exists: false,
      valid: false,
      hashMatches: false,
      status: 'BLOCKCHAIN_UNAVAILABLE',
    };
  }
}

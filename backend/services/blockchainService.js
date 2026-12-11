const { getContractInstance, getContractMetadata, getProvider } = require("../config/network");
const { ethers } = require("ethers");

const AMOY_CHAIN_ID = 80002n;
const BYTES32_PATTERN = /^0x[a-f0-9]{64}$/i;
const TX_HASH_PATTERN = /^0x[a-f0-9]{64}$/i;

function getPrivateKey() {
  const key = process.env.BLOCKCHAIN_PRIVATE_KEY;
  if (typeof key !== "string" || !/^0x[a-f0-9]{64}$/i.test(key)) {
    throw new Error("A valid BLOCKCHAIN_PRIVATE_KEY is required for blockchain transactions.");
  }
  return key;
}

function requireBytes32(value, label) {
  if (typeof value !== "string" || !BYTES32_PATTERN.test(value)) {
    throw new Error(`${label} must be a 32-byte 0x-prefixed hexadecimal value.`);
  }
  return value.toLowerCase();
}

async function assertPolygonAmoy(provider) {
  const network = await provider.getNetwork();
  if (BigInt(network.chainId) !== AMOY_CHAIN_ID) {
    throw new Error("Configured blockchain RPC is not Polygon Amoy (chain ID 80002).");
  }
  return network;
}

async function assertContractBytecode(provider, address, contractType = "configured") {
  if (!ethers.isAddress(address)) {
    throw new Error(`The configured ${contractType} contract address is invalid.`);
  }
  if (!provider || typeof provider.getCode !== "function") {
    throw new Error(`The configured ${contractType} contract bytecode could not be checked.`);
  }

  const bytecode = await provider.getCode(ethers.getAddress(address));
  if (typeof bytecode !== "string" || !/^0x(?:[a-f0-9]{2})+$/i.test(bytecode) || /^0x(?:00)+$/i.test(bytecode)) {
    throw new Error(`No deployed ${contractType} contract bytecode exists at the configured address.`);
  }
  return true;
}

async function getExpectedAddress(contract, contractType) {
  const metadata = getContractMetadata(contractType);
  if (!metadata.address || !ethers.isAddress(metadata.address)) {
    throw new Error(`The ${contractType} contract address is not configured.`);
  }
  if (metadata.chainId !== null && metadata.chainId !== undefined && Number(metadata.chainId) !== Number(AMOY_CHAIN_ID)) {
    throw new Error(`The configured ${contractType} contract deployment is not on Polygon Amoy.`);
  }
  const expectedAddress = ethers.getAddress(metadata.address);
  const instanceAddress = ethers.getAddress(await contract.getAddress());
  if (instanceAddress !== expectedAddress) {
    throw new Error(`The connected ${contractType} contract does not match its configured address.`);
  }
  const runner = contract.runner;
  const provider = runner?.provider || (typeof runner?.getCode === "function" ? runner : null);
  await assertContractBytecode(provider, expectedAddress, contractType);
  return expectedAddress;
}

function assertSuccessfulReceipt(receipt, contractAddress, expectedTxHash) {
  const receiptHash = receipt?.hash || receipt?.transactionHash;
  if (!receipt || Number(receipt.status) !== 1 ||
      !Number.isSafeInteger(Number(receipt.blockNumber)) || Number(receipt.blockNumber) <= 0 ||
      !TX_HASH_PATTERN.test(String(receiptHash || "")) ||
      String(receipt.to || "").toLowerCase() !== contractAddress.toLowerCase() ||
      (expectedTxHash && String(receiptHash).toLowerCase() !== expectedTxHash.toLowerCase())) {
    throw new Error("The blockchain transaction receipt is missing, failed, or targets an unexpected contract.");
  }
  return { transactionHash: receiptHash, blockNumber: Number(receipt.blockNumber) };
}

function findReceiptEvent(receipt, contract, contractAddress, eventName, predicate) {
  for (const log of receipt.logs || []) {
    if (String(log.address || "").toLowerCase() !== contractAddress.toLowerCase()) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === eventName && predicate(parsed.args)) return parsed.args;
    } catch {
      // Logs from other contracts or events are ignored.
    }
  }
  throw new Error(`The confirmed transaction did not emit the expected ${eventName} event.`);
}

function eventStringArgMatches(args, name, expected) {
  if (typeof expected !== "string") return false;
  const actual = args?.[name] ?? args?.[0];
  if (typeof actual === "string") return actual === expected;
  if (typeof actual?.hash === "string") {
    const expectedTopic = ethers.keccak256(ethers.toUtf8Bytes(expected));
    return actual.hash.toLowerCase() === expectedTopic.toLowerCase();
  }
  return false;
}

function asBoolean(value) {
  return value === true || value === 1 || value === 1n;
}

async function assertAuthorizedIssuer(contract, walletAddress) {
  if (typeof contract?.owner !== "function" || typeof contract?.authorizedIssuers !== "function") {
    throw new Error("The configured contract does not expose issuer authorization state.");
  }
  const [owner, isAuthorized] = await Promise.all([
    contract.owner(),
    contract.authorizedIssuers(walletAddress),
  ]);
  if (String(owner).toLowerCase() !== String(walletAddress).toLowerCase() && !asBoolean(isAuthorized)) {
    const error = new Error("The configured Amoy issuer wallet is not authorized by the contract.");
    error.code = "BLOCKCHAIN_ISSUER_UNAUTHORIZED";
    throw error;
  }
}

async function findExistingBatchTransaction(provider, contract, batchId, merkleRoot) {
  if (!contract.filters?.BatchRootAnchored || typeof contract.queryFilter !== "function") return null;
  const events = await contract.queryFilter(
    contract.filters.BatchRootAnchored(batchId, merkleRoot),
    0,
    "latest"
  );
  const match = events.find((event) =>
    eventStringArgMatches(event.args, "batchId", batchId) &&
    String(event.args?.merkleRoot ?? event.args?.[1]).toLowerCase() === merkleRoot
  );
  if (!match?.transactionHash) return null;
  return provider.getTransactionReceipt(match.transactionHash);
}

async function verifyBatchAnchorOnChain(batchId, merkleRootHex, totalCount, version, transactionHash) {
  const merkleRoot = requireBytes32(merkleRootHex, "Merkle root");
  if (typeof transactionHash !== "string" || !TX_HASH_PATTERN.test(transactionHash)) {
    throw new Error("A confirmed batch transaction hash is required.");
  }
  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const contract = getContractInstance(provider, "batch");
  if (!contract || typeof contract.getBatchAnchor !== "function") {
    throw new Error("The configured batch contract is unavailable.");
  }
  const contractAddress = await getExpectedAddress(contract, "batch");
  const receipt = await provider.getTransactionReceipt(transactionHash);
  if (!receipt) return { success: false, pending: true, transactionHash };
  const confirmed = assertSuccessfulReceipt(receipt, contractAddress, transactionHash);
  findReceiptEvent(receipt, contract, contractAddress, "BatchRootAnchored", (args) =>
    eventStringArgMatches(args, "batchId", batchId) &&
    String(args.merkleRoot).toLowerCase() === merkleRoot &&
    Number(args.studentCount) === totalCount &&
    Number(args.version) === version
  );
  const anchor = await contract.getBatchAnchor(batchId, version);
  if (!asBoolean(anchor.isAnchored ?? anchor[5]) ||
      String(anchor.merkleRoot ?? anchor[0]).toLowerCase() !== merkleRoot ||
      Number(anchor.studentCount ?? anchor[1]) !== totalCount ||
      Number(anchor.versionNumber ?? anchor[2]) !== version) {
    throw new Error("The batch contract state does not match the saved anchor transaction.");
  }
  return {
    success: true,
    ...confirmed,
    contractAddress,
    chainId: Number(AMOY_CHAIN_ID),
    merkleRoot,
    batchId,
    version,
  };
}

/** Anchor a deterministic Merkle root on the configured Polygon Amoy contract. */
async function anchorBatchOnChain(batchId, merkleRootHex, totalCount = 1, version = 1) {
  if (typeof batchId !== "string" || !batchId.trim() || batchId.length > 128) {
    throw new Error("A valid batch identifier is required.");
  }
  const formattedRoot = requireBytes32(merkleRootHex, "Merkle root");
  if (!Number.isSafeInteger(totalCount) || totalCount < 1 ||
      !Number.isSafeInteger(version) || version < 1) {
    throw new Error("Batch count and version must be positive safe integers.");
  }

  const privateKey = getPrivateKey();
  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const wallet = new ethers.Wallet(privateKey, provider);
  const contract = getContractInstance(wallet, "batch");
  if (!contract || typeof contract.anchorBatchRoot !== "function") {
    throw new Error("The configured batch contract does not support versioned root anchoring.");
  }
  await assertAuthorizedIssuer(contract, wallet.address);
  const contractAddress = await getExpectedAddress(contract, "batch");

  try {
    const existingAnchor = await contract.getBatchAnchor(batchId.trim(), version);
    if (asBoolean(existingAnchor.isAnchored ?? existingAnchor[5])) {
      if (String(existingAnchor.merkleRoot ?? existingAnchor[0]).toLowerCase() !== formattedRoot ||
          Number(existingAnchor.studentCount ?? existingAnchor[1]) !== totalCount ||
          Number(existingAnchor.versionNumber ?? existingAnchor[2]) !== version) {
        throw new Error("This batch version is already anchored with different data and requires manual reconciliation.");
      }
      const priorReceipt = await findExistingBatchTransaction(provider, contract, batchId.trim(), formattedRoot);
      if (!priorReceipt) throw new Error("The existing batch anchor could not be linked to a confirmed event.");
      const priorResult = await verifyBatchAnchorOnChain(
        batchId.trim(), formattedRoot, totalCount, version,
        priorReceipt.hash || priorReceipt.transactionHash
      );
      if (!priorResult.success) throw new Error("Existing batch anchor transaction is not yet confirmed.");
      return { ...priorResult, alreadyAnchored: true };
    }
  } catch (error) {
    if (error?.code !== "CALL_EXCEPTION") throw error;
  }

  const tx = await contract.anchorBatchRoot(batchId.trim(), formattedRoot, totalCount, version);
  let receipt;
  try {
    receipt = await tx.wait(1);
  } catch (error) {
    error.transactionHash = tx.hash;
    error.code = "BLOCKCHAIN_CONFIRMATION_PENDING";
    throw error;
  }
  let confirmed;
  try {
    confirmed = assertSuccessfulReceipt(receipt, contractAddress, tx.hash);
    findReceiptEvent(receipt, contract, contractAddress, "BatchRootAnchored", (args) =>
      eventStringArgMatches(args, "batchId", batchId.trim()) &&
      String(args.merkleRoot).toLowerCase() === formattedRoot &&
      Number(args.studentCount) === totalCount &&
      Number(args.version) === version
    );
    const anchor = await contract.getBatchAnchor(batchId.trim(), version);
    if (!asBoolean(anchor.isAnchored ?? anchor[5]) ||
        String(anchor.merkleRoot ?? anchor[0]).toLowerCase() !== formattedRoot ||
        Number(anchor.studentCount ?? anchor[1]) !== totalCount ||
        Number(anchor.versionNumber ?? anchor[2]) !== version) {
      throw new Error("The batch contract state does not match the confirmed anchor transaction.");
    }
  } catch (error) {
    error.transactionHash = tx.hash;
    if (Number(receipt?.status) === 0) error.code = "BLOCKCHAIN_TRANSACTION_REVERTED";
    throw error;
  }

  const gasUsed = receipt.gasUsed == null ? null : String(receipt.gasUsed);
  const gasPrice = receipt.gasPrice ?? receipt.effectiveGasPrice ?? null;
  const costPol = gasUsed !== null && gasPrice !== null
    ? ethers.formatEther(BigInt(gasUsed) * BigInt(gasPrice))
    : null;
  return {
    success: true,
    ...confirmed,
    issuerAddress: wallet.address,
    contractAddress,
    chainId: Number(AMOY_CHAIN_ID),
    merkleRoot: formattedRoot,
    batchId: batchId.trim(),
    version,
    gasUsed,
    costPol,
  };
}

async function findExistingIssueTransaction(provider, contract, contractAddress, certificateId, certificateHash) {
  if (!contract.filters?.CertificateIssued || typeof contract.queryFilter !== "function") return null;
  const events = await contract.queryFilter(
    contract.filters.CertificateIssued(certificateId, certificateHash),
    0,
    "latest"
  );
  const match = events.find((event) =>
    eventStringArgMatches(event.args, "certificateId", certificateId) &&
    String(event.args?.certificateHash ?? event.args?.[1]).toLowerCase() === certificateHash
  );
  if (!match?.transactionHash) return null;
  const receipt = await provider.getTransactionReceipt(match.transactionHash);
  if (!receipt) return null;
  return receipt;
}

async function findExistingSupersessionTransaction(provider, contract, certificateId, replacementCertificateId) {
  if (!contract.filters?.CertificateSuperseded || typeof contract.queryFilter !== "function") return null;
  const events = await contract.queryFilter(
    contract.filters.CertificateSuperseded(certificateId, replacementCertificateId),
    0,
    "latest"
  );
  const match = events.find((event) =>
    eventStringArgMatches(event.args, "certificateId", certificateId) &&
    eventStringArgMatches(event.args, "replacementCertificateId", replacementCertificateId)
  );
  if (!match?.transactionHash) return null;
  return provider.getTransactionReceipt(match.transactionHash);
}

/** Confirm a receipt, event, and live contract view for a certificate transaction. */
async function verifyCertificateOnChain(certificateId, certificateHashHex, transactionHash) {
  if (typeof certificateId !== "string" || !certificateId.trim() || certificateId.length > 128) {
    throw new Error("A valid certificate identifier is required.");
  }
  const certificateHash = requireBytes32(certificateHashHex, "Certificate hash");
  if (typeof transactionHash !== "string" || !TX_HASH_PATTERN.test(transactionHash)) {
    throw new Error("A confirmed transaction hash is required.");
  }

  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const contract = getContractInstance(provider, "credential");
  if (!contract || typeof contract.verifyCertificate !== "function") {
    throw new Error("The configured credential verification contract is unavailable.");
  }
  const contractAddress = await getExpectedAddress(contract, "credential");
  const receipt = await provider.getTransactionReceipt(transactionHash);
  if (!receipt) {
    const error = new Error("The certificate transaction has no confirmed receipt yet.");
    error.code = "BLOCKCHAIN_CONFIRMATION_PENDING";
    error.transactionHash = transactionHash;
    throw error;
  }
  if (Number(receipt.status) === 0) {
    const error = new Error("The certificate transaction reverted on-chain.");
    error.code = "BLOCKCHAIN_TRANSACTION_REVERTED";
    error.transactionHash = transactionHash;
    throw error;
  }
  const confirmed = assertSuccessfulReceipt(receipt, contractAddress, transactionHash);
  const issuedEvent = findReceiptEvent(receipt, contract, contractAddress, "CertificateIssued", (args) =>
    eventStringArgMatches(args, "certificateId", certificateId.trim()) &&
    String(args.certificateHash ?? args[1]).toLowerCase() === certificateHash
  );

  const exists = await contract.certificateExists(certificateId.trim());
  if (!asBoolean(exists)) throw new Error("The certificate does not exist in the configured contract.");
  const onChain = await contract.verifyCertificate(certificateId.trim(), certificateHash);
  const isValid = asBoolean(onChain.isValid ?? onChain[0]);
  const isHashMatching = asBoolean(onChain.isHashMatching ?? onChain[1]);
  const onChainIssuer = onChain.issuer ?? onChain[2] ?? issuedEvent.issuer ?? issuedEvent[2];
  const supersededByCertificateId = typeof contract.getSupersededBy === "function"
    ? String(await contract.getSupersededBy(certificateId.trim()) || "")
    : "";
  if (isHashMatching !== true) {
    throw new Error("The on-chain certificate hash does not match the issued record.");
  }

  return {
    success: true,
    isValid,
    isHashMatching,
    isSuperseded: Boolean(supersededByCertificateId),
    supersededByCertificateId,
    isRevoked: !isValid && !supersededByCertificateId,
    transactionHash: confirmed.transactionHash,
    blockNumber: confirmed.blockNumber,
    issuerAddress: onChainIssuer || "",
    contractAddress,
    chainId: Number(AMOY_CHAIN_ID),
  };
}

/** Issue a certificate once, then require receipt, event, and on-chain view agreement. */
async function issueCertificateOnChain(certificateId, certificateHashHex) {
  if (typeof certificateId !== "string" || !certificateId.trim() || certificateId.length > 128) {
    throw new Error("A valid certificate identifier is required.");
  }
  const certificateHash = requireBytes32(certificateHashHex, "Certificate hash");
  const privateKey = getPrivateKey();
  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const wallet = new ethers.Wallet(privateKey, provider);
  const contract = getContractInstance(wallet, "credential");
  if (!contract || typeof contract.issueCertificate !== "function") {
    throw new Error("The configured credential contract cannot issue certificates.");
  }
  await assertAuthorizedIssuer(contract, wallet.address);
  const contractAddress = await getExpectedAddress(contract, "credential");

  if (asBoolean(await contract.certificateExists(certificateId.trim()))) {
    const onChain = await contract.verifyCertificate(certificateId.trim(), certificateHash);
    if (!asBoolean(onChain.isValid ?? onChain[0]) || !asBoolean(onChain.isHashMatching ?? onChain[1])) {
      throw new Error("Certificate ID already exists on-chain with different or revoked data; manual reconciliation is required.");
    }
    const priorReceipt = await findExistingIssueTransaction(
      provider, contract, contractAddress, certificateId.trim(), certificateHash
    );
    if (!priorReceipt) throw new Error("Certificate already exists on-chain; issuance transaction could not be reconciled safely.");
    const existing = await verifyCertificateOnChain(certificateId.trim(), certificateHash, priorReceipt.hash || priorReceipt.transactionHash);
    return { ...existing, success: true, alreadyIssued: true };
  }

  const tx = await contract.issueCertificate(certificateId.trim(), certificateHash);
  let receipt;
  try {
    receipt = await tx.wait(1);
  } catch (error) {
    error.transactionHash = tx.hash;
    error.code = "BLOCKCHAIN_CONFIRMATION_PENDING";
    throw error;
  }
  let confirmed;
  try {
    confirmed = assertSuccessfulReceipt(receipt, contractAddress, tx.hash);
    findReceiptEvent(receipt, contract, contractAddress, "CertificateIssued", (args) =>
      eventStringArgMatches(args, "certificateId", certificateId.trim()) &&
      String(args.certificateHash ?? args[1]).toLowerCase() === certificateHash
    );
  } catch (error) {
    error.transactionHash = tx.hash;
    if (Number(receipt?.status) === 0) error.code = "BLOCKCHAIN_TRANSACTION_REVERTED";
    throw error;
  }
  let verified;
  try {
    verified = await verifyCertificateOnChain(certificateId.trim(), certificateHash, confirmed.transactionHash);
  } catch (error) {
    error.transactionHash = confirmed.transactionHash;
    throw error;
  }
  if (!verified.isValid || !verified.isHashMatching) {
    throw new Error("On-chain certificate state does not confirm issuance.");
  }
  return { ...verified, success: true, alreadyIssued: false };
}

async function verifySupersessionOnChain(certificateId, replacementCertificateId, transactionHash) {
  const originalId = typeof certificateId === "string" ? certificateId.trim() : "";
  const replacementId = typeof replacementCertificateId === "string" ? replacementCertificateId.trim() : "";
  if (!originalId || originalId.length > 128 || !replacementId || replacementId.length > 128 || originalId === replacementId ||
      typeof transactionHash !== "string" || !TX_HASH_PATTERN.test(transactionHash)) {
    throw new Error("Valid certificate IDs and a supersession transaction hash are required.");
  }

  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const contract = getContractInstance(provider, "credential");
  if (!contract || typeof contract.getSupersededBy !== "function" || typeof contract.getCertificate !== "function") {
    throw new Error("The configured credential contract does not support supersession verification.");
  }
  const contractAddress = await getExpectedAddress(contract, "credential");
  const receipt = await provider.getTransactionReceipt(transactionHash);
  if (!receipt) return { success: false, pending: true, transactionHash };
  if (Number(receipt.status) === 0) {
    const error = new Error("The supersession transaction reverted on-chain.");
    error.code = "BLOCKCHAIN_TRANSACTION_REVERTED";
    error.transactionHash = transactionHash;
    throw error;
  }
  const confirmed = assertSuccessfulReceipt(receipt, contractAddress, transactionHash);
  findReceiptEvent(receipt, contract, contractAddress, "CertificateSuperseded", (args) =>
    eventStringArgMatches(args, "certificateId", originalId) &&
    eventStringArgMatches(args, "replacementCertificateId", replacementId)
  );

  const [onChainReplacement, original, replacement] = await Promise.all([
    contract.getSupersededBy(originalId),
    contract.getCertificate(originalId),
    contract.getCertificate(replacementId),
  ]);
  if (String(onChainReplacement) !== replacementId ||
      asBoolean(original.valid ?? original[4]) ||
      !asBoolean(replacement.valid ?? replacement[4])) {
    throw new Error("The on-chain supersession record does not match the confirmed transaction.");
  }
  return {
    success: true,
    ...confirmed,
    certificateId: originalId,
    replacementCertificateId: replacementId,
    contractAddress,
    chainId: Number(AMOY_CHAIN_ID),
  };
}

/** Supersede an active credential only after its replacement and event are confirmed. */
async function supersedeCertificateOnChain(certificateId, replacementCertificateId) {
  const originalId = typeof certificateId === "string" ? certificateId.trim() : "";
  const replacementId = typeof replacementCertificateId === "string" ? replacementCertificateId.trim() : "";
  if (!originalId || originalId.length > 128 || !replacementId || replacementId.length > 128 || originalId === replacementId) {
    throw new Error("Valid distinct certificate identifiers are required.");
  }

  const privateKey = getPrivateKey();
  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const wallet = new ethers.Wallet(privateKey, provider);
  const contract = getContractInstance(wallet, "credential");
  if (!contract || typeof contract.supersedeCertificate !== "function" || typeof contract.getSupersededBy !== "function") {
    throw new Error("The configured credential contract does not support supersession.");
  }
  await assertAuthorizedIssuer(contract, wallet.address);
  const contractAddress = await getExpectedAddress(contract, "credential");

  const existingReplacement = String(await contract.getSupersededBy(originalId) || "");
  if (existingReplacement) {
    if (existingReplacement !== replacementId) {
      throw new Error("The certificate is already superseded by a different on-chain record; manual reconciliation is required.");
    }
    const priorReceipt = await findExistingSupersessionTransaction(provider, contract, originalId, replacementId);
    if (!priorReceipt) {
      throw new Error("The on-chain supersession exists but no confirmed matching event could be reconciled.");
    }
    const priorResult = await verifySupersessionOnChain(
      originalId,
      replacementId,
      priorReceipt.hash || priorReceipt.transactionHash
    );
    if (!priorResult.success) throw new Error("The existing supersession transaction is not confirmed.");
    return { ...priorResult, alreadySuperseded: true };
  }

  const [original, replacement] = await Promise.all([
    contract.getCertificate(originalId),
    contract.getCertificate(replacementId),
  ]);
  if (!asBoolean(original.valid ?? original[4]) || !asBoolean(replacement.valid ?? replacement[4])) {
    throw new Error("Both the original and replacement certificates must be active on-chain.");
  }

  const tx = await contract.supersedeCertificate(originalId, replacementId);
  let receipt;
  try {
    receipt = await tx.wait(1);
  } catch (error) {
    error.transactionHash = tx.hash;
    error.code = "BLOCKCHAIN_CONFIRMATION_PENDING";
    throw error;
  }

  let confirmed;
  try {
    confirmed = assertSuccessfulReceipt(receipt, contractAddress, tx.hash);
    findReceiptEvent(receipt, contract, contractAddress, "CertificateSuperseded", (args) =>
      eventStringArgMatches(args, "certificateId", originalId) &&
      eventStringArgMatches(args, "replacementCertificateId", replacementId)
    );
  } catch (error) {
    error.transactionHash = tx.hash;
    if (Number(receipt?.status) === 0) error.code = "BLOCKCHAIN_TRANSACTION_REVERTED";
    throw error;
  }

  const verified = await verifySupersessionOnChain(originalId, replacementId, confirmed.transactionHash);
  return { ...verified, success: true, alreadySuperseded: false };
}

async function verifyRevocationOnChain(certificateId, transactionHash) {
  if (typeof certificateId !== "string" || !certificateId.trim() || certificateId.length > 128 ||
      typeof transactionHash !== "string" || !TX_HASH_PATTERN.test(transactionHash)) {
    throw new Error("A valid certificate ID and revocation transaction hash are required.");
  }
  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const contract = getContractInstance(provider, "credential");
  if (!contract || typeof contract.getCertificate !== "function") {
    throw new Error("The configured credential contract is unavailable.");
  }
  const contractAddress = await getExpectedAddress(contract, "credential");
  const receipt = await provider.getTransactionReceipt(transactionHash);
  if (!receipt) return { success: false, pending: true, transactionHash };
  if (Number(receipt.status) === 0) {
    const error = new Error("The revocation transaction reverted on-chain.");
    error.code = "BLOCKCHAIN_TRANSACTION_REVERTED";
    error.transactionHash = transactionHash;
    throw error;
  }
  const confirmed = assertSuccessfulReceipt(receipt, contractAddress, transactionHash);
  findReceiptEvent(receipt, contract, contractAddress, "CertificateRevoked", (args) =>
    eventStringArgMatches(args, "certificateId", certificateId.trim())
  );
  const onChainCertificate = await contract.getCertificate(certificateId.trim());
  if (asBoolean(onChainCertificate.valid ?? onChainCertificate[4])) {
    throw new Error("The certificate contract still reports the record as valid after revocation.");
  }
  return { success: true, ...confirmed, contractAddress, chainId: Number(AMOY_CHAIN_ID) };
}

/** Revoke only after the contract event and resulting invalid state are confirmed. */
async function revokeCertificateOnChain(certificateId) {
  if (typeof certificateId !== "string" || !certificateId.trim() || certificateId.length > 128) {
    throw new Error("A valid certificate identifier is required.");
  }
  const privateKey = getPrivateKey();
  const provider = getProvider();
  await assertPolygonAmoy(provider);
  const wallet = new ethers.Wallet(privateKey, provider);
  const contract = getContractInstance(wallet, "credential");
  if (!contract || typeof contract.revokeCertificate !== "function") {
    throw new Error("The configured credential contract cannot revoke certificates.");
  }
  await assertAuthorizedIssuer(contract, wallet.address);
  const contractAddress = await getExpectedAddress(contract, "credential");
  if (!asBoolean(await contract.certificateExists(certificateId.trim()))) {
    throw new Error("Certificate does not exist on the configured contract.");
  }
  const before = await contract.getCertificate(certificateId.trim());
  if (!asBoolean(before.valid ?? before[4])) {
    const events = typeof contract.queryFilter === "function" && contract.filters?.CertificateRevoked
      ? await contract.queryFilter(contract.filters.CertificateRevoked(certificateId.trim()), 0, "latest")
      : [];
    const prior = events.find((event) => eventStringArgMatches(event.args, "certificateId", certificateId.trim()));
    if (prior?.transactionHash) {
      const priorReceipt = await provider.getTransactionReceipt(prior.transactionHash);
      if (priorReceipt) {
        const result = await verifyRevocationOnChain(certificateId.trim(), prior.transactionHash);
        if (result.success) return { ...result, alreadyRevoked: true };
      }
    }
    throw new Error("Certificate is already revoked on-chain but no confirmed revocation event could be reconciled.");
  }

  const tx = await contract.revokeCertificate(certificateId.trim());
  let receipt;
  try {
    receipt = await tx.wait(1);
  } catch (error) {
    error.transactionHash = tx.hash;
    error.code = "BLOCKCHAIN_CONFIRMATION_PENDING";
    throw error;
  }
  let confirmed;
  try {
    confirmed = assertSuccessfulReceipt(receipt, contractAddress, tx.hash);
    findReceiptEvent(receipt, contract, contractAddress, "CertificateRevoked", (args) =>
      eventStringArgMatches(args, "certificateId", certificateId.trim())
    );
  } catch (error) {
    error.transactionHash = tx.hash;
    if (Number(receipt?.status) === 0) error.code = "BLOCKCHAIN_TRANSACTION_REVERTED";
    throw error;
  }
  try {
    const after = await contract.getCertificate(certificateId.trim());
    if (asBoolean(after.valid ?? after[4])) {
      throw new Error("The certificate contract still reports the record as valid after revocation.");
    }
  } catch (error) {
    error.transactionHash = tx.hash;
    throw error;
  }
  return { success: true, ...confirmed, contractAddress, chainId: Number(AMOY_CHAIN_ID) };
}

async function getOnChainStats() {
  try {
    const metadata = getContractMetadata("batch");
    if (!metadata.address || !metadata.abi?.length) {
      return { available: false, status: "CONTRACT_UNCONFIGURED", networkName: null, chainId: null, blockNumber: null, contractAddress: null, contractOwner: null, totalOnChainBatches: null };
    }
    const provider = getProvider();
    const contract = getContractInstance(provider, "batch");
    const network = await assertPolygonAmoy(provider);
    const blockNumber = await provider.getBlockNumber();
    const contractAddress = await getExpectedAddress(contract, "batch");
    const contractOwner = typeof contract.owner === "function" ? await contract.owner() : null;
    const totalOnChainBatches = typeof contract.totalAnchoredBatches === "function"
      ? Number(await contract.totalAnchoredBatches())
      : null;
    return {
      available: true,
      status: "AVAILABLE",
      networkName: network.name === "unknown" ? "Polygon Amoy Testnet" : network.name,
      chainId: Number(network.chainId),
      blockNumber,
      contractAddress,
      contractOwner,
      totalOnChainBatches,
    };
  } catch {
    return { available: false, status: "BLOCKCHAIN_UNAVAILABLE", networkName: null, chainId: null, blockNumber: null, contractAddress: null, contractOwner: null, totalOnChainBatches: null };
  }
}

module.exports = {
  anchorBatchOnChain,
  assertAuthorizedIssuer,
  assertContractBytecode,
  assertSuccessfulReceipt,
  findReceiptEvent,
  eventStringArgMatches,
  getOnChainStats,
  issueCertificateOnChain,
  requireBytes32,
  revokeCertificateOnChain,
  supersedeCertificateOnChain,
  verifyBatchAnchorOnChain,
  verifyCertificateOnChain,
  verifyRevocationOnChain,
  verifySupersessionOnChain,
};

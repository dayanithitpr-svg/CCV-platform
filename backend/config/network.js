const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

function getContractMetadata(contractType = "batch") {
  const addressPath = path.join(__dirname, "contractAddress.json");
  const batchAbiPath = path.join(__dirname, "BatchCertificateRegistryAbi.json");
  const credAbiPath = path.join(__dirname, "CredentialVerificationAbi.json");

  const addressVariable = contractType === "credential"
    ? "CREDENTIAL_CONTRACT_ADDRESS"
    : "CONTRACT_ADDRESS";
  const environmentAddress = typeof process.env[addressVariable] === "string"
    ? process.env[addressVariable].trim()
    : "";
  let address = environmentAddress || null;
  let deploymentNetwork = null;
  let deploymentChainId = null;
  let deploymentData = null;
  if (fs.existsSync(addressPath)) {
    try {
      deploymentData = JSON.parse(fs.readFileSync(addressPath, "utf8"));
      deploymentNetwork = typeof deploymentData.network === "string" ? deploymentData.network : null;
      deploymentChainId = deploymentData.chainId === undefined ? null : Number(deploymentData.chainId);
    } catch {
      throw new Error("contractAddress.json is invalid.");
    }
  }
  if (environmentAddress) {
    const configuredChainId = String(process.env.CHAIN_ID || "").trim();
    deploymentChainId = configuredChainId ? Number(configuredChainId) : null;
    deploymentNetwork = deploymentChainId === 80002 ? "polygon-amoy" : null;
  } else if (deploymentData) {
    if (contractType === "credential" && deploymentData.credentialVerificationAddress) {
      address = deploymentData.credentialVerificationAddress;
    } else if (contractType === "batch" && deploymentData.batchRegistryAddress) {
      address = deploymentData.batchRegistryAddress;
    } else if (contractType === "batch" && deploymentData.address) {
      address = deploymentData.address;
    }
  }

  if (contractType === "credential" && address) {
    const configuredBatchAddress = typeof process.env.CONTRACT_ADDRESS === "string"
      ? process.env.CONTRACT_ADDRESS.trim()
      : "";
    const batchAddress = configuredBatchAddress || deploymentData?.batchRegistryAddress || deploymentData?.address || "";
    if (ethers.isAddress(batchAddress) && ethers.getAddress(address) === ethers.getAddress(batchAddress)) {
      throw new Error("CredentialVerification address must be distinct from the batch registry address.");
    }
  }

  if (!address) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(`${addressVariable} is required for blockchain access.`);
    }
    return { address: null, abi: [], network: deploymentNetwork, chainId: deploymentChainId };
  }
  if (!ethers.isAddress(address)) {
    throw new Error(`Configured ${contractType} contract address is invalid.`);
  }

  const abiPath = contractType === "credential" ? credAbiPath : batchAbiPath;
  let abi = null;
  if (fs.existsSync(abiPath)) {
    try {
      abi = JSON.parse(fs.readFileSync(abiPath, "utf8"));
    } catch (e) {
      console.warn(`Could not parse ${path.basename(abiPath)}.`);
    }
  }

  if (!Array.isArray(abi) || abi.length === 0) {
    throw new Error(`Configured ${contractType} contract ABI is missing or invalid.`);
  }

  return {
    address: ethers.getAddress(address),
    abi,
    network: deploymentNetwork,
    chainId: deploymentChainId,
  };
}

function getProvider() {
  const configuredChainId = String(process.env.CHAIN_ID || "").trim();
  if (configuredChainId !== "80002") {
    throw new Error("CHAIN_ID must be explicitly configured as 80002 for Polygon Amoy.");
  }
  const rpcUrl = typeof process.env.POLYGON_RPC_URL === "string" ? process.env.POLYGON_RPC_URL.trim() : "";
  if (!rpcUrl) throw new Error("POLYGON_RPC_URL is required for blockchain access.");

  let parsedUrl;
  try {
    parsedUrl = new URL(rpcUrl);
  } catch {
    throw new Error("POLYGON_RPC_URL must be a valid HTTP(S) URL.");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("POLYGON_RPC_URL must use HTTP or HTTPS.");
  }
  if (process.env.NODE_ENV === "production" && parsedUrl.protocol !== "https:") {
    throw new Error("POLYGON_RPC_URL must use HTTPS in production.");
  }

  const req = new ethers.FetchRequest(rpcUrl);
  req.timeout = 20000;
  return new ethers.JsonRpcProvider(req, { name: "polygon-amoy", chainId: 80002 });
}

function getContractInstance(signerOrProvider = null, contractType = "batch") {
  const { address, abi } = getContractMetadata(contractType);
  if (!address || !abi || abi.length === 0) {
    return null;
  }
  const providerOrSigner = signerOrProvider || getProvider();
  return new ethers.Contract(address, abi, providerOrSigner);
}

module.exports = {
  getContractMetadata,
  getProvider,
  getContractInstance,
};

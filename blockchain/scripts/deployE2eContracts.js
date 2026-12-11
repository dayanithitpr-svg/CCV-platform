import hre from "hardhat";

async function main() {
  const { ethers } = await hre.network.create();
  if (process.env.NODE_ENV !== "test" || process.env.BLOCKCERT_TEST_CHAIN_ID !== "80002") {
    throw new Error("This deployment helper is restricted to the isolated local E2E chain.");
  }

  const rpcUrl = new URL(process.env.POLYGON_RPC_URL || "");
  if (rpcUrl.protocol !== "http:" || rpcUrl.hostname !== "127.0.0.1") {
    throw new Error("The local E2E chain must use a loopback HTTP RPC endpoint.");
  }
  if (String((await ethers.provider.getNetwork()).chainId) !== "80002") {
    throw new Error("The local E2E chain must report chain ID 80002.");
  }

  const issuerKey = process.env.BLOCKCERT_TEST_ISSUER_PRIVATE_KEY;
  if (typeof issuerKey !== "string" || !/^0x[a-fA-F0-9]{64}$/.test(issuerKey)) {
    throw new Error("A generated local E2E issuer key is required.");
  }

  const [owner] = await ethers.getSigners();
  const issuer = new ethers.Wallet(issuerKey, ethers.provider);
  const batchFactory = await ethers.getContractFactory("BatchCertificateRegistry", owner);
  const batch = await batchFactory.deploy();
  await batch.waitForDeployment();
  const credentialFactory = await ethers.getContractFactory("CredentialVerification", owner);
  const credential = await credentialFactory.deploy();
  await credential.waitForDeployment();

  await (await batch.authorizeIssuer(issuer.address)).wait();
  await (await credential.authorizeIssuer(issuer.address)).wait();
  await (await owner.sendTransaction({ to: issuer.address, value: ethers.parseEther("10") })).wait();

  process.stdout.write(`BLOCKCERT_E2E_CONTRACTS=${JSON.stringify({
    batchAddress: await batch.getAddress(),
    credentialAddress: await credential.getAddress(),
  })}\n`);
}

main().catch(() => {
  process.stderr.write("Local E2E contract setup failed.\n");
  process.exitCode = 1;
});

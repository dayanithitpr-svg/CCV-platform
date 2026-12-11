import { expect } from "chai";
import hre from "hardhat";

describe("CredentialVerification Smart Contract", function () {
  let ethers;
  let contract;
  let owner;
  let issuer;
  let unauthorized;
  const certId = "BCERT-2026-000001";
  const certHashHex = "0xa1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2";
  const replacementCertId = "BCERT-2026-000002";
  const replacementCertHashHex = "0xb1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2";
  const batchId = "BATCH-2026-CSE-A";
  const merkleRootHex = "0x8f3c2a1b9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c2b";

  before(async function () {
    ({ ethers } = await hre.network.create());
  });

  beforeEach(async function () {
    [owner, issuer, unauthorized] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("CredentialVerification");
    contract = await Factory.deploy();
    await contract.waitForDeployment();
  });

  describe("Deployment & Authorization", function () {
    it("Should set the correct owner and authorize owner", async function () {
      expect(await contract.owner()).to.equal(owner.address);
      expect(await contract.authorizedIssuers(owner.address)).to.be.true;
    });

    it("Should allow owner to authorize and deauthorize issuers", async function () {
      await expect(contract.authorizeIssuer(issuer.address))
        .to.emit(contract, "IssuerAuthorized")
        .withArgs(issuer.address);

      expect(await contract.authorizedIssuers(issuer.address)).to.be.true;

      await expect(contract.deauthorizeIssuer(issuer.address))
        .to.emit(contract, "IssuerDeauthorized")
        .withArgs(issuer.address);

      expect(await contract.authorizedIssuers(issuer.address)).to.be.false;
    });
  });

  describe("Merkle Root Batch Anchoring", function () {
    it("Should anchor a Merkle Root batch successfully when called by authorized issuer", async function () {
      await expect(contract.registerBatch(batchId, merkleRootHex, 8000))
        .to.emit(contract, "BatchAnchored")
        .withArgs(batchId, merkleRootHex, owner.address, 8000, (val) => val > 0);

      expect(await contract.isBatchAnchored(batchId)).to.be.true;
      expect(await contract.getMerkleRoot(batchId)).to.equal(merkleRootHex);
      expect(await contract.totalBatches()).to.equal(1);
    });

    it("Should revert if unauthorized user attempts to anchor a batch", async function () {
      await expect(
        contract.connect(unauthorized).registerBatch(batchId, merkleRootHex, 8000)
      ).to.be.revertedWith("Caller is not authorized to issue or revoke credentials");
    });

    it("Should revert when anchoring duplicate batch ID", async function () {
      await contract.registerBatch(batchId, merkleRootHex, 8000);
      await expect(
        contract.registerBatch(batchId, merkleRootHex, 8000)
      ).to.be.revertedWith("Batch ID already anchored on-chain");
    });

    it("Should retrieve full batch struct", async function () {
      await contract.registerBatch(batchId, merkleRootHex, 8000);
      const res = await contract.getBatch(batchId);
      expect(res.batchId).to.equal(batchId);
      expect(res.merkleRoot).to.equal(merkleRootHex);
      expect(res.issuer).to.equal(owner.address);
      expect(res.totalCertificatesCount).to.equal(8000);
      expect(res.valid).to.be.true;
    });

    it("Should allow authorized issuer to revoke a batch", async function () {
      await contract.registerBatch(batchId, merkleRootHex, 8000);
      await expect(contract.revokeBatch(batchId))
        .to.emit(contract, "BatchRevoked")
        .withArgs(batchId, owner.address, (val) => val > 0);

      expect(await contract.isBatchAnchored(batchId)).to.be.false;
    });
  });

  describe("Individual Certificate Functions", function () {
    it("Should issue an individual certificate successfully", async function () {
      await expect(contract.issueCertificate(certId, certHashHex))
        .to.emit(contract, "CertificateIssued")
        .withArgs(certId, certHashHex, owner.address, (val) => val > 0);

      expect(await contract.certificateExists(certId)).to.be.true;
    });

    it("Should supersede an active certificate with another active on-chain certificate", async function () {
      await contract.issueCertificate(certId, certHashHex);
      await contract.issueCertificate(replacementCertId, replacementCertHashHex);

      await expect(contract.supersedeCertificate(certId, replacementCertId))
        .to.emit(contract, "CertificateSuperseded")
        .withArgs(certId, replacementCertId, owner.address, (value) => value > 0);

      expect(await contract.getSupersededBy(certId)).to.equal(replacementCertId);
      expect((await contract.getCertificate(certId)).valid).to.be.false;
      expect((await contract.getCertificate(replacementCertId)).valid).to.be.true;
    });

    it("Should reject unauthorized, self, missing, inactive, and duplicate supersession", async function () {
      await contract.issueCertificate(certId, certHashHex);
      await contract.issueCertificate(replacementCertId, replacementCertHashHex);

      await expect(contract.connect(unauthorized).supersedeCertificate(certId, replacementCertId))
        .to.be.revertedWith("Caller is not authorized to issue or revoke credentials");
      await expect(contract.supersedeCertificate(certId, certId))
        .to.be.revertedWith("Certificate cannot supersede itself");
      await expect(contract.supersedeCertificate(certId, "BCERT-MISSING"))
        .to.be.revertedWith("Replacement certificate does not exist");

      await contract.supersedeCertificate(certId, replacementCertId);
      await expect(contract.supersedeCertificate(certId, replacementCertId))
        .to.be.revertedWith("Certificate is not active");
    });
  });
});

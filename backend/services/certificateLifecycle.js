const TRANSITIONS = Object.freeze({
  DRAFT: new Set(["PENDING_APPROVAL"]),
  PENDING_APPROVAL: new Set(["APPROVED", "REJECTED"]),
  APPROVED: new Set(["PENDING_BLOCKCHAIN"]),
  PENDING_BLOCKCHAIN: new Set(["ISSUED", "FAILED", "REVOKED"]),
  FAILED: new Set(["PENDING_BLOCKCHAIN"]),
  ISSUED: new Set(["REVOKED", "SUPERSEDED"]),
  REJECTED: new Set(),
  REVOKED: new Set(),
  SUPERSEDED: new Set(),
});

function getLifecycleStatus(certificate) {
  if (TRANSITIONS[certificate?.lifecycleStatus]) return certificate.lifecycleStatus;
  if (certificate?.status === "VERIFIED") return "ISSUED";
  if (certificate?.status === "REVOKED") return "REVOKED";
  if (certificate?.status === "SUPERSEDED") return "SUPERSEDED";
  if (certificate?.status === "PENDING") return "PENDING_APPROVAL";
  return "DRAFT";
}

function setLifecycleStatus(certificate, nextStatus) {
  const currentStatus = getLifecycleStatus(certificate);
  if (!TRANSITIONS[currentStatus]?.has(nextStatus)) {
    const error = new Error(`Certificate cannot transition from ${currentStatus} to ${nextStatus}.`);
    error.code = "CERTIFICATE_TRANSITION_INVALID";
    error.statusCode = 409;
    throw error;
  }

  certificate.lifecycleStatus = nextStatus;
  if (nextStatus === "ISSUED") {
    certificate.status = "VERIFIED";
    certificate.verificationStatus = "VERIFIED";
  } else if (nextStatus === "REVOKED") {
    certificate.status = "REVOKED";
    certificate.verificationStatus = "REVOKED";
  } else if (nextStatus === "SUPERSEDED") {
    certificate.status = "SUPERSEDED";
    certificate.verificationStatus = "INVALID";
  } else if (nextStatus === "REJECTED" || nextStatus === "FAILED") {
    certificate.status = "PENDING";
    certificate.verificationStatus = nextStatus === "FAILED" ? "BLOCKCHAIN_UNAVAILABLE" : "INVALID";
  } else {
    certificate.status = "PENDING";
    certificate.verificationStatus = "PENDING";
  }

  return certificate;
}

module.exports = { TRANSITIONS, getLifecycleStatus, setLifecycleStatus };

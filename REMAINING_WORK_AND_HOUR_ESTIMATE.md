# BlockCert Remaining Work and Hour Estimate

**Assessment date:** 9 December 2026
**Repository:** `F:\daya\ccv new\CCV-platform`
**Production status:** **Not production ready**

This estimate follows the implementation completion source review and fresh local test/build run on 9 December 2026. It excludes work already completed in the repository before this pass, including requester self-review denial, digest-only new invitation tokens, atomic invitation consumption, fail-closed browser contract configuration, local regression tests, documentation corrections, and the local verification suites. No protected database, real email, Pinata service, Polygon network, or deployment was used.

## Completed local work

- Certificate requesters cannot approve or reject their own requests. The lifecycle update also excludes the requester atomically to close the race between lookup and decision.
- Newly created college-admin, department-user, and student invitations store a SHA-256 digest instead of the bearer token. Setup consumes the digest and activates the account in one conditional database update. Unexpired legacy raw invitations remain usable once, then are cleared.
- The unused browser contract helper no longer substitutes the batch registry or a Hardhat local address for CredentialVerification. It enforces a distinct credential address and Amoy chain ID, and blocks lifecycle writes so issuance and revocation continue through the authenticated backend API.
- Browser session hardening is implemented locally: 15-minute HttpOnly access cookies, opaque rotating refresh tokens stored as digests, CSRF and Origin checks, token-version invalidation, cross-tab refresh coordination, and a production CSP meta policy. The production host, HTTPS behavior, host-level CSP headers, and any separate-origin cookie policy still require staging verification.
- A same-origin NGINX sample is prepared. Production backend startup now requires an explicit trusted-proxy hop count so rate-limit client IP handling cannot silently assume an unsafe proxy topology.
- Current follow-up verification: backend security 126/126, isolated MongoDB integration 8/8, Solidity compile and Hardhat 3 contract tests 16/16, frontend unit 15/15, mocked Playwright 30/30 on both default and two-worker reruns, and isolated live E2E 9/9 all passed. Frontend lint/build, dependency trees in all four scopes, and `git diff --check` also passed. Current audits are 0 vulnerabilities in root/backend/frontend and 5 moderate blockchain toolchain findings (0 high/critical). The four backend critical dependency findings were resolved by tested Mongoose 9.13.3 and MongoMemoryServer 12.0.0 upgrades.
- Fresh backend, database, contract, frontend unit, mocked browser, isolated full-stack E2E, lint, build, compile, dependency-tree, and whitespace checks ran. Results are in [BLOCKCERT_COMPLETE_TECHNICAL_ASSESSMENT.md](BLOCKCERT_COMPLETE_TECHNICAL_ASSESSMENT.md), [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md), and [BLOCKCERT_COMPLETE_IMPLEMENTATION_REPORT.md](BLOCKCERT_COMPLETE_IMPLEMENTATION_REPORT.md).
- No files were staged or committed. The extensive pre-existing working-tree changes remain in place.

## Remaining engineering tasks

Hours below are engineering effort. Minimum assumes prompt access, no newly discovered defects, and small scope. Realistic includes routine integration and review. Maximum includes compatibility fixes and issues commonly uncovered during operational rehearsal. The maximum is not a hard cap if external systems or data behave unexpectedly.

| Priority | Remaining task | Required work and verification | Dependencies or external access | Min h | Realistic h | Max h |
|---|---|---|---|---:|---:|---:|
| 1, 4 | Verify session hardening and finish host-level XSS controls | The application now has HttpOnly/Secure production cookies, 15-minute access expiry, rotating digest-backed refresh tokens, CSRF and Origin checks, token-version invalidation, cross-tab refresh coordination, and a build-time CSP meta policy. Verify the chosen same-origin `/api` proxy in HTTPS staging, add response headers including `frame-ancestors`, test supported browsers, and run an authorized XSS/session review. For a separate API origin, verify `SameSite=None`, exact CORS, and browser cookie behavior. | HTTPS staging host, chosen topology, host configuration, supported-browser/security review. | 2 | 4 | 8 |
| 2 | Verify the Polygon Amoy contract pair | Obtain the approved CredentialVerification and batch-registry addresses and RPC; verify chain ID 80002, code, ABI, owner, issuer authorization, and read paths. Run writes only after separately authorized synthetic smoke approval. Do not reuse the batch address. | Authorized addresses/RPC and signer; test funds; separate approval for any transaction or deployment. | 4 | 8 | 16 |
| 3 | Verify Pinata upload/retrieval and key operations | Using an approved synthetic PDF, verify encrypted upload, CID, authenticated retrieval, decryption/hash integrity, provider cleanup, timeout behavior, key backup/rotation, and recovery. | Non-production Pinata credentials and explicit approval for the synthetic upload; key custody policy. | 4 | 8 | 16 |
| 6 | Verify SMTP delivery and recovery | Send approved OTP/invitation/reset messages to a test mailbox; confirm explicit sender verification, TLS, link consumption, failure handling, bounce/retry ownership, and redacted logs. | SMTP credentials, provider-verified sender, approved test recipient. | 2 | 4 | 8 |
| 7 | Provision and review a new production database | Create a new isolated production database and least-privilege identity; compare indexes to the DBA review; check uniqueness on a disposable copy; provision reviewed indexes and document rollback. | DBA and production-like environment. Must be distinct from `blockcert_db`; do not use this assessment workspace to provision it. | 4 | 8 | 16 |
| 7 | Enforce audit immutability with DB privileges | Give the application insert/read but no update/delete access to audit rows; verify collection/role permissions and test audit intent/outcome behavior under the deployed identity. | DBA role change and isolated deployment for privilege tests. | 2 | 4 | 8 |
| 8 | Generate SBOM and review remaining dependency advisories | Generate an SBOM; review the five moderate findings in the migrated Hardhat 3 dependency tree and schedule compatible upstream updates or document risk acceptance. Current audits report 0 vulnerabilities in root/backend/frontend and 5 moderate in blockchain (0 high/critical). Current `npm outdated` counts are 1/8/10/1 by scope; four updates fit their declared ranges. | npm registry access and dependency owner. | 1 | 2 | 4 |
| 9 | Build reproducible deployment and release automation | Add a clean-checkout build/release path, HTTPS host and exact CORS/API settings, reverse-proxy trust configuration, secret-manager wiring, staging health checks, rollback procedure, and release evidence. | Hosting/domain, CI account, secret manager, platform/network access, release owner. | 8 | 16 | 32 |
| 9 | Add operational monitoring and incident signals | Connect redacted centralized logs, metrics, alerts for API/readiness/auth/provider/chain failures, stuck issuance, and backup errors; write incident ownership and response steps. | Monitoring platform, alert routing, operational owners. | 4 | 8 | 16 |
| 9 | Rehearse backup and restore | Configure encrypted database/file recovery; restore into a new isolated target; verify indexes, application reads, local PDF recovery, and IPFS decryption-key availability; record achieved RPO/RTO. | DBA/operations, approved disposable restore target, retention/RPO/RTO decisions. | 4 | 8 | 16 |
| 1, 4, 9 | Independent security, load, and resilience review | Run an authorized non-destructive review of tenant isolation, rate limits/proxy behavior, file concurrency, XSS/session exposure, chain/RPC failure recovery, and service timeouts. Fix findings and rerun relevant suites. | Approved staging environment and security/load-test authorization. | 6 | 12 | 24 |
| 9 | Reproduce a reviewed release from a clean revision | Isolate the intended changes from the large pre-existing dirty tree, perform peer review, reproduce the dependency install/build/test set from a clean checkout, and prepare release notes. | Repository owner/reviewer. No staging or committing was performed here. | 4 | 8 | 16 |
| 10 | Apply remaining UI/UX blueprint changes if still desired | Reconcile the partially stale design blueprint with current React Router/Vite and department roles; implement only approved gaps, then run accessibility and responsive-browser checks. This is optional and not a production gate. | Product review of desired scope; no external provider access. | 4 | 8 | 16 |

**Total including optional UI work: 49 minimum / 98 realistic / 196 maximum engineering hours.**
**Core operational/security work excluding optional UI: 45 / 90 / 180 hours.**

### Hardhat 3 migration verification

The migration was completed locally on 9 December 2026 after a clean temporary probe passed. The blockchain scope now uses Hardhat 3.24.0, `@nomicfoundation/hardhat-toolbox-mocha-ethers` 4.0.0, explicit ESM plugin registration, and explicit network connections in tests and deploy helpers. The frontend live E2E runner resolves the public package CLI entry instead of Hardhat 2's internal CLI path. Compatibility was checked without reading the root `.env` or contacting Polygon.

1. Hardhat 3.24.0 compiled both Solidity 0.8.20 contracts with the existing optimizer settings; all 16 contract tests passed.
2. The migrated live runner passed all 9 isolated full-stack browser E2E tests using ephemeral contracts on a loopback chain reporting 80002 and a randomized in-memory database. This is not Polygon Amoy evidence.
3. The blockchain `npm audit` now reports 5 moderate findings and no high or critical findings; compatible `ws`, `zod`, and `minimatch` overrides address the high-severity paths found in the initial Hardhat 3 probe. An SBOM and review of the five remaining moderate advisories are still required.
4. The Hardhat config supports an isolated build path for tests. Live E2E artifacts are created under a unique ignored cache path and removed after the run. Solidity artifacts already present in the dirty workspace were preserved.

The official Hardhat 2 end-of-life policy and migration guide are retained as rationale and source material: [Hardhat 2 end-of-life policy](https://hardhat.org/docs/reference/hardhat-2-end-of-life), [official migration guide](https://hardhat.org/docs/migrate-from-hardhat2).

At 40 engineering hours per week, the current totals represent roughly 1.2 / 2.5 / 4.9 engineer-weeks before parallel scheduling and external waits.

## Separate wait and calendar estimates

| Time category | Minimum | Realistic | Maximum |
|---|---:|---:|---:|
| Engineering effort | 57 h | 114 h | 228 h |
| AI/tool response and local orchestration wait | 0.5 h | 2 h | 6 h |
| External approvals, credential issuance, DBA/hosting provisioning | 1 week | 4 weeks | 12+ weeks |
| Elapsed calendar time with parallelizable work | About 3 weeks | About 8 weeks | About 20+ weeks |

Calendar estimates assume responsive product, security, DBA, and provider owners. The external wait has no finite upper bound if an Amoy contract address, service credentials, hosting, or approval is unavailable. AI/tool waiting is separate from engineering labor and is only a planning allowance; it can vary with environment access and review cadence.

## Outstanding release blockers

1. **Polygon Amoy:** No verified CredentialVerification address or read-only Amoy evidence. Local Hardhat tests reporting chain ID 80002 do not verify Polygon.
2. **Blockchain dependency advisories:** Current `npm audit` reports five moderate findings and no high/critical findings in the Hardhat 3 scope. Root, backend, and frontend report 0; backend critical MongoDB driver findings were fixed and regression-tested. Review the five remaining advisories and generate an SBOM before release.
3. **Provider verification:** SMTP and Pinata remain mock-tested only. Real sends and uploads require separate approval and synthetic test fixtures.
4. **Production data and controls:** No production database/indexes/roles, audit ACL, backup/restore evidence, secret manager, monitoring, or deployment has been verified.
5. **Session rollout:** HttpOnly cookie sessions, CSRF, refresh rotation, and build-time CSP are implemented and locally tested. Production HTTPS, host response headers including `frame-ancestors`, and staging browser compatibility checks remain required; active XSS can still perform authenticated actions.
6. **Legacy pending certificate requests:** Requests without `requestedBy` are denied approval/rejection because independent review cannot be proven. Any such records need separately approved factual resolution before they can proceed.
7. **Release reproducibility:** The repository has extensive pre-existing modifications and untracked files. A reviewed, reproducible release revision is still required.
8. **Hardhat lifecycle:** The Hardhat 3 migration is complete and the local compile, contract tests, and isolated full-stack E2E pass. Continue tracking Hardhat 3 updates and review the five remaining moderate toolchain advisories.

No public deployment, production database write, live email, real Pinata upload, Amoy transaction, or contract deployment is included in this estimate or was performed during this assessment.

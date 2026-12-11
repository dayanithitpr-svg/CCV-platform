# BlockCert production readiness record

Assessment date: 2026-12-09
Status: **NOT PRODUCTION READY**

Local implementation and isolated test suites are strong, but Polygon Amoy, Pinata, SMTP, production database/indexes, monitoring/alerts, and backup/restore remain unverified or unconfigured. This record does not authorize deployment.

This record was refreshed on 2026-12-09 after source fixes and fresh local test/build passes. Results dated 2026-12-08 and earlier 2026-12-09 passes are retained as historical evidence; the Hardhat 3 migration verification at the end is the latest check.

## Repository baseline and preservation

- Repository: `F:\daya\ccv new\CCV-platform`
- Initial branch and HEAD: `main`, `15d7bdb8c3ec0795f03942844e69447bee4e2483`
- Initial status for the implementation completion pass: 117 modified files, 2 deleted files, 47 untracked paths, 0 staged files. These were present before this pass and were treated as user-owned.
- No prohibited Git operation was performed. No file was staged or committed.
- The root `.env` was present and ignored. It resolves to `NODE_ENV=development` and the protected database name `blockcert_db`. The URI and any credential values were not printed. No connection was made to that database.

## Local configuration safeguards

- Production JWT startup requires an explicitly configured strong hexadecimal secret; production does not use the development fallback.
- Production MongoDB startup requires both `MONGODB_URI` and `MONGODB_EXPECTED_DB`, validates that their database names match, and disables automatic collection and index creation.
- Development fallback and `.env.example` now use `blockcert_dev`. The deployment example uses a separate `blockcert_production` name. The existing `.env` was not changed.
- `.gitignore` now covers `.env.*` while keeping `.env.example` files available.
- Production CORS accepts exact HTTPS origins only. Production `FRONTEND_URL` and frontend API configuration also require HTTPS.
- Production startup requires an explicit `TRUST_PROXY_HOPS` value so Express rate limits use the actual client address only through the configured proxy chain. The same-origin NGINX template is at `deploy/nginx/blockcert.conf.example`; firewall the backend listener to the proxy.
- NGINX is not installed in this workspace, so the sample reverse-proxy configuration has not been syntax-checked by the server binary.
- Production email operations require an explicit syntactically valid `EMAIL_FROM`. Provider ownership/verification still needs confirmation by the SMTP administrator.
- Reset, invitation, and verification tokens are placed in URL fragments and removed from the browser address bar after the frontend reads them. Legacy query links are still accepted and cleaned client-side.
- Browser authentication now uses a 15-minute HttpOnly access cookie and a seven-day rotating opaque refresh cookie. Refresh-token digests are stored in `AuthSession`; replay revokes active sessions and increments `tokenVersion`. Logout and password reset also invalidate prior sessions.
- Unsafe cookie-authenticated requests use double-submit CSRF and require a browser `Origin`; refresh requires `Origin` even if the refresh cookie is present. Safe reads do not require a CSRF header. Browser fetches include credentials and coordinate refreshes across tabs with Web Locks.
- The default topology is a same-origin frontend with `/api` reverse proxy. Production builds embed an allowlist CSP meta policy tied to `VITE_API_BASE_URL`. A meta policy cannot enforce `frame-ancestors`, so production response headers and HTTPS behavior still need staging verification. A separate API origin is supported with `SameSite=None`, exact CORS, and browser third-party-cookie testing.
- Requests receive a server-generated `X-Request-ID`; global error and authentication rejection logs carry the ID and generic category only.
- The checked-in blockchain manifest has a generic `address` equal to `batchRegistryAddress`, but no `credentialVerificationAddress`. The backend requires an explicit credential address for credential operations and fails closed when it is missing. The manifest's deployer field is the standard Hardhat local account, so this file is not evidence of a Polygon Amoy deployment.

## Current environment and live integration status

Only presence and format metadata was inspected. Secret values were not emitted.

| Integration | Local configuration | Live verification |
|---|---|---|
| Production MongoDB | Not configured; local `.env` points to protected `blockcert_db` | Blocked. No database connection or production index inspection. |
| Polygon Amoy | RPC URL, signer key, and credential contract address are not configured in the local environment. The checked-in manifest has no credential-specific address and its generic address duplicates the batch registry address. | Blocked. No RPC call, bytecode read, contract read, transaction, or deployment. A regression test confirms credential access fails closed without its address. |
| Pinata/IPFS | No provider credential or encryption key is configured | Blocked. Local mocked tests cover encryption, CID checks, provider failures, and cleanup. No upload was made. |
| SMTP | No SMTP host, user, password, or configured sender is present | Blocked. Local mocked tests cover success/failure handling. No connectivity check or email was sent. |

The live Playwright suite uses a disposable in-memory database and an ephemeral local Hardhat chain configured to report chain ID 80002. Its contract transactions are local test-chain transactions; they are not Polygon Amoy evidence.

## Health, logging, backup, and rollback

- `GET /api/health/live` is a process liveness check. `GET /api/health/ready` checks the connected database with a ping. Neither endpoint checks Polygon, Pinata, or SMTP.
- Application errors avoid logging request bodies, secrets, reset tokens, IPFS credentials, or full provider errors. Authentication rejection logs include only a request ID and a generic reason.
- No external monitoring, alert destination, production log retention policy, or production request-rate dashboard is configured. Deployers must connect these to the selected hosting platform.
- No backup was taken and no restore was run. Before launch, configure encrypted snapshots, a documented retention period, restricted backup access, point-in-time recovery if available, and a restore drill into a disposable database.
- Rollback preparation is documented in `DEPLOYMENT_GUIDE.md`. Database changes require DBA-managed rollback planning; blockchain transactions cannot be rolled back and must be reconciled through new authorized transactions.

## Release gates

1. Provision a new isolated production database and least-privilege application identity. Have a DBA verify the approved index set from [DATABASE_INDEX_REVIEW.md](DATABASE_INDEX_REVIEW.md) using read-only inspection; do not use `blockcert_db`.
2. Load production secrets through an approved secret manager. Never paste secrets into chat, tickets, logs, or source control.
3. Approve any Amoy contract deployment separately, then configure and read-only verify both contract addresses, bytecode, chain ID 80002, issuer authorization, and safe contract reads.
4. Configure Pinata with a verified account, a strong encryption key, and a private-document retrieval policy. Test only with an approved synthetic PDF after explicit approval.
5. Configure SMTP with a provider-verified sender and approved test recipient. Perform a delivery test only after explicit approval.
6. Configure HTTPS, exact CORS origins, production frontend API URL, centralized redacted logs, alerts, encrypted backups, retention, restore verification, and rollback access.
7. Run production-like E2E against a disposable database and approved test accounts/documents. Keep local Hardhat evidence separate from live Amoy results.
8. Request explicit deployment approval only after all gates have evidence. No public deployment, DNS change, production infrastructure change, or contract deployment was performed.

## Historical verification record (2026-12-08)

All checks below ran on 2026-12-08. Test databases and chain state were disposable and local.

| Check | Result | Evidence / scope |
|---|---|---|
| Backend security suite | Passed | 112 tests, including auth, email-failure handling, production configuration, and missing credential-address regressions. |
| MongoDB integration | Passed | 7 tests against an authenticated MongoMemoryServer database with a random isolated name; the protected project database was not used. |
| Solidity compile and tests | Passed | 2 Solidity files compiled into a unique temporary artifacts/cache directory; 16 Hardhat tests passed on the local Hardhat network. |
| Frontend unit tests | Passed | 8 tests. |
| Playwright mocked suite | Passed | 28 tests against a local Vite server with mocked API responses. |
| Playwright isolated live suite | Passed | 9 serial tests against the real local frontend/backend, disposable in-memory database, and local ephemeral Hardhat chain reporting chain ID 80002. This is not live Amoy evidence. |
| Frontend lint and build | Passed | `npm run lint` and production `npm run build`. |
| Dependency tree checks | Passed | `npm ls --depth=0` for root, backend, frontend, and blockchain. |
| npm audit | Mixed | Root, backend, and frontend report zero vulnerabilities. Root's critical `shell-quote` advisory was fixed to 1.12.0 within the existing semver range. Blockchain reports 42 findings (25 low, 17 moderate); npm only offers the complete remediation with breaking Hardhat/toolbox major upgrades, so no forced upgrade was applied. |
| Git whitespace check | Passed | `git diff --check` exited 0; Git printed line-ending normalization warnings only. |

No Amoy RPC, Pinata, SMTP, production database, or production monitoring/backup service was contacted. No email, external upload, on-chain transaction, production write, or deployment was performed. The existing `blockcert_db` and `admin@blockcert.io` account were not accessed or changed.

## Prior verification record (2026-12-09 initial implementation completion pass)

| Check | Result | Evidence / scope |
|---|---|---|
| Backend unit/security suite (`backend`, `npm.cmd run test:security`) | Passed | 117 passed, 0 failed, 0 skipped. Covers auth, authorization, invitation token storage/consumption, certificate lifecycle, audit, IPFS, and configuration including batch/credential address separation. |
| MongoDB integration (`backend`, `npm.cmd run test:integration`) | Passed | 7 passed, 0 failed, 0 skipped. Authenticated loopback MongoMemoryServer 8.3.11; randomized database name checked against `blockcert_db` and configured application DB. |
| Solidity compile and Hardhat tests (`blockchain`) | Passed | 2 Solidity files compiled; 16 passed, 0 failed on the local Hardhat EVM, using isolated temporary cache/artifact paths. This is not Amoy evidence. |
| Frontend unit tests (`frontend`, `npm.cmd run test:unit`) | Passed | 11 passed, 0 failed, 0 skipped, including API URL, bearer-link, credential-specific address, Amoy chain, and browser lifecycle-write checks. |
| Mocked Playwright (`frontend`, `npm.cmd run test:e2e`) | Passed | 28 passed, 0 failed, 0 skipped against a local Vite server and mocked API responses; results were directed to a unique temporary directory. |
| Isolated live Playwright E2E (`frontend`, `npm.cmd run test:e2e:live`) | Passed | 9 passed, 0 failed, 0 skipped using the real local frontend/backend, authenticated randomized loopback MongoMemoryServer 8.3.11, and ephemeral Hardhat contracts on a local node reporting chain ID 80002. Not Polygon Amoy evidence. Provider secrets were stripped from child processes. |
| Frontend lint (`frontend`, `npm.cmd run lint`) | Passed | ESLint exited 0 with zero warnings. |
| Frontend production build (`frontend`, `npm.cmd run build -- --outDir <unique temp> --emptyOutDir`) | Passed | 2,087 modules transformed; output went to a unique system-temp path and existing `frontend/dist` was preserved. |
| Dependency tree (`npm.cmd ls --depth=0`) | Passed | Exited 0 in root, backend, frontend, and blockchain package scopes. |
| `npm audit --json` | Unavailable | Attempted in all four package scopes. Each exited 1 because the npm registry bulk-advisory endpoint returned an error before advisory data was received; no current vulnerability count can be claimed. |
| `npm outdated --json` | Unavailable | Attempted in all four scopes. Registry requests produced no data before they were stopped; package-age status remains unverified. |
| Git whitespace check (`git diff --check`) | Passed | Exited 0; Git emitted line-ending normalization warnings for existing modified files. Re-run after the documentation edits in this report. |

The security suite emitted test messages from mocked provisioning and database configuration tests; source review confirmed those dependencies were stubbed. Actual database integration connected only to its verified loopback MongoMemoryServer. No request was made to the configured MongoDB URI. The `.env` file was not modified and its secret values were not displayed.

## Prior follow-up session hardening verification (2026-12-09; before Hardhat 3 migration)

| Check | Result | Evidence / scope |
|---|---|---|
| Backend unit/security suite (`backend`, `npm.cmd run test:security`) | Passed | 126 passed, 0 failed, 0 skipped. Includes cookie attributes, CSRF behavior, auth/authorization, lifecycle, audit, provider mocks, proxy, and rate-limit policy tests. |
| MongoDB integration (`backend`, `npm.cmd run test:integration`) | Passed | 8 passed, 0 failed, 0 skipped against authenticated randomized loopback MongoMemoryServer. Exercises browser login without a JSON bearer, unsafe CSRF denial, safe cookie reads, Origin-required refresh, single-use rotation/replay revocation, password-reset invalidation, and cookie logout. |
| Solidity compile and Hardhat tests (`blockchain`) | Passed | 2 Solidity files compiled; 16 Hardhat tests passed with isolated temporary artifacts/cache. Local Hardhat only; no Amoy call or deployment. |
| Frontend unit tests (`frontend`, `npm.cmd run test:unit`) | Passed | 15 passed, 0 failed, 0 skipped. Includes CSP policy generation and API URL restrictions. |
| Mocked Playwright (`frontend`, `npm.cmd run test:e2e`) | Passed on rerun | 30 passed, 0 failed in the normal 6-worker run and again with 2 workers. A flaky invitation assertion was changed to await and inspect the actual POST. An earlier pre-fix run failed intermittently; do not treat that failure as a product pass. |
| Isolated live Playwright E2E (`frontend`, `npm.cmd run test:e2e:live`) | Passed | 9 passed, 0 failed using local frontend/backend, randomized loopback MongoDB, and ephemeral local Hardhat chain. Not Polygon Amoy evidence. |
| Frontend lint and production build | Passed | Lint passed with zero warnings; production build succeeded with 2,087 modules transformed. The generated HTML was inspected: CSP meta has `script-src 'self'` and `connect-src 'self'`; host-level `frame-ancestors` remains required. |
| Dependency tree (`npm.cmd ls --depth=0`) | Passed | Exited 0 in root, backend, frontend, and blockchain package scopes. |
| `npm audit --json` | Historical snapshot | Root, backend, and frontend reported 0 vulnerabilities. Blockchain reported 42: 25 low, 17 moderate, 0 high, 0 critical before the Hardhat 3 migration. Backend's earlier 4 critical affected-package findings in MongoDB driver dependency paths were resolved by Mongoose 9.13.3 and MongoMemoryServer 12.0.0. |
| `npm outdated --json` | Completed | Registry data returned in all four scopes: 1 root, 8 backend, 10 frontend, and 3 blockchain packages have newer releases. Four in-range updates remain available (backend Nodemailer; frontend React types, Autoprefixer, and Vite). Other latest versions are outside current declared ranges and were not upgraded without compatibility work. |
| Git whitespace check (`git diff --check`) | Passed | Exited 0; Git emitted line-ending normalization warnings only. |

The integration database harness rejects `blockcert_db`, verifies a randomized loopback test database, and does not use the configured application URI. No production database, Super Admin, external provider, Amoy RPC, or public deployment was accessed.

The NGINX template received a source review only; its syntax was not executed because the NGINX binary is unavailable in the workspace.

### Local security changes

- Certificate requesters are denied their own approve and reject actions. The final atomic lifecycle update also excludes the requester. Pending legacy requests without recorded requester identity fail closed with HTTP 409 and require separately reviewed manual resolution.
- New invitation records store only a SHA-256 digest. Setup hashes the submitted bearer token, atomically sets a bcrypt password and activates the account, clears both invitation fields, and increments tokenVersion. Still-valid pre-change raw invitations remain accepted once for compatibility and are cleared on consumption.
- The legacy browser contract helper no longer falls back to the batch registry or a local Hardhat address. It requires the credential-specific address, enforces Amoy chain ID, rejects a duplicate batch address, and refuses issuance, revocation, or anchoring from a browser wallet.
- Regression tests cover all three invitation creation paths, hashed and legacy setup, replay denial, bcrypt storage, self-review denial, isolated API persistence, and credential contract safeguards.

### Authentication and frontend security decision

Browser login now sets HttpOnly access and rotating refresh cookies and returns no bearer token in the browser-origin JSON response. The frontend keeps no browser JWT in `localStorage`, sends cookies with API requests, applies CSRF headers to unsafe methods, and retries after 401 through a serialized refresh. The backend checks user state and `tokenVersion`, and replay, logout, and password reset invalidate prior sessions. The production build adds a CSP meta policy. Active XSS can still perform authenticated actions; the selected production host must set response headers such as `frame-ancestors` and verify cookies, CSRF, refresh, and HTTPS in a browser staging environment.

No Polygon Amoy, real SMTP, Pinata, production MongoDB, or production monitoring/backup service was contacted. No live email, external upload, blockchain transaction, database migration, production write, or deployment was performed.

## Confirmed findings and severity

- **HIGH — Polygon credential contract configuration is missing.** Issuance and credential lifecycle chain operations cannot resolve a credential contract address and fail closed. The manifest's generic address duplicates the batch registry entry and its deployer is a standard Hardhat local account. No live-chain claim should rely on this manifest. Fix requires the operator to supply the authorized Amoy credential address and RPC, followed by read-only chain ID, bytecode, ABI, and contract-call verification.
- **Residual — Browser XSS action risk and host headers.** HttpOnly cookies prevent JavaScript from reading session tokens, but active XSS can still issue authenticated requests. The build CSP reduces script sources, while host-level `frame-ancestors`, other response headers, and production HTTPS behavior remain to be configured and verified.
- **DEPENDENCY RISK — Blockchain toolchain.** Fresh npm audit reports five moderate findings and no high or critical findings in the Hardhat 3 scope; root, backend, and frontend report zero. Review the remaining advisories and produce an SBOM. Fresh `npm outdated` data shows 20 out-of-date packages across the four scopes; four have newer releases within their declared ranges.
- **COMPLETED — Hardhat 3 migration.** Hardhat 3.24.0 and the Mocha/Ethers toolbox compile successfully; all 16 contract tests and the 9-test isolated full-stack E2E pass. The local chain reported 80002 and is not Polygon Amoy evidence.
- No automated test is a formal penetration test, and no production-like external provider verification was performed.

The implementation completion pass began on branch `main` at HEAD `15d7dbb8c3ec0795f03942844e69447bee4e2483` with 117 modified files, 2 deleted files, 47 untracked paths, and 0 staged files. The pre-existing workspace was preserved. The report added one untracked file; no test output was written into tracked build or artifact directories. No file was staged or committed, and no destructive Git command was run; see [WORKSPACE_GIT_SNAPSHOT.md](WORKSPACE_GIT_SNAPSHOT.md) for the workspace inventory.

## Hardhat 3 migration verification (2026-12-09)

The blockchain project now uses Hardhat 3.24.0, `@nomicfoundation/hardhat-toolbox-mocha-ethers` 4.0.0, Chai 6.3.0, Ethers 6.17.0, and Mocha 12.0.3. Its config is ESM with explicit plugin registration, explicit simulated/HTTP network types, and connection-specific ethers access in tests and deployment helpers. The live E2E runner resolves the CLI from the package's public `bin` metadata and uses a unique artifact/cache path under ignored `node_modules/.cache`; those files are removed after each run.

| Check | Result | Scope and limits |
|---|---|---|
| Blockchain dependency tree | Passed | `npm ci` and `npm ls --depth=0` completed in the blockchain scope. |
| Solidity build | Passed | Two contracts compiled with Solidity 0.8.20 and the existing optimizer settings into an isolated temporary output directory. |
| Contract tests | Passed | All 16 tests passed on a local Hardhat 3 network. |
| Isolated live E2E | Passed | 9 browser tests against the real local frontend/backend, randomized loopback MongoDB, and ephemeral local Hardhat chain reporting ID 80002. This does not verify Polygon Amoy. |
| Frontend regression checks | Passed | 15 unit tests, 30 mocked Playwright tests, and lint passed after updating the runner. |
| Blockchain npm audit | Passed with remaining findings | 5 moderate findings; 0 low, high, or critical. Compatible `ws`, `zod`, and `minimatch` overrides address the high-severity paths seen in the initial isolated Hardhat 3 probe. Review the five remaining moderate findings and generate an SBOM before release. |
| Fresh npm outdated | Completed | Counts by root/backend/frontend/blockchain: 1/8/10/1. Four in-range updates remain across the scopes. |

The root `.env`, protected database, and existing blockchain artifacts/cache were not read for these checks or modified. No Amoy request, live-chain transaction, deployment, real email, provider upload, or protected data access occurred. The Hardhat 3 migration is complete locally; production readiness remains blocked by external integration and operations evidence listed above.

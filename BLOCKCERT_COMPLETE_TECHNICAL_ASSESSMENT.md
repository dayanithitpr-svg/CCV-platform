# BlockCert Complete Technical Assessment

**Assessment date:** 9 December 2026
**Scope:** Current working tree at F:\daya\ccv new\CCV-platform
**Method:** Source, manifest, schema, test-harness, and deployment review followed by local regression fixes and isolated verification. The extensive pre-existing dirty workspace was preserved; no stage, commit, destructive Git command, or protected database access occurred.

## Evidence limits and safety

The repository was reviewed as it exists in the workspace, including modified and untracked source files. The initial Git status showed extensive pre-existing edits, new tests and documentation, and generated contract artifacts. Those files were preserved. This assessment does not establish that the current working tree is committed, reproducible from the current Git revision, or deployed anywhere.

The actual .env values were not displayed, and no protected application database was contacted. The DB integration suites used authenticated loopback MongoMemoryServer databases with randomized names; no account or password hash from the configured database was read. No real email, Pinata upload, Polygon request, migration, deployment, or external write was performed. Test results below establish local behavior only.

The contract metadata contains an Amoy network label, chain ID, address, transaction hash, and block number. Those are source-file claims only. An independent read-only explorer/RPC confirmation was not available during this review. The live E2E harness uses a loopback Hardhat node configured to report chain ID 80002; that is not Polygon Amoy.

## 1. Executive summary

BlockCert is a substantial full-stack academic credential application, not a blockchain demo with a thin UI. The workspace contains a React SPA, Express/Mongoose API, multiple role scopes, an issuance and review lifecycle, PDF/QR generation, encrypted Pinata uploads, batch Merkle proofs, two Solidity contracts, and meaningful automated test code.

The feature implementation is broad and in places unusually careful: passwords are bcrypt-hashed; JWTs are checked against current user state; password-reset links are stored as digests; scope checks exist for college, department, and student records; encrypted IPFS files are integrity-checked on retrieval; certificate issue/revoke/supersede operations reconcile receipts and contract state; and administrative audit intents/outcomes are recorded separately.

The evidence does not support calling it production-proven or professional-grade yet. Fresh local security, isolated database, smart-contract, frontend unit, mocked-browser, live isolated E2E, lint, and build checks pass. The self-review and raw invitation-token defects have regression coverage. A local fix removes the legacy browser helper's batch/local-address fallback and routes browser lifecycle writes through the authenticated API. Browser sessions now use HttpOnly access and rotating refresh cookies, CSRF checks, and a production-build CSP meta policy. The selected production host still needs to apply response security headers and verify the deployment topology. There is still no confirmed production database, live Pinata or SMTP operation, verified Amoy contract pair, deployed runtime, production index/ACL rollout, database-level audit immutability, backup/restore drill, or operational monitoring setup. The checked-in contract metadata still lacks a CredentialVerification-specific Amoy address.

**Classification: Advanced-level project.** Its breadth and custom security/blockchain workflows go well beyond beginner or ordinary intermediate CRUD work. It is not yet professional-grade because operational proof, release discipline, and a few important security and configuration controls are incomplete.

**Updated technical maturity score: 6.0 / 10.** This reflects broad implementation and stronger local runtime evidence, while production operation, external integrations, deployment controls, and database governance remain unverified.

## 2. Project architecture

### Technology stack

| Package area | Direct dependencies and manifest ranges |
|---|---|
| Root tooling | concurrently ^8.2.2 |
| Backend runtime | bcryptjs ^2.4.3; cors ^2.8.5; dotenv ^16.4.5; ethers ^6.11.1; express ^4.18.3; express-rate-limit ^7.2.0; helmet ^7.1.0; jsonwebtoken ^9.0.2; mongoose ^9.13.3; multer ^1.4.5-lts.1; nodemailer ^10.6.4; pdfkit ^0.15.0; qrcode ^1.5.3 |
| Backend development/test | mongodb-memory-server ^12.0.0; nodemon ^3.1.0 |
| Frontend runtime | ethers ^6.11.1; html2canvas ^1.4.1; lucide-react ^0.344.0; qrcode.react ^3.1.0; react ^18.2.0; react-dom ^18.2.0; react-router-dom ^7.18.3; recharts ^2.12.2 |
| Frontend development/test | @eslint/js ^10.0.1; @playwright/test ^1.65.2; @types/react ^18.2.64; @types/react-dom ^18.2.21; @vitejs/plugin-react ^6.3.1; autoprefixer ^10.4.18; eslint ^10.16.0; postcss ^8.4.35; tailwindcss ^3.4.1; vite ^8.4.1 |
| Blockchain development/test | @nomicfoundation/hardhat-toolbox-mocha-ethers ^4.0.0; chai ^6.3.0; dotenv ^16.4.5; ethers ^6.14.0; hardhat ^3.24.0; mocha ^12.0.0; Solidity compiler 0.8.20 |
| Storage and providers | MongoDB; Pinata HTTP API and IPFS gateway; SMTP; Polygon Amoy JSON-RPC, target chain ID 80002 |

These are manifest semver ranges rather than verified installed runtime versions. Lockfiles exist at the root and in the backend, frontend, and blockchain packages; a spot check of the frontend lockfile resolves React/React DOM 18.3.1 and React Router DOM 7.18.7 within the declared ranges. No Node engine, .nvmrc, container image, or supported runtime pin was found. The deployment guide recommends Node 22.13+ or 24+, but that is documentation, not an enforced project setting.

### Frontend

The frontend is a client-rendered React SPA. App.jsx declares public routes, guarded administrative routes, and student routes, and lazy-loads the major pages. AuthContext holds the current user and session state; WalletContext is included globally, but the active issuance and batch pages use the backend API rather than direct browser transactions. Page state is mostly local React state; there is no Redux, query cache, or comparable centralized server-state layer. Shared UI primitives include buttons, badges, inputs, selects, modals, tables, pagination, toast, and empty/loading states.

Major page groups cover platform and institution dashboards, colleges, departments and team invitations, courses, batches, student directory and CSV import, certificate requests and review, certificate detail/list, audit logs, settings, student credentials, public verification, and blockchain status. Super Admin, College Admin, Department Admin, and Department Staff are role variants of a shared administration workspace, not four separate frontend applications.

### Backend and API

The API is a single Express process organized into route modules, controllers, services, middleware, models, and utilities. Routes are mounted under /api. Browser authentication uses HttpOnly cookies; the login response retains a bearer JWT only for requests without a browser Origin. Authorization middleware checks roles and records administrative mutation intents. Controllers use Mongoose models and delegate cryptographic, email, PDF, QR, IPFS, audit, and blockchain operations to services.

Major route groups are /auth, /colleges, /departments, /students, /documents, /courses, /certificates, /batches, /verify, /dashboard, and /settings. Public health endpoints expose process liveness and database readiness. Public certificate ID and uploaded-PDF verification do not require a login. Most other academic and file routes require a bearer token and a role/scope check.

The frontend calls the API through a shared fetch wrapper that includes cookies, fetches a CSRF token, adds it to unsafe requests, and retries one unauthorized request after a coordinated refresh. Vite proxies `/api` during development, and the same-origin `/api` proxy is the default production topology. A separately hosted HTTPS API remains supported with explicit CORS and cookie configuration. Production Vite builds embed a CSP meta policy using the configured API origin. `frame-ancestors` and other response headers still need to be configured at the selected host.

### Database model and relationships

MongoDB is accessed through Mongoose. The principal relationships are:

- College has many departments, courses, batches, and students.
- Department belongs to a college and is referenced by courses and students.
- Course belongs to a college and department and is referenced by students and certificates.
- Batch can be associated with a college, department, and course and is referenced by students and cryptographic records.
- User carries a role plus optional college, department, or student references.
- Certificate references a student and course and stores its canonical hash, PDF metadata, transaction and issuer data, review state, and lifecycle state.
- Document references a student and optional college, department, course, and batch; it stores the original file hash, IPFS CID, encryption metadata, and revocation fields.
- StudentCryptographicRecord associates one student with a batch and stores document hashes plus a student-record Merkle leaf.
- BatchAnchor records a batch root, count/version, chain, contract, receipt, and status.
- VerificationLog stores public verification events and administrative intent/outcome events.
- PlatformSetting is a singleton-style platform configuration record.

The data model uses ObjectId references alongside legacy/string identifiers and text fallbacks. Certificate status is represented in several overlapping fields (status, lifecycleStatus, verificationStatus). This supports migration compatibility, but creates consistency and migration risk. No formal migration framework or production schema/index deployment code was found. Mongoose automatic collection and index creation are disabled, so schema declarations do not prove that required indexes exist in any database.

### Smart contracts and blockchain integration

BatchCertificateRegistry is the versioned batch-root registry. It stores batch ID/version, Merkle root, student count, timestamp, issuer, and existence; its owner authorizes issuers; it emits an anchor event and supports multiple versions of a batch.

CredentialVerification is a second, broader contract. It supports individual certificate hash issuance, read-only verification, revocation, supersession, issuer authorization, and a separate non-versioned batch registration/revocation API. The two contracts overlap in batch responsibility. The application currently uses the batch registry for versioned document/student-record roots and CredentialVerification for individual certificate issuance and lifecycle.

The backend uses ethers.js JSON-RPC. It requires chain ID 80002, an RPC URL, configured contract addresses/ABIs, and a backend signing key for writes. The service checks the connected chain, deployed bytecode, authorized-issuer state, transaction receipt status and destination, emitted event arguments, and the contract's current state. Transaction paths wait for one confirmation, then store transaction hash, block, issuer, and status in MongoDB.

### IPFS, documents, email, and PDF

Document uploads are accepted in memory through Multer, size-limited to 25 MB, signature-checked, SHA-256 hashed, encrypted with AES-256-GCM, and uploaded to Pinata. The CID and encryption metadata are stored in MongoDB. Authenticated downloads retrieve ciphertext from a local cache or HTTPS gateway, decrypt it, compare the plaintext digest, and return the file with private/no-store headers. Generated certificate PDFs are produced by PDFKit and stored under the backend private-uploads directory; they are not uploaded through the same encrypted IPFS flow.

QR codes link to the public verification route. Email workflows use Nodemailer/SMTP for registration verification, invitations, and password resets. SMTP and Pinata paths are implemented in source, but no real provider operation was confirmed.

## 3. Functional module assessment

“Implemented and locally verified” means the described code path passed the listed local test evidence. “Implemented but partially verified” means source and/or selected local flows passed, while production behavior, external providers, or less-used branches remain unverified. “Partially implemented” marks a product or operational gap. No conclusion here uses the protected application database or a live Polygon/Pinata/SMTP environment.

| Module | Assessment | Source-level evidence and limit |
|---|---|---|
| Super Admin portal | Implemented but partially verified | Shared admin workspace and dashboard routes loaded in local authenticated E2E. Production session, roles, and deployment not tested. |
| College Admin portal | Implemented but partially verified | College-scoped pages and live local role login passed; backend scope tests cover boundary denials. Not every page/action has API-backed E2E coverage. |
| Department Admin portal | Implemented but partially verified | Department-scoped workspace and login passed locally; owner/tenant checks are covered by integration tests. |
| Department Staff portal | Implemented but partially verified | Restricted portal and certificate request UI loaded locally; staff remains unable to review or perform privileged certificate actions by design. |
| Student portal | Implemented but partially verified | Student dashboard and access-scoped certificate UI loaded locally; isolated integration verifies record boundaries and private PDF denial. |
| Public verification portal | Implemented but partially verified | Mocked and live local suites cover verification states and privacy. Verified status still depends on real DB/RPC availability, which was not tested. |
| Authentication/account management | Implemented but partially verified | Backend security tests cover registration, OTP, login, logout, reset, and invitation setup. SMTP delivery is mocked; local auth flows passed, but provider delivery is unverified. |
| College/department management | Implemented but partially verified | CRUD and invitation paths exist; new invitation storage is digest-only and controller/service mocks verify the three creation paths. Production mail and data are not tested. |
| Certificate creation and approval | Implemented and locally verified | Isolated Mongo/API tests verify request preparation, independent approval, rejection, self-review denial, and fail-closed handling when a legacy request lacks requester attribution. |
| Certificate issuance | Implemented but partially verified | Local API/Hardhat E2E issues and verifies synthetic certificates. No Amoy address/RPC proof or external chain transaction was performed. |
| Certificate revocation | Implemented but partially verified | Local lifecycle, authorization, and E2E cases pass. Amoy revocation and finality behavior remain unverified. |
| Certificate supersession | Implemented but partially verified | Local contract and application tests cover same-student/course replacement and state linkage. No Amoy operation was performed. |
| QR generation and verification | Implemented but partially verified | QR URL helpers and browser flows passed local tests. No external-device scan or production domain check was performed. |
| PDF generation/private storage | Partially implemented | Local PDF generation, authorized download, and pending-PDF denial pass. Files remain plaintext on local disk; encryption, retention, backup, and multi-instance durability need operations work. |
| Blockchain transactions/verification | Implemented but partially verified | Solidity compile, 16 local contract tests, and local Hardhat E2E passed. Amoy addresses, live bytecode, authorization, and chain finality are unverified. |
| Audit logging | Implemented but partially verified | Unit and isolated DB tests verify intent/outcome persistence and failure gates. Actual append-only enforcement still requires DB-native privilege controls. |
| Email notifications | Mocked only | SMTP configuration/template, success, and failure tests use mocks. No real delivery, bounce processing, queue, or retry evidence exists. |
| Dashboard and analytics | Partially implemented | Dashboard metrics and pages exist and local role portals load. They are not operational monitoring; scale/query plans and production alerting are unverified. |

No core user role or requested lifecycle module is wholly absent from the source tree. Evidence is strongest for local auth/security, certificate lifecycle, and isolated end-to-end paths; it does not establish production operation or external provider success.
## 4. Code quality and engineering complexity

**Strengths**

- There is recognizable separation between route registration, controllers, reusable services, model schemas, middleware, and scope utilities.
- Reusable frontend primitives, an API wrapper, certificate lifecycle helper, college/student scope helpers, and cryptographic services are present.
- Several high-risk workflows include input checks, explicit state transitions, bounded file sizes, generic server error responses, request IDs, idempotency/reconciliation handling, and event/receipt checks.
- Student lists are paginated and file routes use scoped access. Environment configuration rejects several unsafe production defaults.

**Weaknesses and maintenance risks**

- This is JavaScript/JSX rather than typed TypeScript. Most API validation is hand-written in large controllers; no shared request schema library or generated API contract/OpenAPI document was found.
- Several controllers are large mixed orchestration files: certificateController.js is over 1,100 lines; blockchainService.js is over 600; authController.js is over 500. Database queries, authorization decisions, state transitions, file generation, and transaction recovery are interleaved in some paths.
- The two credential models and the legacy/batch contract paths overlap. String IDs, ObjectIds, aliases, compatibility status fields, and derived student records increase the chance of data drift.
- Pagination is inconsistent: student listings are paginated, while certificate, course, college, and department list implementations include unbounded query paths.
- The dashboard and verification paths perform multiple queries and chain reads inline with HTTP requests. There is no job queue, chain event indexer, provider circuit breaker, or durable asynchronous delivery mechanism.
- Error handling is a mix of next(error), local generic responses, 202 reconciliation states, and console logs. This is safer than returning raw exceptions but does not amount to a consistent typed API error contract.
- React state is page-local with no shared server cache; parallel pages can duplicate fetch logic and have their own loading/error behavior.
- The fresh local checks on 9 December 2026 passed: backend security, isolated database integration, local contract, frontend unit, mocked Playwright, isolated live E2E, lint, frontend production build, and Solidity compile. These are local results, not production deployment evidence.
- Many existing source files are modified or untracked. This is a release/reproducibility risk until a reviewer can identify the intended patch and reproduce it from a clean checkout.

Overall, the codebase is a multi-module application prototype with advanced domain logic. It needs refactoring and release validation, but its main engineering weakness is not a lack of features; it is the distance between source-level capability and reliably operated system behavior.

## 5. Security assessment

### Authentication and account recovery

- Passwords use bcryptjs with cost 10 via a Mongoose save hook. The account APIs require at least 12 characters and cap UTF-8 size at 72 bytes.
- Browser access JWTs are HS256 and valid for 15 minutes in an HttpOnly cookie. A random opaque refresh token lasts up to seven days; only its SHA-256 digest is stored in `AuthSession`, and refresh atomically consumes the prior token before issuing a replacement. Browser tabs serialize refreshes using Web Locks. The legacy bearer JWT remains eight hours for non-browser clients.
- Cookie sessions are host-only, path-scoped, `SameSite=Lax` by default, and Secure in production. The double-submit CSRF cookie/header and Origin requirement protect unsafe cookie-authenticated requests; refresh requires Origin even when the token cookie is present. The backend validates user status, email verification, and `tokenVersion` on every access and refresh. Logout, password reset, and refresh-token reuse invalidate sessions.
- A CSP meta policy is generated in production builds from `VITE_API_BASE_URL`. It allows scripts only from the app origin and connects only to the app and configured API origin. A meta policy cannot enforce `frame-ancestors`, so the static host/proxy must set it as a response header.
- Production JWT configuration requires a long hexadecimal value and rejects several weak/repeating patterns. This improves configuration hygiene but cannot prove entropy; secure generation and secret storage remain operational responsibilities.
- OTPs are six digits, HMAC-hashed with email binding, expire after five minutes, have five attempts, and a one-minute resend cooldown. Password-reset tokens are random and stored as SHA-256 digests with a one-hour expiry.
- New invitation tokens are stored as SHA-256 digests and atomically consumed with the initial password update. A compatibility branch allows still-valid legacy raw invitations to be consumed once and clears the raw value. This was regression-tested; any unused legacy raw values remain until their seven-day expiry or successful setup.
- HttpOnly cookies keep browser access and refresh tokens out of JavaScript-readable storage. Active XSS can still make authenticated same-origin requests, so the CSP is a mitigation rather than a replacement for safe rendering and dependency hygiene. The production meta CSP and mocked cross-tab refresh test passed locally; host-level `frame-ancestors`, HTTPS cookie behavior, and any separate-origin third-party-cookie policy still need staging browser verification.
- SMTP is rate-limited through the global auth limiter, but no durable email queue, retry policy, bounce processing, or live delivery evidence exists.

### Authorization and tenant ownership

Backend roles are enforced by server middleware; frontend route guards are only a user-interface layer. The user role set includes admin, super_admin, college_admin, department_admin, department_staff, and student. Scope utilities constrain student and certificate reads and writes by college, department, or student reference. Document access checks ownership before returning decrypted content.

The approval controller checks pending state and organizational scope. It now rejects a requester attempting to approve or reject their own request, requires a recorded requester identity, and includes both conditions in the atomic compare-and-set query. Unit and isolated API/database tests verify that self-review and unattributed legacy requests do not change the pending state, while a different reviewer can decide a properly attributed request. Legacy pending records without `requestedBy` now fail closed and require separately reviewed manual resolution.

Role/scoping tests are present, and the live test source includes cross-department, cross-college, staff-action, and student-document cases. The security and isolated live suites passed in this assessment. Administrative authorization must continue to be audited at controller query boundaries; route-level role permission alone does not establish ownership.

### Input, transport, and abuse controls

- Express uses Helmet, explicit CORS allowlisting, JSON and URL-encoded body limits of 10 MB, an auth limiter (15 requests per IP per 15 minutes outside test), public verification limiter (100 per IP per 15 minutes), file verification limiter (30), and upload limiter (10).
- Multer uses memory storage and allows up to 25 MB per file. This is bounded per upload but can still consume significant memory under concurrent requests.
- Production CORS requires exact HTTPS origins; production frontend URL and RPC URL are HTTPS-checked. TLS termination itself is delegated to deployment infrastructure.
- No app.set("trust proxy") setting was found. A reverse-proxy deployment must configure proxy trust carefully so rate limiting and client IP attribution use the intended address without trusting spoofable forwarding headers.
- Input validation is manual. No broad schema validation layer, security headers at the eventual static frontend host, or rate limiting for all authenticated write routes is evidenced.

### Secrets, documents, and IPFS

Secrets are expected through environment variables. The assessment did not inspect .env. No managed secret store/KMS integration is present. The blockchain private key and single IPFS AES key are environment-based; key custody, access, backup, rotation, and incident procedures remain deployment responsibilities.

Academic document bytes uploaded to Pinata are AES-256-GCM encrypted before upload; downloads are decrypted and checked against SHA-256. The IPFS CID is public-addressable ciphertext, not plaintext. However, generated certificate PDFs are local plaintext files. They are not served as static assets and are retrieved through authenticated handlers, which is useful access control, but local disk encryption, retention, backups, and multi-instance storage behavior are unverified.

### Audit events and production demo-login risk

The audit service records an intent before an authorized administrative mutation and an outcome before its response. It excludes request bodies and credentials, correlates events, and supports explicit reconciliation for unresolved intents. A failure to persist an audit event blocks or changes the response. The intent, business change, and outcome are not one atomic database transaction. Mongoose hooks block common model update/delete operations, but direct collection access or broad database credentials bypass those hooks. A database role denying update/delete on verificationlogs is required for actual append-only enforcement; no deployed role evidence exists.

The seed code refuses to run unless NODE_ENV is exactly development and refuses a non-empty target database. It creates hard-coded development accounts only in that development-only path; no demo-login UI was found. This is a meaningful guard, but operators should keep the seed command and its development credentials out of production workflows and verify environment/database identity before any manual seed.

## 6. Blockchain assessment

### Contract responsibilities and design

BatchCertificateRegistry supports owner-controlled issuer authorization and versioned Merkle-root anchors. Each anchor includes root, count, version, issuer, and timestamp and emits BatchRootAnchored. It has no batch revocation method.

CredentialVerification supports owner-controlled issuer authorization, single certificate issue/verify/revoke/supersede, and a separate non-versioned batch registration/revocation interface. Individual records contain IDs, bytes32 hashes, issuer, time, and a validity bit. It stores no student name or other direct personal data. Supersession invalidates the old certificate and records its replacement ID.

Both contracts are centrally administered through a fixed owner; no multisig, ownership transfer, pause, upgrade, or governance system is visible in source. Contract authorization is separate from application roles: the backend signer must be authorized on the contract.

### Backend transaction lifecycle

For batch roots, the backend builds a sorted SHA-256 Merkle tree from student cryptographic records, stores a pending BatchAnchor, submits a versioned transaction, validates its receipt/event and read-back state, then records confirmed metadata. Certificate issuance similarly creates a pending state, uses a lock/operation ID to prevent overlapping issue requests, reconciles existing transaction hashes, checks receipt and event, verifies on-chain hash/validity, and only then produces the issued PDF. Revoke and supersede paths preserve pending and confirmed status and verify contract state.

These controls are useful implementation evidence, but transaction inclusion waits for one confirmation. Finality depth/reorg monitoring, a background chain watcher, and a production recovery rehearsal were not evidenced. Public verification performs current database/PDF/hash/receipt/on-chain checks and may fail closed as pending or unavailable when RPC cannot confirm.

### Configuration and Amoy readiness

The backend selects chain ID 80002 and requires an explicit Polygon RPC URL. Production requires HTTPS. The Hardhat config can define a local chain with ID 80002 for E2E; that value alone does not mean the node is Polygon Amoy.

The current backend and frontend contractAddress.json files identify a BatchCertificateRegistry deployment but contain no credentialVerificationAddress. Backend lookup requires CREDENTIAL_CONTRACT_ADDRESS or credential-specific deployment metadata and rejects a credential address that equals the batch address. The deployment guide asks operators to set that environment variable. The legacy frontend helper now reads only credentialVerificationAddress, rejects a duplicate batch address, requires chain ID 80002 for contract access, and blocks browser-wallet lifecycle writes so those actions use the authenticated API. Active pages already use the API. No Amoy address was invented or added.

The metadata's claimed batch deployment is not independently validated here. No Polygon transaction was sent. Real Amoy readiness therefore remains **unverified** until both deployed addresses and bytecode, chain ID, owner, issuer authorization, ABI pair, and read/write smoke flow are confirmed against an approved test wallet and RPC endpoint.

## 7. Testing assessment

| Test class | Existing evidence | What it does not prove |
|---|---|---|
| Backend unit/security | 126 Node tests passed across the security suites. Covers cookie sessions/CSRF, OTP/reset/JWT, invitation hashing and replay, self-review denial, scope, audit behavior, IPFS mocks, receipts, Merkle checks, and distinct contract-address enforcement. | Provider interactions are mocked; not production DB or provider evidence. |
| Backend database integration | 8 cases passed against an authenticated loopback MongoMemoryServer with a randomized database name, including cookie login/refresh/replay, reset invalidation, logout, owner scope, certificate review, privacy, and audit. | Not a production MongoDB test; it does not establish production roles/indexes/replica-set durability. |
| Smart contracts | Hardhat 3.24.0 compiled both Solidity 0.8.20 files into an isolated artifact directory; 16 tests passed for owner/issuer access, batch events/state, individual issue, supersede, and rejection conditions. | Local EVM only; no Polygon Amoy execution or chain finality. |
| Frontend unit | 15 Node tests passed for API-base URL rules, bearer-link parsing/URL cleanup, credential-specific contract configuration, Amoy network validation, browser lifecycle-write denial, and CSP policy generation. | No broad component or visual regression unit coverage. |
| Frontend Playwright | 30 mock-API browser tests passed after fixing an asynchronous invitation-request assertion. Both the default six-worker run and a two-worker run passed. | API responses are synthetic; it does not validate backend behavior. An earlier pre-fix run failed intermittently. |
| Frontend live E2E | 9 tests passed against the local frontend/backend, authenticated disposable loopback MongoDB 8.3.11, and ephemeral Hardhat contracts. The local Hardhat node reported chain ID 80002. | Not real Amoy, Pinata, or SMTP evidence. Runner strips SMTP and Pinata secrets. |
| Security testing | Local unit/security and E2E checks passed. Root, backend, and frontend audit report zero vulnerabilities. The Hardhat 3 migration reduced the blockchain audit to 5 moderate findings and 0 high/critical. | No executed SAST/DAST, independent penetration test, or load test. Review the remaining package advisories and generate an SBOM. |
| Real external integration | No confirmed real-provider result in the repository review. | SMTP delivery, Pinata upload/retrieve/unpin, production MongoDB, and live Amoy remain unverified. |

The root package scripts expose contract and backend security suites, but there is no single root command covering all backend integration, frontend unit, mock E2E, live isolated E2E, and contract suites. Test code quality is above a minimal prototype: the security unit tests cover numerous negative and recovery cases, and the isolated live harness is carefully designed. Coverage is strongest around auth/security helpers and individual certificate issuance. The encrypted document-upload-to-batch-proof path, production privileges, external services, scaling, and operations have less direct evidence.

Production Express startup also requires an explicit `TRUST_PROXY_HOPS` value; a single-proxy NGINX sample preserves Origin/cookies and forwards client address only across the declared trusted hop. The frontend lint and production build passed, with build output isolated to a unique temp directory; all four `npm ls --depth=0` checks exited successfully. Current `npm audit --json` results are 0 vulnerabilities in root/backend/frontend and 5 moderate blockchain findings (0 high/critical). Current `npm outdated --json` returned 1/8/10/1 entries in root/backend/frontend/blockchain; four in-range updates remain. Backend's earlier critical MongoDB-driver dependency findings were resolved by the tested Mongoose 9 and MongoMemoryServer 12 migration.

## 8. Production readiness

| Area | Source-level status | Operational evidence |
|---|---|---|
| Environment | Strong fail-closed checks for NODE_ENV, JWT, DB URI/name, CORS, frontend URL, chain ID/RPC. | Actual deployment values intentionally not inspected. |
| Database | MongoDB/Mongoose schemas and explicit expected database-name check; autoCreate/autoIndex disabled. | No production connection, index inventory, migration, or performance plan verified. |
| Polygon Amoy | Ethers configuration and transaction verification target chain ID 80002; metadata claims a batch deployment. | Contract pair and current live state not independently confirmed. |
| Pinata/IPFS | Encrypted upload, CID validation, gateway retrieval, decrypt and digest check, orphan cleanup. | No real Pinata credentials or provider operation verified. |
| SMTP | Nodemailer transport and production sender/config checks. | No live delivery, SPF/DKIM/DMARC, bounce, or retry evidence. |
| Dependency risk | Separate lockfiles and dependency overrides exist; all four top-level dependency trees resolve with `npm ls --depth=0`. Mongoose 9.13.3 and MongoMemoryServer 12.0.0 remove the audited backend MongoDB-driver critical findings. | Root/backend/frontend `npm audit` report 0 findings; the migrated Hardhat 3 scope reports 5 moderate and no high/critical findings. No SBOM was produced; review the remaining advisories. |
| Monitoring/logging | Request ID, generic API errors, console logs, liveness and database readiness endpoints. | No central logging, metrics, alerts, external dependency probes, or incident telemetry config found. |
| Backups/recovery | Deployment guide describes backups, restore, RPO/RTO, and rollback practices. | Documentation only; no automation, restore drill, or evidence of backup ownership. |
| Deployment/release | Deployment guide documents a possible deployment flow. | No Dockerfile, Compose, CI workflow, platform manifest, or automated release pipeline found. |
| Operational security | Environment-based credentials and source guidance on DB roles and private files. | No secret manager, verified least-privilege deployment identity, signer custody, or production access review confirmed. |

The backend's readiness endpoint checks MongoDB only; it does not establish Polygon, SMTP, or Pinata availability. The UI's blockchain operations page itself cautions that live node health is not verified by the current API. Written operational guidance is useful but does not count as completed production operation.

## 9. Project complexity classification

**Advanced-level project** is the best fit among the requested choices.

- **Engineering complexity:** High for a solo/small-team product prototype. It has multi-tenant academic data, several account roles, approval transitions, private files, cryptographic hashes, audit reconciliation, and cross-service state.
- **Integration complexity:** High. MongoDB, SMTP, Pinata/IPFS, browser/API deployment, an RPC provider, two contracts, and local E2E infrastructure must agree on configuration and state.
- **Security complexity:** High. The application handles identity, student data, privileged issuance, encrypted files, JWT sessions, invitation/reset links, and immutable-public verification evidence.
- **Blockchain complexity:** Moderate to high. Contracts are understandable and relatively small, but issuance, signer authorization, receipts, state reconciliation, multiple contract interfaces, and network configuration create operational risk. Blockchain use alone does not establish advanced engineering.
- **Maintenance complexity:** High. Large controllers, dual credential models, compatibility states, and significant in-progress/untracked files make changes and release review harder.
- **Production operations complexity:** High but largely unproven. The software needs database/index and ACL operations, provider credentials, wallet custody, file key management, backups, alerts, deployment and rollback processes.

It does not meet the evidence bar for professional-grade or enterprise-level application status. Those labels require operational controls and independent runtime evidence in addition to source features.

## 10. Remaining engineering work and estimates

Local work completed before this implementation completion pass and excluded from remaining effort: independent certificate review, invitation-token digest storage and atomic single-use consumption, regression tests, local Solidity compilation, frontend lint/build, and dependency-tree checks. This follow-up also implemented browser cookie sessions, refresh rotation, CSRF checks, cross-tab refresh coordination, production-build CSP generation, and the tested Hardhat 3 migration. Fresh results are listed in Section 7 and [PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md).

The estimated remaining engineering effort is **49 minimum / 98 realistic / 196 maximum hours**, including optional UI work (core work excluding optional UI is 45 / 90 / 180 hours). Estimates are engineering hours, not elapsed calendar time; they exclude service provisioning, credentials, DBA/security approvals, and external waiting. The task-by-task estimates and separate waiting/calendar assumptions are in [REMAINING_WORK_AND_HOUR_ESTIMATE.md](REMAINING_WORK_AND_HOUR_ESTIMATE.md).

The remaining work is primarily production database/index/ACL rollout, authorized Amoy verification, approved Pinata and SMTP checks, release and operations infrastructure, review of the five moderate Hardhat dependency advisories, and independent security/resilience validation. No external write or deployment is authorized by these estimates.
## 11. Major risks and dependencies

1. **Amoy pair/configuration risk:** The currently checked-in metadata does not include the CredentialVerification address. Issuance and browser verification must not be considered operational until the correct contract/ABI pair is verified.
2. **Release reproducibility risk:** Extensive uncommitted and untracked source means the assessed implementation may not match the committed revision. A clean patch and reproducible build are prerequisites for a release estimate.
3. **Issuance governance risk:** Requester self-approval and self-rejection are denied; requests without requester attribution fail closed and need separately authorized manual resolution. Privileged issuance remains a high-impact administrative action.
4. **Credential/token risk:** New invitation tokens are digest-only and consumed atomically; old outstanding raw invitation values remain compatible until consumed or expired. Browser tokens are protected in HttpOnly cookies with refresh rotation. Active XSS can still act as the user, host-level CSP/security headers are unverified, and environment keys have no managed custody or rotation workflow.
5. **Audit assurance risk:** Application append-only checks do not replace a database privilege boundary, and audit outcomes are not atomic with business writes.
6. **Provider and availability risk:** Public verification depends on live RPC and database availability. Pinata and SMTP have no executed operational proof or durable retry/monitoring evidence.
7. **File recovery risk:** Generated PDFs are plaintext local files; encrypted IPFS documents depend on a centrally configured AES key and accessible provider/cache. Backups must cover both metadata and decryptability.
8. **Operations risk:** No deployed monitoring, backup/restore evidence, migration/index automation, or rollback rehearsal was found.

## 12. Final technical maturity score

### Updated score: 6.0 / 10

The project has advanced application-level implementation and its defined local suites now provide substantial executed evidence. The score gives credit for passing isolated tests and two corrected security defects while reserving production maturity for external integrations, deployment, and operational controls that were not verified.

| Dimension | Assessment |
|---|---|
| Feature implementation | Broad and advanced in source; not runtime-verified here |
| Architecture and maintainability | Clear module boundaries, but large controllers, overlapping models, and in-progress workspace state add risk |
| Security controls | Invitation-token digests, independent review, HttpOnly browser sessions, refresh rotation, and CSP meta generation are implemented; active-XSS action risk, host headers, legacy token compatibility, and missing DB audit ACL remain |
| Test design | Substantive unit and isolated integration harnesses; all configured local suites passed in the implementation completion rerun |
| Blockchain maturity | Receipt/state verification in code; local Hardhat coverage only; Amoy contract pair not verified |
| Production operations | Documentation and health endpoints exist; deployment, monitoring, backup, provider, and DBA evidence is missing |

**Final judgment:** BlockCert is an advanced, feature-rich application prototype with passing local end-to-end evidence, not a verified production-grade or enterprise system. The remaining effort is driven primarily by external configuration, database and operational controls, and independent security/resilience review.

## Source evidence map

The primary evidence reviewed includes:

- Package and runtime structure: package.json; backend/package.json; frontend/package.json; blockchain/package.json.
- API composition/configuration: backend/server.js; backend/routes/*; backend/config/db.js; backend/config/network.js; backend/config/security.js; backend/config/cors.js.
- Identity and access: backend/models/User.js; backend/controllers/authController.js; backend/middleware/authMiddleware.js; backend/middleware/roleMiddleware.js; backend/utils/collegeScope.js; backend/utils/studentAccess.js; backend/utils/oneTimeToken.js.
- Academic data and lifecycle: backend/models/*; backend/services/certificateLifecycle.js; backend/controllers/certificateController.js; backend/controllers/studentController.js; backend/controllers/batchController.js.
- Documents and public verification: backend/services/ipfsService.js; backend/services/pdfService.js; backend/services/qrService.js; backend/controllers/documentController.js; backend/controllers/verifyController.js.
- Audit and blockchain: backend/services/auditService.js; backend/services/blockchainService.js; blockchain/contracts/BatchCertificateRegistry.sol; blockchain/contracts/CredentialVerification.sol; blockchain/test/*; blockchain/hardhat.config.js; blockchain/scripts/*; backend/config/contractAddress.json; frontend/src/contracts/contractAddress.json.
- Frontend flows and chain helper: frontend/src/App.jsx; frontend/src/context/AuthContext.jsx; frontend/src/services/api.js; frontend/src/services/contractService.js; frontend/src/services/contractConfig.js; frontend/src/pages/*; frontend/tests/*; frontend/e2e/*; frontend/e2e-live/liveBackend.spec.js.
- Test and operations evidence: backend/tests/*; frontend/tests/*; frontend/scripts/run-live-e2e.cjs; backend/scripts/liveE2eServer.js; DEPLOYMENT_GUIDE.md; docs/PRODUCTION_READINESS.md; docs/DATABASE_INDEX_REVIEW.md; docs/AUDIT_DURABILITY.md.

Documentation was treated as a description of intended operation, not proof that the operation has occurred. Where docs and source differed, current source behavior and the stated evidence limits govern this assessment.

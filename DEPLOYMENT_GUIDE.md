# BlockCert CCV Platform — Enterprise Deployment Guide

This guide provides step-by-step technical instructions for deploying the **BlockCert Cryptographic Certificate Verification (CCV) Platform** into a production cloud environment (e.g. AWS, Render, Vercel, DigitalOcean, or On-Premise Enterprise Infrastructure).

---

## 📋 Prerequisites & Infrastructure Requirements

- **Node.js**: v22.13+ or v24+ from a currently supported LTS release. Vite 8 and ESLint 10 require newer Node versions than the previous v18/v20 guidance.
- **MongoDB**: MongoDB Atlas Cluster (v6.0+) or High-Availability ReplSet
- **Blockchain**: Polygon Amoy testnet RPC for the currently supported integration
- **Storage**: An organization-approved Pinata account with the required upload permissions and an approved gateway/retrieval policy. Confirm current account features and service terms with the provider.
- **Domain**: Production FQDN (e.g. `https://credentials.university.edu`) with valid TLS/SSL Certificate

---

## 🌐 1. MongoDB Atlas Setup

1. Log in to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas).
2. Create a Dedicated or Shared Cluster (AWS / GCP / Azure).
3. Under **Database Access**, provision a dedicated application identity with only the collection-level business permissions the backend needs. Do not grant database-wide `readWrite`: the `verificationlogs` collection must allow the application to read and insert audit events, but not update or delete them. See [Audit durability](docs/AUDIT_DURABILITY.md) for the required role and deployment checks. Have a DBA validate the role in a disposable deployment before applying it to production.
4. Under **Network Access**, allow only the backend deployment's fixed egress addresses or private network. Do not expose the database to `0.0.0.0/0`.
5. Obtain the connection string:
   ```text
   mongodb+srv://<username>:<password>@cluster0.example.mongodb.net/blockcert_production?retryWrites=true&w=majority
   ```

---

## 📌 2. Pinata IPFS Setup

1. Create an account at [Pinata IPFS](https://www.pinata.cloud/).
2. Navigate to **API Keys** and generate a key with `pinFileToIPFS` and `unpin` permissions. The application removes a just-uploaded pin if its database registration fails.
3. Configure one authentication method in the backend secret manager: `PINATA_JWT` (or `IPFS_JWT`, which takes precedence if both JWT names are set), or both `PINATA_API_KEY` and `PINATA_SECRET_KEY`. Do not configure only one API-key field.
4. Configure a gateway and retrieval policy that matches the account's current provider capabilities and the application's private-document access requirements. Confirm any availability, retention, replication, or SLA claims with the provider; a CID alone does not guarantee retrieval availability.

---

## ⛓️ 3. Polygon Amoy & Smart Contract Deployment

The current backend is configured for Polygon Amoy (chain ID `80002`). Do not use
Polygon mainnet settings with this version of the application.

Contract deployment is a separate, explicitly authorized operation. The checked-in
manifest currently lacks a verified Amoy `CredentialVerification` address, so this
guide does not establish that either checked-in address is live or authorized. Obtain
the approved target network and contract-owner sign-off before any deployment or
transaction. For an existing deployment, perform read-only checks first and verify
that the two contract addresses are distinct, have code, and authorize the configured
issuer.

### Step A: Fund Issuer Wallet
- Create a dedicated backend issuer wallet address and keep its private key out of source control.
- Fund it with Amoy test POL from a testnet faucet. Do not use real funds for this deployment.

### Step B: Configure Hardhat Environment
- Update `.env` in the project root:
  ```env
  POLYGON_RPC_URL=https://polygon-amoy.g.alchemy.com/v2/YOUR_API_KEY
  BLOCKCHAIN_PRIVATE_KEY=0xYOUR_AMOY_ISSUER_WALLET_PRIVATE_KEY
  ```

### Step C: Deploy the contracts to Polygon Amoy (Chain ID: 80002)
- This command sends on-chain transactions and writes generated contract metadata and
  ABIs into the backend and frontend source trees. Run it only after separate
  authorization, from an isolated deployment checkout with the approved Amoy key and
  RPC. Review the generated addresses and issuer permissions before release.
- Run the Hardhat deployment command:
  ```bash
  cd blockchain && npm run deploy:amoy
  ```
- The script deploys both contracts and exports their addresses and ABIs to the backend and frontend configuration directories. Review the generated files before starting the application.

### Step D: Verify Contract Deployment on Polygonscan
- Verify both deployed addresses on the Polygon Amoy explorer.

---

## 🚀 4. Backend API Deployment

1. Provision a Node.js server (e.g., Render, Railway, AWS EC2, or Docker container).
2. Set Environment Variables:
   ```env
   NODE_ENV=production
   PORT=5000
   JWT_SECRET=64_HEX_CHARACTERS_FROM_A_SECURE_RANDOM_GENERATOR
   MONGODB_URI=mongodb+srv://<user>:<password>@cluster0.mongodb.net/blockcert_production
   MONGODB_EXPECTED_DB=blockcert_production
   CORS_ORIGIN=https://credentials.university.edu
   FRONTEND_URL=https://credentials.university.edu
   SMTP_HOST=smtp.your-provider.example
   SMTP_PORT=587
   SMTP_USER=YOUR_SMTP_USERNAME
   SMTP_PASSWORD=YOUR_SMTP_PASSWORD
   EMAIL_FROM=BlockCert Security <security@credentials.university.edu>

    # The sender address must be verified by the SMTP provider.
   CHAIN_ID=80002
   POLYGON_RPC_URL=https://polygon-amoy.g.alchemy.com/v2/YOUR_API_KEY
   CONTRACT_ADDRESS=0xYOUR_DEPLOYED_AMOY_BATCH_CONTRACT_ADDRESS
   CREDENTIAL_CONTRACT_ADDRESS=0xYOUR_DEPLOYED_AMOY_CREDENTIAL_CONTRACT_ADDRESS
   BLOCKCHAIN_PRIVATE_KEY=0xYOUR_AMOY_ISSUER_WALLET_PRIVATE_KEY
   PINATA_JWT=YOUR_PINATA_JWT_BEARER_TOKEN
   PINATA_GATEWAY=https://gateway.pinata.cloud/ipfs/
   IPFS_ENCRYPTION_KEY=64_HEX_CHARACTERS_FROM_A_SECURE_RANDOM_GENERATOR
   ```
Before production traffic is enabled, have a DBA verify that required collections and the indexes declared by the backend models exist. Backend startup disables Mongoose `autoCreate` and `autoIndex`, and this repository has no production migration/index provisioning command. Apply any needed index changes through a reviewed migration plan against the intended deployment database; do not run index synchronization blindly against an existing database.

3. Before allowing traffic, have a DBA verify that required collections and the indexes declared by the backend models exist. Backend startup disables Mongoose `autoCreate` and `autoIndex`, and this repository has no production migration/index provisioning command. Apply needed index changes through a reviewed plan against the intended deployment database; do not run index synchronization blindly against an existing database.

4. Install and start the backend from the `backend/` directory so its own lockfile and production dependencies are used:
   ```bash
   cd backend
   npm ci --omit=dev
   npm start
   ```

---

## 🎨 5. Frontend SPA Deployment

1. Deploy the `frontend/` application to Vercel, Netlify, Cloudflare Pages, or NGINX.
2. Set `VITE_API_BASE_URL` in the frontend build environment. The default `/api` requires the frontend host or a reverse proxy to route `/api` to the backend. For a separately hosted backend, set the full HTTPS URL, for example `https://api.university.edu/api`. This value is public and is embedded in the frontend build; never put secrets in `VITE_*` variables. When using a separate API origin, set backend `CORS_ORIGIN` to the exact frontend origin.
3. Build Command:
   ```bash
   cd frontend
   npm ci
   npm run build
   ```
4. Publish `frontend/dist/` and configure URL rewrite rules to redirect SPA routes to `index.html` (HTML5 History API Mode).

### Browser session and security headers

The application now defaults to a same-origin browser deployment: set
`VITE_API_BASE_URL=/api` and route that path from the frontend host/reverse proxy to
the backend. Preserve the browser `Origin` header and backend `Set-Cookie` headers.
An NGINX starting template is in `deploy/nginx/blockcert.conf.example`; replace its
example domain, TLS certificate paths, and static build path before review. Restrict
network access to the backend port so only the configured reverse proxy can reach it.
The access JWT is held in an HttpOnly cookie for 15 minutes; a random opaque refresh
token is held in an HttpOnly cookie for up to seven days and rotated on use. The
backend stores only a digest of each refresh token. Cookies are host-only, path scoped,
and Secure when `NODE_ENV=production`. `AUTH_COOKIE_SAME_SITE=lax` is the default.
Logout, refresh-token reuse, and password reset invalidate prior sessions through
`tokenVersion` checks.

Set backend `TRUST_PROXY_HOPS` to the exact number of trusted proxies in front of
Express (`1` for the included single-proxy template, `0` for direct access). The API
requires an explicit value in production so rate-limit client IP handling is not
silently based on an incorrect proxy assumption. Do not expose the backend directly
when trusting forwarded IP headers.

Browser login and refresh use a double-submit CSRF token. Unsafe cookie-authenticated
requests require the matching `X-CSRF-Token` and an `Origin`; safe reads do not need a
CSRF header. The frontend fetch wrapper includes credentials, adds the CSRF header,
refreshes once after a 401, and serializes refreshes across tabs through the browser
Web Locks API. Browser support must include Web Locks; without it, the frontend asks
the user to sign in again instead of risking concurrent reuse of a single-use refresh
token. Browser login responses do not contain a bearer JWT. The legacy
no-Origin bearer response remains for non-browser API clients; production integrations
should use their approved API credential flow and must not depend on browser cookies.

The production Vite build embeds a CSP meta policy derived from
`VITE_API_BASE_URL`, allowing scripts only from `'self'` and connections only to the
app plus the configured API origin. Existing Google Fonts assets remain explicitly
allowed. CSP meta policies cannot enforce `frame-ancestors`; configure response
headers at the frontend host or proxy as well. At minimum, set
`Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: DENY`.
Enable HSTS only after HTTPS and subdomain coverage are confirmed. Validate the final
headers in the deployed browser response; a local production build does not prove the
host is applying them.

A separately hosted API is supported when `VITE_API_BASE_URL` is an absolute HTTPS
`.../api` URL and backend `CORS_ORIGIN` contains the exact frontend origin. Set
`AUTH_COOKIE_SAME_SITE=none` only for an approved cross-site HTTPS topology; production
cookies then remain Secure and host-only on the API host. Test login, refresh, logout,
CSRF, and private downloads in supported browsers because third-party-cookie policies
can block cross-site API cookies. CORS credentials alone do not provide CSRF protection.

### Production checklist

- [ ] **Environment:** Populate only the required variables from `.env.example` and `frontend/.env.example` in a secret manager/build environment. Use real provider values only there. Confirm `NODE_ENV=production`, strong JWT and document-encryption keys, exact HTTPS origins, `AUTH_COOKIE_SAME_SITE` compatible with the selected topology, `TRUST_PROXY_HOPS` matching the trusted proxy chain, and `MONGODB_EXPECTED_DB` matching the URI database. `STORAGE_DRIVER` and `UPLOAD_PATH` are not consumed by the current application.
- [ ] **Hosting:** Prefer same-origin `/api` proxying with `VITE_API_BASE_URL=/api`; configure proxy cookie forwarding and SPA route rewrites, API body limits, process restart policy, exact CORS origin, CSP response headers including `frame-ancestors`, and the remaining security headers. Set `TRUST_PROXY_HOPS` to the exact trusted proxy count and firewall the backend listener. If a separate API host is selected, verify HTTPS credentialed cookies and browser third-party-cookie behavior.
- [ ] **Database:** Provision a new production database distinct from `blockcert_db`; use TLS, private network rules, a least-privilege application identity, reviewed indexes, and an insert/read-only audit-log grant. Have a DBA verify the identity and database name before first start.
- [ ] **Blockchain:** Approve any deployment separately. Verify Amoy chain ID 80002, both distinct contract addresses and bytecode, ABI match, contract owner, issuer authorization, receipt/event/read-back checks, and signer custody. Record deployment transaction references without exposing keys.
- [ ] **Pinata:** Confirm account plan and provider terms, least-privilege upload/unpin credentials, gateway/retrieval policy, encryption-key custody/backup, and deletion/retention behavior. Use an approved synthetic PDF for any external verification.
- [ ] **SMTP:** Configure TLS/authentication, a provider-verified `EMAIL_FROM`, approved test recipient, delivery/error ownership, and redacted logs. Do not claim delivery until an approved live message is confirmed.
- [ ] **DNS and HTTPS:** Point approved DNS records to the selected hosts, issue TLS certificates, enable HTTPS redirection and HSTS at the edge, and verify frontend, API, CORS, and email links use the intended origins.
- [ ] **Monitoring:** Connect redacted logs and request IDs; alert on liveness/readiness, elevated 5xx, auth failures, provider/chain failures, stuck issuance, and backup failures. Set named operational owners and retention.
- [ ] **Backup and restore:** Configure encrypted database and required file/key backups, retention, and recovery objectives. Restore into a new disposable target and record successful application and decryption checks.
- [ ] **Rollback:** Keep prior frontend/backend artifacts and matching configuration. Review schema rollback separately, preserve audit evidence, and reconcile on-chain operations rather than replaying or deleting them.
- [ ] **Go-live:** Verify cookie sessions, refresh rotation, CSRF, and host-level security headers on the selected HTTPS topology; close the current dependency audit, Amoy verification, Pinata/SMTP checks, database ACL/index review, restore drill, and production E2E evidence before requesting separate public-deployment approval.

---

## 🔐 6. Initial Admin Account Provisioning

The `npm run create-admin` CLI connects to the database named by `MONGODB_URI` and creates a Super Admin only when one does not already exist. Before running it, independently verify the resolved database name and confirm that this is an intentional first-time setup. Do not run it against an existing project database or use it to replace, reset, or recover an existing Super Admin account. For an existing installation, preserve the current account and use the organization's approved account-recovery process.

Run the CLI only from a secured backend host, enter the initial credentials interactively, and never put passwords in shell history, deployment logs, or source control. The script rejects passwords shorter than 12 characters.

---

## 🔄 7. Backup & Disaster Recovery

- **Database Backup**: Configure automated snapshots and point-in-time recovery where available. Encrypt snapshots with a managed key, restrict backup access to named operators, and set a documented retention period.
- **Restore Verification**: Exercise recovery into a new disposable database on a schedule. Verify application startup and read/write behavior there; never restore test data over an existing production database as part of a drill.
- **Recovery Objectives**: Record approved recovery point and recovery time objectives, the snapshot owner, and the person authorized to restore production.
- **IPFS Pinning**: Verify current provider availability, replication, and retention terms for the selected Pinata account. Do not infer a provider guarantee from a CID.
- **Blockchain Records**: Confirm chain state through the configured RPC and contract. Long-term reads depend on network/provider availability and application retrieval; no node or indexer availability guarantee is implied here.

## Health checks, logging and rollback

### Health checks

- Configure the backend liveness probe to request `GET /api/health/live`. It reports whether the process is responding.
- Configure the readiness probe to request `GET /api/health/ready`. It returns ready only when MongoDB is connected and its ping succeeds. Use readiness for traffic routing.
- These health endpoints do not verify Polygon, Pinata, or SMTP availability.
- Connect application logs and health checks to the hosting platform's monitoring service. Set alerts for readiness failures, repeated 5xx responses, authentication rejection spikes, blockchain/IPFS/SMTP provider errors, and backup failures.
- Responses include a server-generated `X-Request-ID`; include it in support tickets and log searches without logging authorization headers or request bodies.

### Logging

- Collect application and platform logs centrally. Alert on repeated startup failures, readiness failures, elevated 5xx responses, and worker restarts.
- Keep JWTs, passwords, OTPs, password-reset tokens, SMTP credentials, Pinata keys, signer keys, private documents, and full request bodies out of logs.
- Restrict log access and retention to the organization's operational policy.

### Rollback plan

1. Before release, confirm a recent MongoDB backup and test restoration using a separate disposable database.
2. Keep the prior backend and frontend build artifacts plus their matching environment configuration available for rollback.
3. Deploy to a limited audience first, then check liveness, readiness, authentication with an approved test account, and public verification using a test identifier.
4. If a check fails, route traffic back to the prior application artifacts and configuration. Preserve database records and on-chain writes; do not drop the database or replay destructive data changes.
5. Treat schema or data migrations as separate reviewed operations with a verified backup and an explicit rollback procedure.

### Incident response

1. Stop or limit certificate issuance through the approved operational control if signer, database, or application credentials may be compromised.
2. Preserve redacted application logs, audit events, provider receipts, and chain transaction references. Do not export private documents or credentials into incident tickets.
3. Rotate compromised credentials in the secret manager and provider consoles; coordinate JWT secret rotation with the session invalidation plan.
4. Reconcile pending certificate operations against authoritative database and chain state before retrying. Do not repeat a transaction solely because an HTTP request timed out.
5. Restore database snapshots only under DBA approval, into an isolated recovery target first. Document any production restore separately.

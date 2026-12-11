# Workspace Git preservation snapshot

Captured after the readiness work. Paths below are names only; file contents are unchanged by this inventory.

## Baseline

- Branch: `main`
- HEAD: `15d7bdb8c3ec0795f03942844e69447bee4e2483`
- Status counts recorded before edits: 114 modified, 2 deleted, 24 untracked paths, 0 staged.
- A per-path baseline inventory was not retained in the initial report, so only those original counts can be stated.

## Final state

- Branch: `main`
- HEAD: `15d7bdb8c3ec0795f03942844e69447bee4e2483`
- Counts: 116 modified, 2 deleted, 41 untracked, 0 staged.
- No files were committed. No prohibited Git operation was performed.

### Modified paths

- `.env.example`
- `.gitignore`
- `DEPLOYMENT_GUIDE.md`
- `README.md`
- `backend/config/BatchCertificateRegistryAbi.json`
- `backend/config/CredentialVerificationAbi.json`
- `backend/config/contractAddress.json`
- `backend/config/db.js`
- `backend/config/network.js`
- `backend/controllers/authController.js`
- `backend/controllers/batchController.js`
- `backend/controllers/certificateController.js`
- `backend/controllers/collegeController.js`
- `backend/controllers/courseController.js`
- `backend/controllers/departmentController.js`
- `backend/controllers/documentController.js`
- `backend/controllers/statsController.js`
- `backend/controllers/studentController.js`
- `backend/controllers/verifyController.js`
- `backend/middleware/authMiddleware.js`
- `backend/middleware/errorHandler.js`
- `backend/middleware/roleMiddleware.js`
- `backend/models/Batch.js`
- `backend/models/BatchAnchor.js`
- `backend/models/Certificate.js`
- `backend/models/College.js`
- `backend/models/Course.js`
- `backend/models/Document.js`
- `backend/models/Student.js`
- `backend/models/User.js`
- `backend/models/VerificationLog.js`
- `backend/package-lock.json`
- `backend/package.json`
- `backend/routes/authRoutes.js`
- `backend/routes/batchRoutes.js`
- `backend/routes/certificateRoutes.js`
- `backend/routes/collegeRoutes.js`
- `backend/routes/courseRoutes.js`
- `backend/routes/departmentRoutes.js`
- `backend/routes/documentRoutes.js`
- `backend/routes/statsRoutes.js`
- `backend/routes/studentRoutes.js`
- `backend/routes/verifyRoutes.js`
- `backend/scratch/test_e2e.js`
- `backend/scratch/test_hierarchy_workflow.js`
- `backend/scratch/test_real_auth.js`
- `backend/scratch/test_workflow.js`
- `backend/scripts/createAdmin.js`
- `backend/scripts/provisionStudentAccounts.js`
- `backend/seeds/tnCollegesSeed.js`
- `backend/server.js`
- `backend/services/blockchainService.js`
- `backend/services/emailService.js`
- `backend/services/ipfsService.js`
- `backend/services/merkleService.js`
- `backend/services/pdfService.js`
- `backend/services/qrService.js`
- `backend/services/studentAccountService.js`
- `blockchain/artifacts/contracts/BatchCertificateRegistry.sol/BatchCertificateRegistry.dbg.json`
- `blockchain/artifacts/contracts/BatchCertificateRegistry.sol/BatchCertificateRegistry.json`
- `blockchain/artifacts/contracts/CredentialVerification.sol/CredentialVerification.dbg.json`
- `blockchain/artifacts/contracts/CredentialVerification.sol/CredentialVerification.json`
- `blockchain/cache/solidity-files-cache.json`
- `blockchain/contracts/CredentialVerification.sol`
- `blockchain/hardhat.config.js`
- `blockchain/package-lock.json`
- `blockchain/package.json`
- `blockchain/test/CredentialVerification.test.js`
- `frontend/index.html`
- `frontend/package-lock.json`
- `frontend/package.json`
- `frontend/public/favicon.svg`
- `frontend/public/manifest.json`
- `frontend/src/App.jsx`
- `frontend/src/components/CascadingSelector.jsx`
- `frontend/src/components/Footer.jsx`
- `frontend/src/components/Navbar.jsx`
- `frontend/src/components/QRModal.jsx`
- `frontend/src/components/Sidebar.jsx`
- `frontend/src/components/StatusBadge.jsx`
- `frontend/src/components/ui/Badge.jsx`
- `frontend/src/components/ui/Button.jsx`
- `frontend/src/components/ui/Input.jsx`
- `frontend/src/components/ui/Modal.jsx`
- `frontend/src/components/ui/Select.jsx`
- `frontend/src/components/ui/Toast.jsx`
- `frontend/src/context/AuthContext.jsx`
- `frontend/src/contracts/BatchCertificateRegistryAbi.json`
- `frontend/src/contracts/CredentialVerificationAbi.json`
- `frontend/src/contracts/contractAddress.json`
- `frontend/src/index.css`
- `frontend/src/pages/AdminDashboard.jsx`
- `frontend/src/pages/AuditLogsPage.jsx`
- `frontend/src/pages/BatchManagementPage.jsx`
- `frontend/src/pages/BlockchainPage.jsx`
- `frontend/src/pages/CertificatesListPage.jsx`
- `frontend/src/pages/CollegesPage.jsx`
- `frontend/src/pages/CoursesPage.jsx`
- `frontend/src/pages/DepartmentsPage.jsx`
- `frontend/src/pages/EmployerVerify.jsx`
- `frontend/src/pages/ForgotPasswordPage.jsx`
- `frontend/src/pages/IssueCertificatePage.jsx`
- `frontend/src/pages/LandingPage.jsx`
- `frontend/src/pages/LoginPage.jsx`
- `frontend/src/pages/RegisterPage.jsx`
- `frontend/src/pages/ReportsPage.jsx`
- `frontend/src/pages/ResetPasswordPage.jsx`
- `frontend/src/pages/SettingsPage.jsx`
- `frontend/src/pages/SetupPasswordPage.jsx`
- `frontend/src/pages/StudentDashboard.jsx`
- `frontend/src/pages/StudentsPage.jsx`
- `frontend/src/pages/VerifyEmailPage.jsx`
- `frontend/src/services/api.js`
- `frontend/tailwind.config.js`
- `package-lock.json`
- `package.json`

### Deleted paths

- `blockchain/artifacts/build-info/bc383ec1d529d9dc375725e247b258a1.json`
- `blockchain/artifacts/build-info/e8dfe9c793c96d4b1d30554c96f62a1b.json`

### Untracked paths

- `backend/config/cors.js`
- `backend/config/security.js`
- `backend/models/PlatformSetting.js`
- `backend/routes/settingsRoutes.js`
- `backend/scripts/liveE2eServer.js`
- `backend/scripts/reconcileAuditIntents.js`
- `backend/services/auditService.js`
- `backend/services/certificateLifecycle.js`
- `backend/tests/database.integration.test.js`
- `backend/tests/day1Auth.test.js`
- `backend/tests/day2Security.test.js`
- `backend/tests/phase4c.test.js`
- `backend/tests/qrService.test.js`
- `backend/tests/support/mongoTestBinary.js`
- `backend/utils/collegeScope.js`
- `backend/utils/studentAccess.js`
- `backend/utils/verificationOtp.js`
- `blockchain/artifacts/build-info/407d44d1b3791e0713d1b0205bb1d3e6.json`
- `blockchain/scripts/deployE2eContracts.js`
- `docs/AUDIT_DURABILITY.md`
- `docs/DATABASE_INDEX_REVIEW.md`
- `docs/PRODUCTION_READINESS.md`
- `docs/UI_DESIGN_BLUEPRINT.md`
- `docs/WORKSPACE_GIT_SNAPSHOT.md`
- `frontend/.env.example`
- `frontend/e2e-live/liveBackend.spec.js`
- `frontend/e2e/day3.spec.js`
- `frontend/e2e/linkToken.spec.js`
- `frontend/e2e/support/apiMocks.js`
- `frontend/eslint.config.js`
- `frontend/playwright.config.js`
- `frontend/playwright.live.config.js`
- `frontend/scripts/run-live-e2e.cjs`
- `frontend/scripts/run-playwright.cjs`
- `frontend/src/context/ToastContext.jsx`
- `frontend/src/pages/CertificateDetailPage.jsx`
- `frontend/src/services/apiBase.js`
- `frontend/src/utils/linkToken.js`
- `frontend/tests/apiBase.test.js`
- `frontend/tests/linkToken.test.js`
- `frontend/vite.live.config.js`

### Staged paths

- None

## Incremental completion pass update (2026-12-09)

The inventory above records the earlier readiness pass. The current working tree at the end of the follow-up completion pass is still on `main` at HEAD `15d7bdb8c3ec0795f03942844e69447bee4e2483`, with 117 modified paths, 2 deleted paths, 47 untracked paths (expanded with `git status -uall`), and 0 staged paths. All changes already present at the start of this follow-up were preserved. No files were staged or committed.

The follow-up added one modified tracked path and two new regression/support files:

- Modified: `frontend/src/services/contractService.js`
- Added: `frontend/src/services/contractConfig.js`
- Added: `frontend/tests/contractService.test.js`

The expanded current inventory also includes six untracked paths that were already present in the workspace but were not listed in the earlier snapshot: `BLOCKCERT_COMPLETE_TECHNICAL_ASSESSMENT.md`, `REMAINING_WORK_AND_HOUR_ESTIMATE.md`, `backend/tests/invitationTokens.test.js`, and `backend/utils/oneTimeToken.js`, plus the two new frontend paths above. Temporary test output, build output, MongoDB cache, and isolated Hardhat artifact/cache directories were removed after verification.

## Implementation completion pass snapshot (2026-12-09)

At the start of this pass, branch and HEAD were still `main` and `15d7bdb8c3ec0795f03942844e69447bee4e2483`, with 117 modified, 2 deleted, 47 untracked, and 0 staged paths. At the end, counts were 117 modified, 2 deleted, 48 untracked, and 0 staged. The one additional untracked path is `BLOCKCERT_COMPLETE_IMPLEMENTATION_REPORT.md`; modifications were confined to already-dirty documentation and `.env.example` paths. No pre-existing dirty path was removed or staged, and HEAD did not change.

Backend integration and both Playwright suites used authenticated randomized loopback MongoDB databases; the integration harness checked names against `blockcert_db` and the configured application database. Solidity and frontend build/test outputs used isolated temporary directories. Temporary output directories were created outside the repository for this pass; no tracked frontend `dist` or blockchain artifacts/cache were overwritten. The root `.env` was not edited, and no request was made to its configured database URI.

## Final follow-up hardening snapshot (2026-12-09)

At the final check, the branch and HEAD remained `main` and `15d7bdb8c3ec0795f03942844e69447bee4e2483`. `git status --short --untracked-files=all` showed 119 modified tracked files, 2 deleted tracked files, 58 untracked files, and 0 staged files. The recorded start of this follow-up had 117 modified, 2 deleted, 48 untracked, and 0 staged; the net difference is two additional modified tracked paths and ten additional untracked files during the follow-up. No prior dirty path was staged, committed, or intentionally removed. The previously recorded user-owned dirty paths remain preserved.

`git diff --check` exited 0 with line-ending warnings only. Playwright output from the final reruns is under the ignored `frontend/node_modules/.cache/playwright-results` directory. NGINX is unavailable in the workspace, so its sample configuration remains source-reviewed but unexecuted. No Git history or HEAD change occurred.

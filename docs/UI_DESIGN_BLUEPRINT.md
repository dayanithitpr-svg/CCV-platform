# BlockCert UI/UX Design Blueprint

**Status:** Proposed documentation only
**Implementation status:** Not started
**Scope:** UI structure, role experiences, design system, flows and backend dependencies

> This document does not implement the redesign. It defines the target UI and architecture while preserving the existing React, Node.js, Express, MongoDB, Solidity and Tailwind stack unless a future implementation phase identifies a technical reason for change.

## 1. Executive Summary

BlockCert currently uses one shared administrator surface, one student dashboard and one public verification experience. It has real backend integration and reusable UI components, but it does not represent a complete role-separated SaaS product.

The target redesign is organized around:

1. Super Admin Portal
2. College Admin Portal
3. Department Portal
4. Student Portal
5. Public Certificate Verification Portal

Department Admin and Department Staff share the Department Portal but require separate permissions and menu visibility.

## Evidence Classification Note

This blueprint uses these evidence labels:

- `EXISTING` - a source implementation was inspected and confirmed.
- `PARTIAL` - some frontend or backend implementation exists, but required behavior is incomplete.
- `MISSING` - no implementation was found.
- `NOT VERIFIED` - source evidence is insufficient or runtime behavior was not safely testable.
- `PROPOSED` - a future design recommendation, not current implementation.

The presence of a frontend API wrapper or route name does not by itself confirm backend correctness.

---

# 2. Existing Frontend Inspection

## 2.1 Technology

**EXISTING**

- React 18
- Vite 5
- React Router DOM 6
- Tailwind CSS 3
- Lucide React
- Recharts
- QRCode.react
- ethers.js
- html2canvas and jsPDF

Evidence:

- [frontend/package.json](/F:/daya/ccv%20new/CCV-platform/frontend/package.json)
- [frontend/tailwind.config.js](/F:/daya/ccv%20new/CCV-platform/frontend/tailwind.config.js)

## 2.2 Application Entry and Routing

**EXISTING**

[App.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/App.jsx) defines:

- Public routes
- Authentication routes
- Shared administrator routes
- Student dashboard route
- Public certificate verification routes

It also defines two broad guards:

- `ProtectedAdminRoute`, which combines `admin`, `super_admin` and `college_admin`
- `ProtectedStudentRoute`, which accepts any authenticated non-admin user

This is not sufficient for the target role separation.

## 2.3 Shared Layout

**EXISTING**

- [Navbar.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/Navbar.jsx)
- [Sidebar.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/Sidebar.jsx)
- [AuthContext.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/context/AuthContext.jsx)
- [WalletContext.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/context/WalletContext.jsx)
- [Footer.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/Footer.jsx)

The Sidebar combines Super Admin, College Admin and legacy `admin` features in one menu. It does not provide Department navigation.

## 2.4 Reusable Components

**EXISTING**

- [Button.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Button.jsx)
- [Input.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Input.jsx)
- [Select.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Select.jsx)
- [SearchableSelect.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/SearchableSelect.jsx)
- [Table.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Table.jsx)
- [Modal.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Modal.jsx)
- [Pagination.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Pagination.jsx)
- [Badge.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Badge.jsx)
- [Card.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Card.jsx)
- [EmptyState.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/EmptyState.jsx)
- [Skeleton.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Skeleton.jsx)
- [Toast.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/components/ui/Toast.jsx)

These components are suitable for reuse after role-aware and accessibility standardization.

## 2.5 Existing Design Tokens

**EXISTING**

- Indigo brand palette
- Inter/Outfit sans-serif font stack
- Slate 50/900 main surfaces
- Rounded 2xl cards
- Small text-heavy tables
- Recharts dashboard visualizations

Evidence:

- [tailwind.config.js](/F:/daya/ccv%20new/CCV-platform/frontend/tailwind.config.js)
- [index.css](/F:/daya/ccv%20new/CCV-platform/frontend/src/index.css)

**PARTIAL**

Authentication, department, audit and settings pages use dark layouts. Other pages use light layouts. The visual language is recognizable but not a complete design system.

---

# 3. Current Route and Page Inventory

## 3.1 Public and Authentication

| Route | Existing Page | Classification |
|---|---|---|
| `/` | [LandingPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/LandingPage.jsx) | EXISTING |
| `/login` | [LoginPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/LoginPage.jsx) | EXISTING |
| `/register` | [RegisterPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/RegisterPage.jsx) | PARTIAL |
| `/verify-email` | [VerifyEmailPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/VerifyEmailPage.jsx) | PARTIAL |
| `/forgot-password` | [ForgotPasswordPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/ForgotPasswordPage.jsx) | EXISTING |
| `/reset-password` | [ResetPasswordPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/ResetPasswordPage.jsx) | EXISTING |
| `/setup-password` | [SetupPasswordPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/SetupPasswordPage.jsx) | EXISTING |
| `/verify` | [EmployerVerify.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/EmployerVerify.jsx) | EXISTING |
| `/verify/:certificateId` | [EmployerVerify.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/EmployerVerify.jsx) | EXISTING |

## 3.2 Existing Portals

| Route | Existing Page | Classification |
|---|---|---|
| `/admin/dashboard` | [AdminDashboard.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/AdminDashboard.jsx) | EXISTING |
| `/admin/colleges` | [CollegesPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/CollegesPage.jsx) | EXISTING |
| `/admin/departments` | [DepartmentsPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/DepartmentsPage.jsx) | EXISTING |
| `/admin/batches` | [BatchManagementPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/BatchManagementPage.jsx) | EXISTING |
| `/admin/students` | [StudentsPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/StudentsPage.jsx) | EXISTING |
| `/admin/courses` | [CoursesPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/CoursesPage.jsx) | PARTIAL |
| `/admin/issue` | [IssueCertificatePage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/IssueCertificatePage.jsx) | EXISTING |
| `/admin/certificates` | [CertificatesListPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/CertificatesListPage.jsx) | EXISTING |
| `/admin/reports` | [ReportsPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/ReportsPage.jsx) | PARTIAL |
| `/admin/audit-logs` | [AuditLogsPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/AuditLogsPage.jsx) | PARTIAL |
| `/admin/settings` | [SettingsPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/SettingsPage.jsx) | PARTIAL |
| `/admin/blockchain` | [BlockchainPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/BlockchainPage.jsx) | EXISTING |
| `/student/dashboard` | [StudentDashboard.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/StudentDashboard.jsx) | EXISTING |

---

# 4. Five-Portal Architecture

## 4.1 Portal 1: Super Admin

**Purpose:** Global platform administration.

### Proposed sidebar

```text
Super Admin
├── Dashboard
├── Colleges
│   ├── College Directory
│   ├── Pending Approvals
│   └── College Details
├── College Administrators
│   ├── Active Administrators
│   ├── Invitations
│   └── Access Status
├── User Management
├── Certificate Oversight
├── Blockchain Monitoring
├── System Activity
├── Security Monitoring
├── Reports
├── Notification Health
├── System Settings
└── Profile and Security
```

### Dashboard requirements

- Total colleges
- Active colleges
- Pending college approvals
- Active college administrators
- Total students
- Issued, pending and revoked certificates
- Recent global activity
- Network/contract health
- Security alerts

**Current API status:** NOT VERIFIED as global-dashboard-safe. `/api/dashboard/stats` is guarded only at route level and currently performs organization-wide counts and a recent-certificate query; the UI must not assume that Super Admin, College Admin or Department scopes are already implemented. Evidence: [statsRoutes.js](/F:/daya/ccv%20new/CCV-platform/backend/routes/statsRoutes.js) and [statsController.js](/F:/daya/ccv%20new/CCV-platform/backend/controllers/statsController.js).

**Existing data reuse, subject to scope verification:** college APIs, certificate APIs, batch APIs and blockchain stats. A separate global API is preferred for Super Admin.

**Future backend dependencies:** college approval state, global audit events, notification health and transaction recovery.

## 4.2 Portal 2: College Admin

**Purpose:** Manage one institution's academic operations.

### Proposed sidebar

```text
College Admin
├── Dashboard
├── College Profile
├── Departments
├── Department Users
├── Courses
├── Batches
├── Students
├── Affiliations
├── Certificate Requests
├── Certificate Registry
├── Certificate Issuance
├── Certificate Revocation
├── Reports
├── College Activity
├── Notification Status
└── College Settings
```

### College isolation

The frontend must display only the assigned college. It must never rely on hidden menus for enforcement.

**Dashboard isolation:** College Admin dashboard metrics must use a college-scoped API. The existing `/api/dashboard/stats` response includes organization-wide college, student and certificate counts, so it is not assumed safe for College Admin or Department users.

Existing backend support:

- Student college filtering
- Course/department/batch references
- College admin `collegeRef`

Future UI dependencies:

- College-scoped dashboard API
- Department user role model
- Affiliation approval API
- Certificate request API
- College notification status API

## 4.3 Portal 3: Department

**Purpose:** Department-level academic operations.

### Proposed sidebar

```text
Department
├── Dashboard
├── Department Profile
├── Department Users
├── Students
├── Courses
├── Batches
├── Certificate Requests
├── Certificate Records
├── Department Reports
├── Department Activity
└── Profile and Settings
```

### Department role split

| Capability | Department Admin | Department Staff |
|---|---|---|
| View students | Yes | Yes |
| Manage students | Yes | Limited or No |
| View courses | Yes | Yes |
| Manage courses | Yes | No |
| View batches | Yes | Yes |
| Manage batches | Yes | No |
| Prepare certificate requests | Yes | Yes |
| Approve certificate requests | Yes | No |
| View department reports | Yes | Yes, scoped |
| Manage department users | Yes | No |
| Modify department settings | Yes | No |

**PROPOSED:** `department_admin` and `department_staff` do not exist in the current [User.js](/F:/daya/ccv%20new/CCV-platform/backend/models/User.js) role enum. The permissions above are UI/design proposals and must not be represented as implemented authorization until backend support is added.

## 4.4 Portal 4: Student

**Purpose:** Student self-service.

### Proposed sidebar

```text
Student
├── Dashboard
├── My Profile
├── Affiliation Status
├── My Certificates
├── Certificate Details
├── Downloads
├── Verification Status
├── QR Codes
├── Notifications
├── Account Security
└── Password
```

Existing:

- Student certificate list API filtering
- Student profile in login response
- Public QR verification
- Certificate PDF URL

Missing:

- Affiliation status page
- Certificate request page
- Notification center
- Dedicated profile/security page
- Blockchain verification detail page

## 4.5 Portal 5: Public Verification

**Purpose:** Public certificate verification without login.

### Proposed pages

```text
Public
├── Landing
├── Certificate ID Search
├── QR Verification Entry
├── PDF Upload Verification
├── Verification Result
│   ├── Verified
│   ├── Revoked
│   ├── Invalid
│   ├── Verification Pending
│   └── Blockchain Unavailable
├── How Verification Works
└── Privacy and Help
```

Only approved public fields are shown:

- Certificate ID
- Public credential title
- Institution name
- Issue date
- Public verification status
- Public QR/download link
- Blockchain confirmation summary

The public page must not show:

- Register number
- Student email or phone
- Internal MongoDB IDs
- Private IPFS CID or private document URL
- Internal transaction debugging fields

Register numbers must also be omitted unless the institution has explicitly approved them for public disclosure. Public certificate links must not point to private document storage. Public verification UI must never display `VERIFIED` without confirmed hash/document, chain and/or institution evidence permitted by the verification policy.

Existing public verification:

- [EmployerVerify.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/EmployerVerify.jsx)
- [verifyRoutes.js](/F:/daya/ccv%20new/CCV-platform/backend/routes/verifyRoutes.js)
- [verifyController.js](/F:/daya/ccv%20new/CCV-platform/backend/controllers/verifyController.js)

---

# 5. Authentication UI Specification

## 5.1 Shared Authentication Shell

**PROPOSED**

- Separate centered authentication layout
- BlockCert brand at top
- Security reassurance
- Single-column card
- Responsive 1-column mobile layout
- Public verification link
- Portal-specific login title
- No public Super Admin or College Admin registration

## 5.2 Login

**EXISTING:** [LoginPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/LoginPage.jsx)

Required states:

- Default
- Loading
- Invalid credentials
- Email not verified
- Affiliation pending
- Account suspended
- Account blocked
- Session expired
- Success/redirect

Role redirects must be centralized after login:

- Super Admin -> `/super-admin/dashboard`
- College Admin -> `/college/dashboard`
- Department -> `/department/dashboard`
- Student -> `/student/dashboard`

## 5.3 Student Registration

**PARTIAL:** [RegisterPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/RegisterPage.jsx)

Existing fields:

- Name
- Email
- Password
- Confirm password

Proposed fields:

- Full name
- Student register number
- Email
- Password
- Confirm password
- College
- Department
- Course
- Terms and privacy acceptance

After submission:

- Display OTP verification step
- Display resend countdown
- Clearly explain that institutional approval follows email verification

OTP implementation is proposed only.

## 5.4 Email Verification

**PARTIAL:** [VerifyEmailPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/VerifyEmailPage.jsx)

The current implementation uses a verification link. The target UI will support a six-digit OTP screen, but OTP backend logic is not present.

Required states:

- OTP sent
- OTP entry
- Invalid OTP
- Expired OTP
- Resend cooldown
- Maximum attempts reached
- Email verified
- Affiliation pending

## 5.5 Invitation Acceptance

**PARTIAL:** [SetupPasswordPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/SetupPasswordPage.jsx)

Required information:

- Institution
- Invited role
- Inviting administrator
- Password requirements
- Invitation expiry

Required states:

- Valid invitation
- Expired
- Already accepted
- Revoked
- Password set
- Pending role approval

## 5.6 Forgot Password

**EXISTING:** [ForgotPasswordPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/ForgotPasswordPage.jsx)

UI should use a generic “If an account exists…” success response and no account enumeration.

## 5.7 Reset Password

**EXISTING:** [ResetPasswordPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/ResetPasswordPage.jsx)

Required states:

- Valid reset link
- Expired reset link
- Invalid reset link
- Password mismatch
- Password updated
- Existing sessions revoked

## 5.8 Account Pending and Suspended

**MISSING**

Proposed pages:

- Email verification required
- Institution affiliation pending
- College approval pending
- Account suspended
- Account blocked
- Session expired

## 5.9 Email and Notification Infrastructure Evidence

| Feature | Classification | Evidence / UI implication |
|---|---|---|
| SMTP email provider | EXISTING | [emailService.js](/F:/daya/ccv%20new/CCV-platform/backend/services/emailService.js) implements Nodemailer SMTP configuration and verification, invitation and password-reset templates. |
| OTP email | MISSING | No OTP challenge or OTP email implementation was found in the frontend or backend. |
| Email verification link | EXISTING | [authController.js](/F:/daya/ccv%20new/CCV-platform/backend/controllers/authController.js) and [VerifyEmailPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/VerifyEmailPage.jsx) implement the link-based flow. |
| College/Student invitation email | EXISTING | [emailService.js](/F:/daya/ccv%20new/CCV-platform/backend/services/emailService.js) and the account setup page provide setup/invitation links. |
| Certificate issuance email | MISSING | No issuance email call or template is present in the certificate confirmation workflow. |
| Certificate revocation email | MISSING | No revocation email call or template is present in the revocation workflow. |
| Notification centre | MISSING | No student-facing notification API or page exists. |
| Notification outbox | MISSING | No notification outbox model was found. |
| Background notification worker | MISSING | No worker implementation was found. |
| Retry policy | MISSING | No notification retry queue or scheduled retry was found. |
| Dead-letter handling | MISSING | No dead-letter model or status was found. |
| Duplicate notification prevention | NOT VERIFIED | No notification delivery identity or idempotency key was found. |

SMTP configuration alone does not confirm successful production delivery. Certificate notification status must remain independent from certificate lifecycle status.

---

# 6. Page-Level Specifications

## 6.1 Super Admin Dashboard

- **Classification:** PROPOSED
- **Purpose:** Platform-wide operational overview
- **Navigation:** Super Admin → Dashboard
- **Sections:**
  - Key metrics
  - College status
  - Certificate issuance trend
  - Pending approvals
  - Security alerts
  - Blockchain health
- **Backend:** `/api/dashboard/stats`, future global APIs
- **Actions:** Review colleges, view audit log, open blockchain monitor
- **Loading:** metric and chart skeletons
- **Empty:** no colleges, no activity
- **Error:** retry and API error banner
- **Mobile:** metric cards, collapsible charts and activity cards

## 6.2 College Management

- **Classification:** PARTIAL
- **Existing:** [CollegesPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/CollegesPage.jsx)
- **Purpose:** Create, approve and manage institutions
- **Navigation:** Super Admin → Colleges
- **Sections:** search, status filters, college cards/table, create college, college details
- **Backend:** college APIs
- **Actions:** create, view, approve, suspend
- **Loading:** table/card skeleton
- **Empty:** no affiliated colleges
- **Error:** inline alert and retry
- **Mobile:** cards instead of wide table

## 6.3 College Admin Management

- **Classification:** MISSING
- **Purpose:** Invite and manage College Admin accounts
- **Navigation:** Super Admin → College Administrators
- **Sections:** college selector, invitations, active admins, suspended admins
- **Backend:** existing college create-admin API plus invitation lifecycle APIs
- **Actions:** invite, resend, revoke, suspend
- **Loading:** invitation table skeleton
- **Empty:** no invitations/admins
- **Error:** provider or invitation delivery error
- **Mobile:** cards and expandable actions

## 6.4 Department Directory

- **Classification:** EXISTING
- **Existing:** [DepartmentsPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/DepartmentsPage.jsx)
- **Purpose:** View/manage college departments
- **Navigation:** College Admin → Departments
- **Sections:** department cards, college filter, search, create
- **Backend:** department APIs
- **Actions:** create, filter, open department
- **Loading:** grid skeleton
- **Empty:** no departments
- **Error:** inline status message
- **Mobile:** single-column cards

## 6.5 Department Dashboard

- **Classification:** MISSING
- **Purpose:** Department-level operations
- **Navigation:** Department → Dashboard
- **Sections:** students, batches, certificate requests, recent activity
- **Backend:** department-scoped APIs
- **Actions:** open requests, view reports
- **Loading/error/empty:** standardized design-system states
- **Mobile:** stacked cards

## 6.6 Department Profile

- **Classification:** MISSING
- **Purpose:** Department identity and academic summary
- **Navigation:** Department → Profile
- **Sections:** department details, head, contact, course count, student count
- **Backend:** department model data
- **Actions:** update department details by authorized role
- **Mobile:** stacked form sections

## 6.7 Department User Management

- **Classification:** MISSING
- **Purpose:** Invite Department Admin and Department Staff
- **Navigation:** Department or College Admin → Department Users
- **Sections:** invitation list, active users, role assignment
- **Backend:** future department invitation and affiliation APIs
- **Actions:** invite, resend, revoke, suspend

## 6.8 Course Catalog

- **Classification:** EXISTING
- **Existing:** [CoursesPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/CoursesPage.jsx)
- **Purpose:** Manage courses
- **Sections:** course table, search, create modal
- **Actions:** create, delete
- **Missing:** edit course, college/department filters and clear API errors
- **Mobile:** table-to-card conversion

## 6.9 Student Directory

- **Classification:** EXISTING
- **Existing:** [StudentsPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/StudentsPage.jsx)
- **Purpose:** Manage institutional students
- **Sections:** cascading filters, search, pagination, student profile, documents
- **Actions:** create, import, update, delete, upload document
- **Loading:** table skeleton
- **Empty:** no matching students
- **Error:** action and form errors
- **Mobile:** responsive cards and document drawers

## 6.10 Batch Management

- **Classification:** EXISTING
- **Existing:** [BatchManagementPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/BatchManagementPage.jsx)
- **Purpose:** Organize and Merkle-anchor certificate batches
- **Sections:** batch list, Merkle preview, blockchain anchor status
- **Actions:** create, generate root, anchor
- **Loading:** processing and anchoring indicators
- **Empty:** no batches
- **Error:** batch action alert
- **Mobile:** stack cards and transaction details

## 6.11 Certificate Request

- **Classification:** MISSING
- **Purpose:** Student or department requests for certificate issuance
- **Sections:** student, course, certificate type, supporting data, comments
- **Backend dependency:** new certificate request model and API
- **Actions:** submit, save draft, cancel
- **Mobile:** stepped form

## 6.12 Certificate Review

- **Classification:** MISSING
- **Purpose:** Department/College approval
- **Sections:** student identity, academic details, uploaded supporting files, verification history
- **Actions:** approve, reject, request correction
- **Lifecycle states:** DRAFT, PENDING_APPROVAL, APPROVED, REJECTED
- **UI separation:** these are lifecycle states, not public verification results
- **Mobile:** stacked review panel

## 6.13 Certificate Issuance

- **Classification:** PARTIAL
- **Existing:** [IssueCertificatePage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/IssueCertificatePage.jsx)
- **Purpose:** Prepare and anchor certificate
- **Sections:** hierarchy selector, student, certificate details, hash, PDF/QR, transaction status
- **Backend:** certificate prepare and confirm APIs
- **Actions:** prepare, issue, download, copy QR link
- **Loading:** issuance stepper
- **Empty:** no eligible students
- **Error:** clear chain/database error
- **Mobile:** vertical stepper and scrollable detail cards

**Certificate lifecycle proposal:** DRAFT -> PENDING_APPROVAL -> APPROVED -> PENDING_BLOCKCHAIN -> ISSUED. Additional states: REJECTED, FAILED, REVOKED, SUPERSEDED.

**Do not reconcile this proposal directly with [Certificate.js](/F:/daya/ccv%20new/CCV-platform/backend/models/Certificate.js) until the lifecycle mapping is explicitly designed.** The current model enum is `PENDING`, `VERIFIED` and `REVOKED`.

The UI must never show `ISSUED` before confirmed receipt and required contract-event verification.

## 6.14 Certificate Registry

- **Classification:** EXISTING
- **Existing:** [CertificatesListPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/CertificatesListPage.jsx)
- **Sections:** search, status filter, table, QR modal, revoke modal
- **Missing:** lifecycle timeline, notification status, receipt status, request origin
- **Mobile:** data cards with primary actions

## 6.15 Certificate Details

- **Classification:** PARTIAL
- **Purpose:** Complete certificate information
- **Sections:** identity, institution, credential, issuance, blockchain, PDF, QR, notification
- **Lifecycle states:** DRAFT, PENDING_APPROVAL, APPROVED, PENDING_BLOCKCHAIN, ISSUED, REJECTED, FAILED, REVOKED, SUPERSEDED
- **Public verification states are separate:** VERIFIED, INVALID, REVOKED, PENDING, BLOCKCHAIN_UNAVAILABLE
- **Actions:** download, verify, revoke, reissue/correct if authorized

## 6.16 Revocation

- **Classification:** EXISTING UI
- **Existing:** revocation modal in [CertificatesListPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/CertificatesListPage.jsx)
- **Purpose:** Confirm authorized revocation
- **Required sections:** reason, impact, transaction status, final result
- **Backend dependency:** confirmed receipt, contract event and notification outbox

## 6.17 Student Dashboard

- **Classification:** EXISTING
- **Existing:** [StudentDashboard.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/StudentDashboard.jsx)
- **Sections:** profile banner, institution, department, batch, certificates
- **Missing:** affiliation status, notification centre, security settings, request history
- **Mobile:** stack profile and certificate cards

## 6.18 Student Profile

- **Classification:** MISSING
- **Purpose:** Personal and academic profile
- **Sections:** identity, institution, department, course, batch, verification status
- **Actions:** update allowed fields, change password, view sessions

## 6.19 Notification Centre

- **Classification:** MISSING
- **Purpose:** Issuance, revocation, affiliation and security notifications
- **Sections:** unread count, notification list, delivery status
- **Backend:** future notification model/outbox

## 6.20 Public Landing

- **Classification:** EXISTING
- **Existing:** [LandingPage.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/LandingPage.jsx)
- **Purpose:** Public verification entry
- **Sections:** certificate ID search, upload option, verification explanation
- **Mobile:** stacked actions and shorter copy

## 6.21 Public Verification Result

- **Classification:** PARTIAL
- **Existing:** [EmployerVerify.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/pages/EmployerVerify.jsx)
- **Required states:**
  - Verified
  - Revoked
  - Invalid
  - Verification Pending
  - Blockchain Unavailable
  - Document Modified
  - Not Found
- **Public sections:** credential title, institution, issue date, verification status, blockchain summary
- **Not shown:** register number, email, phone, private CID or internal IDs

---

# 7. Shared Design System

## 7.1 Brand Direction

**PROPOSED**

- Primary: restrained blue, preserving the existing indigo identity
- Secondary: slate neutrals
- Success: emerald
- Warning: amber
- Error: rose
- Information: sky
- Academic verification accent: teal

Keep white/light surfaces as the default for data-heavy and public pages.

## 7.2 Colour Tokens

| Token | Recommended use |
|---|---|
| `--color-primary-600` | Primary actions |
| `--color-primary-700` | Hover |
| `--color-primary-50` | Selected backgrounds |
| `--color-neutral-950` | Authentication brand surface |
| `--color-neutral-900` | Sidebar |
| `--color-neutral-50` | Page background |
| `--color-success-600` | Verified/success |
| `--color-warning-600` | Pending |
| `--color-danger-600` | Error/revoked |
| `--color-info-600` | Informational |

## 7.3 Typography

- Font: existing Inter/Outfit stack
- Page title: 28–32px
- Section title: 18–20px
- Card title: 16px
- Body: 14px
- Table and metadata: 12–13px
- Labels: 12px semibold

## 7.4 Spacing

Use a consistent 4px base:

- 4, 8, 12, 16, 20, 24, 32, 40, 48

## 7.5 Radius and Shadow

- Radius: 8, 12, 16 and 20px
- Cards: 16px
- Modals: 20px
- Inputs/buttons: 10–12px
- Use restrained shadows:
  - card `0 1px 2px`
  - elevated modal `0 20px 50px`

## 7.6 Buttons

Existing variants can be standardized:

- Primary
- Secondary
- Outline
- Danger
- Ghost
- Link

Rules:

- Minimum height 40px
- Loading state with spinner and disabled button
- Destructive actions require confirmation
- Icon plus text for important actions

## 7.7 Forms

- Visible label above field
- Required marker
- Inline validation
- Accessible error descriptions
- 44px minimum mobile controls
- Confirm password and OTP fields
- Select or searchable select based on item count

## 7.8 Tables and Cards

- Desktop: semantic table
- Mobile: stacked cards or a controlled horizontal table
- Sticky table headers for long lists
- Persistent search and filters
- Last-action column
- Pagination

## 7.9 Status Badges

Use text plus color:

- Pending
- Under Review
- Approved
- Issued
- Revoked
- Rejected
- Failed Chain
- Superseded
- Email Delivered
- Notification Retrying
- Verification: Verified
- Verification: Invalid
- Verification: Revoked
- Verification: Pending
- Verification: Blockchain Unavailable

## 7.10 Sidebar

- Desktop width 248–264px
- Sticky below top navigation
- Role-specific navigation array
- Active route indicator
- Institution/role context card
- Mobile backdrop and drawer
- Bottom account/security area

## 7.11 Top Navigation

- Brand
- Page title or breadcrumb
- Mobile menu
- Certificate quick search
- Notifications
- Role/college context
- Account menu
- Logout

## 7.12 Breakpoints

| View | Width |
|---|---|
| Mobile | 320–639px |
| Tablet | 640–1023px |
| Desktop | 1024–1279px |
| Large desktop | 1280px+ |

Rules:

- Sidebar drawer below 768px
- Dashboard cards 1 column on mobile
- 2 columns on tablet
- 4 columns on large desktop
- Modals become full-width sheets on mobile
- Wide tables use cards or horizontal containment

## 7.13 Accessibility

- WCAG 2.2 AA baseline
- Visible keyboard focus
- Semantic headings
- Labels for all controls
- `aria-live` for errors, loading and success
- Icon-only controls require accessible names
- Modal focus trapping
- Keyboard-dismissable dropdowns and drawers
- Status text in addition to badge colour
- Respects reduced-motion preference
- Minimum touch target 44px

---

# 8. User Flow Diagrams

## 8.1 Super Admin Login

```text
Login
  -> Validate account
  -> Verify active Super Admin
  -> Load global context
  -> Super Admin Dashboard
```

Super Admin must not use public registration.

## 8.2 College Admin Login

```text
Invitation accepted
  -> Login
  -> Validate collegeRef
  -> Load college context
  -> College Dashboard
```

## 8.3 Department Login

```text
Department invitation accepted
  -> Login
  -> Validate collegeRef and departmentRef
  -> Load department context
  -> Department Dashboard
```

Department role UI is currently missing.

## 8.4 Student Login

```text
Login
  -> Check email verification
  -> Check affiliation approval
  -> Load studentRef
  -> Student Dashboard
```

## 8.5 Public Verification

```text
Visitor
  -> Enter Certificate ID or upload PDF
  -> Public verification request
  -> Match database and approved public fields
  -> Show verified/revoked/invalid/pending/unavailable
```

No login is required for the basic flow.

## 8.6 Student Registration

```text
Registration form
  -> Submit
  -> Send hashed OTP
  -> Enter OTP
  -> Email verified
  -> Submit institutional affiliation
  -> Affiliation pending
  -> College/department approval
  -> Account active
```

This is proposed. The current implementation uses email-link verification.

## 8.7 Certificate Issuance

```text
Authorized request
  -> Select student/course
  -> Validate data
  -> Prepare DRAFT/PENDING
  -> Approve under review
  -> Submit blockchain transaction
  -> PENDING_BLOCKCHAIN
  -> Confirm receipt and event
  -> ISSUED
  -> Queue issuance notification
```

The UI must not show “Issued” before confirmed receipt and event validation.

## 8.8 Certificate Revocation

```text
Authorized revoke action
  -> Confirm reason
  -> Submit blockchain revocation
  -> PENDING status
  -> Confirm receipt and event
  -> REVOKED
  -> Public verification result updates
  -> Queue revocation notification
```

---

# 9. Existing Versus Proposed Feature Comparison

| Feature | Existing | Proposed |
|---|---|---|
| Super Admin menu | Shared admin menu | Dedicated portal |
| College Admin menu | Shared admin menu | College-scoped menu |
| Department portal | Missing | Dedicated portal |
| Department Admin role | Missing | Add role |
| Department Staff role | Missing | Add role |
| Student dashboard | Existing | Redesigned |
| Public verification | Existing | More private-safe |
| Email verification | Link-based | OTP target |
| Affiliation approval | Missing | Separate approval state |
| Invitation acceptance | Existing | Redesigned |
| Refresh/session management | Missing | Proposed |
| Certificate request | Missing | Proposed |
| Certificate review | Missing | Proposed |
| Certificate lifecycle | PENDING/VERIFIED/REVOKED | Full lifecycle |
| Issuance email | Missing | Outbox-driven |
| Revocation email | Missing | Outbox-driven |
| Notification centre | Missing | Proposed |
| Notification retry | Missing | Proposed |

---

# 10. Backend Dependencies for UI Implementation

## Authentication

- OTP challenge model and endpoints
- Hashed OTP storage
- OTP resend cooldown
- Attempt count
- Account pending states
- Invitation lifecycle
- Affiliation approval model
- Refresh/session management
- Session revocation

## Authorization

- Department role enum
- Department reference on users
- College and department scope middleware
- Policy endpoint or permission payload
- Protected route metadata

## Certificate Lifecycle

- Request and approval models
- Expanded certificate status enum
- Receipt status
- Contract address and chain ID
- Contract event verification
- Reissue/superseded lifecycle

## Notifications

- NotificationOutbox model
- Background worker
- Retry/dead-letter state
- Certificate issuance/revocation templates
- Notification status API

## Public Verification

- Explicit public response DTO
- Public status policy
- Blockchain unavailable state
- Revoked/invalid/pending mappings

## Existing APIs That Can Be Reused

- `authApi`
- `collegeApi`
- `departmentApi`
- `studentApi`
- `courseApi`
- `certificateApi`
- `batchApi`
- `verifyApi`
- `documentApi`
- `dashboardApi`
- `settingsApi`

Evidence: [api.js](/F:/daya/ccv%20new/CCV-platform/frontend/src/services/api.js)

---

# Security and Architecture Constraints for UI Implementation

## Role-specific navigation

Navigation is only a presentation concern. It must not grant or infer authorization.

| Role | Scope | Backend authorization requirement |
|---|---|---|
| `super_admin` | Global | Super Admin role and protected global routes |
| `college_admin` | Assigned college | College role plus `collegeRef` ownership scope |
| `department_admin` | Assigned department, proposed | Proposed department role plus college/department scope |
| `department_staff` | Assigned department, proposed and limited | Proposed department role plus least-privilege scope |
| `student` | Assigned student record | Student role plus `studentRef` self-only scope |
| Public verifier | No authenticated role | Public allowlist and public response DTO only |

The existing [App.jsx](/F:/daya/ccv%20new/CCV-platform/frontend/src/App.jsx) broad guards combine `admin`, `super_admin` and `college_admin`. This is a security concern and must be replaced with exact role guards in a separate backend/security implementation phase.

The existing [User.js](/F:/daya/ccv%20new/CCV-platform/backend/models/User.js) role enum contains `admin`, `super_admin`, `college_admin` and `student`. `department_admin` and `department_staff` are therefore PROPOSED and not backend-supported until explicitly implemented.

## Tenant and ownership isolation

### Dashboard data scope

| Portal | Required scope | Current `/api/dashboard/stats` status |
|---|---|---|
| Super Admin | Global platform data | NOT VERIFIED; the current response may provide global counts, but a dedicated global dashboard contract should be verified before design handoff |
| College Admin | Assigned college only | NOT SAFE AS PRESENTED; controller counts and recent activity are organization-wide |
| Department | Assigned college and department only | NOT IMPLEMENTED; no department role or department-scoped dashboard API exists |
| Student | Assigned student only | Dashboard should use a student-safe certificate/profile API, not `/api/dashboard/stats` |

- Super Admin may use global dashboard and cross-college APIs.
- College Admin UI data must come from college-scoped APIs.
- Department UI data must come from department-scoped APIs.
- Student UI data must come from self-only APIs.
- Frontend route guards and hidden menu items do not replace controller, middleware and database ownership checks.
- `/api/dashboard/stats` requires authorization and scope verification before it is used for College Admin or Department dashboards. Route authorization alone does not prove college isolation.

## Lifecycle versus verification status

Certificate lifecycle and public verification result are separate concepts.

### Proposed lifecycle

- DRAFT
- PENDING_APPROVAL
- APPROVED
- PENDING_BLOCKCHAIN
- ISSUED
- REJECTED
- FAILED
- REVOKED
- SUPERSEDED

### Proposed public verification results

- VERIFIED
- INVALID
- REVOKED
- PENDING
- BLOCKCHAIN_UNAVAILABLE

These lists are UI concepts only. They must be reconciled with [Certificate.js](/F:/daya/ccv%20new/CCV-platform/backend/models/Certificate.js), which currently uses `PENDING`, `VERIFIED` and `REVOKED`, and with existing contract events before implementation.

## Blockchain confirmation state

- Never present ISSUED or VERIFIED before receipt and required event evidence.
- Store submitted, confirming and failed-chain states explicitly.
- Distinguish database issuance confirmation from live contract verification.
- Public verification should not claim blockchain confirmation if RPC or contract evidence is unavailable.

## Public verification privacy

- Use an allowlisted public response DTO.
- Never expose MongoDB IDs.
- Never expose private email or phone.
- Never expose private document URLs or IPFS metadata.
- Omit register numbers unless institution policy explicitly approves them.
- Separate public certificate links from private document storage.

## Notification delivery state

UI notification status is distinct from certificate lifecycle:

- NOT_REQUESTED
- QUEUED
- SENDING
- DELIVERED
- RETRYING
- FAILED

These states are proposed until an outbox and worker exist.

## Loading, empty and error state rules

- Loading: preserve page structure and show focused skeletons.
- Empty: explain the missing data and provide the appropriate safe action.
- Error: separate network, authorization and validation errors.
- Unauthorized: do not expose hidden cross-role data.
- Blockchain unavailable: show evidence unavailable rather than VERIFIED.
- Notification failure: do not imply certificate lifecycle failure.

---

# 11. UI Implementation Stages

## UI Implementation Stage 1: Design Foundation

1. Add shared design tokens
2. Normalize light/dark usage
3. Standardize AppShell, sidebar and top navigation
4. Define reusable status, table and form components
5. Add responsive and accessibility rules

## UI Implementation Stage 2: Role Routing

1. Add separate Super Admin routes
2. Add separate College Admin routes
3. Add Department routes
4. Retain public verification routes
5. Add exact role guards

## UI Implementation Stage 3: Authentication UI

1. Redesign login
2. Redesign registration
3. Add OTP page
4. Add pending-affiliation page
5. Add suspended/session-expired states
6. Redesign invitation and password setup

## UI Implementation Stage 4: Portal Dashboards

1. Super Admin dashboard
2. College dashboard
3. Department dashboard
4. Student dashboard
5. Public verification landing

## UI Implementation Stage 5: Operational Pages

1. College and department management
2. User and student management
3. Course and batch management
4. Certificate request/review/issuance
5. Revocation and notification status

## UI Implementation Stage 6: Certificate and Public Verification

1. Lifecycle stepper
2. Blockchain status page
3. Public safe-response UI
4. Invalid/pending/unavailable states
5. Public result sharing and QR

## UI Implementation Stage 7: Notifications

1. Notification centre
2. Issuance delivery status
3. Revocation delivery status
4. Retry/dead-letter status

## UI Implementation Stage 8: Validation

- Role routing tests
- Mobile layout tests
- Keyboard and screen-reader tests
- Empty/loading/error test fixtures
- Public privacy tests
- Certificate status test matrix
- Authentication state tests

---

# 12. Final Inspection Findings

## Existing UI Problems

- The administrator portal is over-generalized.
- Super Admin and College Admin share the same menu.
- Department roles do not exist.
- Authentication themes and dashboard themes are inconsistent.
- Registration is link-based rather than OTP-based.
- Account-affiliation states are missing.
- Certificate status transitions are incomplete.
- Wide tables and cards are not fully standardized.
- Loading/error/empty states vary by page.
- Accessibility details need centralization.

## Reusable Existing Components

The redesign should reuse:

- Navbar
- Sidebar as a role-configurable shell
- UI Button, Input, Select, Modal, Table, Pagination
- EmptyState and Skeleton components
- Badge and Card components
- Existing QR and certificate pages

## Proposed Major New Components

- `PortalLayout`
- `RoleSidebar`
- `OtpInput`
- `OtpCountdown`
- `AffiliationStatus`
- `AccountStatePage`
- `CertificateLifecycleStepper`
- `BlockchainStatusCard`
- `NotificationStatus`
- `PublicVerificationResult`
- `ReviewActionPanel`
- `ResponsiveTableCard`

---

# 13. Implementation Boundary

This document is planning-only.

No source code, backend API, database model, blockchain contract, package dependency or Git state was intentionally modified by this blueprint task.

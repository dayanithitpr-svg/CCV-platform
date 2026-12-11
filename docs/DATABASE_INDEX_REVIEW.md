# Production database index review

Assessment date: 2026-12-09. This is a source-based proposal only. No production database was connected, inspected, or changed. The `authsessions` rows and indexes support digest-backed, rotating browser refresh tokens.

## Safety and deployment policy

- `backend/config/db.js` disables Mongoose automatic collection and index creation. Production must keep `autoCreate` and `autoIndex` disabled.
- No migration, `syncIndexes()`, `createIndexes()`, or index build was run.
- Review the exact target database name and deployment before any DBA inspection. The existing `blockcert_db` must not be used for this review or for production rollout from this workspace.
- The model declarations below are not evidence that these indexes exist in MongoDB. A DBA must compare them with `getIndexes()` on the intended production deployment.

## Indexes declared by the current Mongoose schemas

Collection names below are the Mongoose collection names. A unique index can fail to build if existing rows contain duplicate or null values that violate the key; run duplicate checks against an isolated copy first. Every index increases storage and write cost.

| Collection | Declared index | Unique | Query supported | Write and duplicate risk |
|---|---|---:|---|---|
| `users` | `{ email: 1 }` | Yes | Login, registration duplicate check, account lookup | One extra index maintenance per account write. Check case-normalized duplicate emails first. |
| `colleges` | `{ collegeId: 1 }` | Yes | College identifier lookup | Rejects duplicate IDs; check historical duplicates. |
| `colleges` | `{ collegeCode: 1 }` | Yes | College code lookup | Rejects duplicate codes; check historical duplicates. |
| `colleges` | `{ collegeName: 1 }` | No | College list sort and name search | Extra write cost; names may repeat, so keep non-unique. |
| `colleges` | `{ state: 1 }`, `{ district: 1 }`, `{ university: 1 }` | No | College filters | Three additional write costs; assess selectivity and actual filter use before retaining each. |
| `departments` | `{ departmentId: 1 }` | Yes | Department identifier lookup | Check duplicates before building. |
| `courses` | `{ courseId: 1 }` | Yes | Course identifier lookup | Check duplicates before building. |
| `students` | `{ studentId: 1 }` | Yes | Student identifier lookup | Check duplicates before building. |
| `students` | `{ registerNumber: 1 }` | Yes | Register-number lookup and sorted student listing | Check duplicates after the application's normalization rules. |
| `students` | `{ academicRecordId: 1 }` | No, sparse | Optional academic-record identifier lookup | Sparse index skips missing values; confirm records with empty strings are handled as intended. |
| `certificates` | `{ certificateId: 1 }` | Yes | Issuance, public verification, and certificate lookup | Check duplicates before building. |
| `documents` | `{ certificateId: 1 }` | Yes | Document lookup by certificate | Check duplicates. The schema also says `index: true`; MongoDB should have one unique index for this key, not a second duplicate index. |
| `documents` | `{ student: 1 }`, `{ studentId: 1 }`, `{ college: 1 }`, `{ department: 1 }`, `{ course: 1 }`, `{ batch: 1 }` | No | Ownership, tenant, and academic-scope document lookups | Six index updates per document write; confirm each is used in production query plans. |
| `documents` | `{ sha256Hash: 1 }` | No | Uploaded-document integrity and hash lookup | Non-unique because identical document bytes may be legitimate; review selectivity. |
| `batches` | `{ batchId: 1 }` | Yes | Batch identifier lookup | Check duplicates before building. |
| `batchanchors` | `{ batchId: 1 }`, `{ merkleRoot: 1 }`, `{ transactionHash: 1 }` | No | Anchor lookup by batch, root, or transaction | Three index updates per anchor write; the batch history query also sorts by creation time. |
| `studentcryptographicrecords` | `{ studentId: 1 }` | Yes | One cryptographic record per student | Check duplicate student references before building. |
| `studentcryptographicrecords` | `{ batchId: 1 }`, `{ studentRecordHash: 1 }` | No | Batch membership and record-hash lookup | Two index updates per record write; confirm query frequency. |
| `platformsettings` | `{ key: 1 }` | Yes | Singleton platform settings lookup | Existing rows must have one unique key. |
| `authsessions` | `{ tokenHash: 1 }` | Yes | Single-use refresh-token lookup and replay detection | Hash-only opaque tokens; check existing duplicates before creating the collection/index. |
| `authsessions` | `{ expiresAt: 1 }` | No, TTL | Expired refresh-session cleanup | MongoDB TTL deletion is asynchronous; session expiry is also enforced in application queries. |
| `authsessions` | `{ user: 1, familyId: 1, revokedAt: 1 }` | No | User/family session revocation and inspection | Supports logout and refresh-reuse response; one index update per session write. |
| `verificationlogs` | MongoDB built-in `{ _id: 1 }` | Yes | Deterministic event lookup and append-only event identity | Built-in index exists on MongoDB collections; the application declares no additional index here. |

## Candidate indexes for DBA review

These are query-based candidates, not approved migrations. Confirm with `explain("executionStats")` against a representative disposable dataset and check index size/write load before approval.

| Collection | Candidate index | Unique | Query supported | Write impact and rollback |
|---|---|---:|---|---|
| `departments` | `{ college: 1, departmentName: 1 }` | No | College-scoped department listing sorted by name | One extra write index; drop only after verifying the listing plan no longer needs it. |
| `courses` | `{ college: 1, department: 1, courseName: 1 }` | No | College/department-scoped course listing sorted by name | One extra write index; verify actual query predicates and sort first. |
| `batchanchors` | `{ batchId: 1, createdAt: -1 }` | No | Batch anchor history sorted newest first | One extra write index; may replace the single-field batch index only after explain-based review. |
| `verificationlogs` | `{ eventType: 1, createdAt: -1 }` | No | Recent audit and verification event pages | One extra write index; do not add until production query plans show a scan or in-memory sort. |
| `verificationlogs` | `{ correlationId: 1, phase: 1 }` | No | Intent/outcome reconciliation by correlation ID and phase | Non-unique because verification rows can have null phase/correlation values; extra write and storage cost. |
| `verificationlogs` | `{ certificateId: 1, createdAt: -1 }` | No | Certificate verification history sorted newest first | One extra write index; confirm lookup volume and whether certificate IDs are often absent. |

## Required DBA verification and rollback

1. Approve a new production database name and confirm it is distinct from every protected or existing BlockCert database.
2. Connect with read-only DBA credentials and run `db.<collection>.getIndexes()` for each collection listed above. Save the output in the change ticket without exporting student data.
3. For each unique candidate, scan only keys and duplicate counts in the isolated deployment copy. Do not print personal records or credentials.
4. Compare the deployed index list with the approved set and inspect representative query plans. Record the expected build duration and write impact.
5. Apply only reviewed index changes in a maintenance window using the approved DBA identity. Production application startup must not build indexes.
6. Roll back by dropping only the specific approved index if it causes an operational issue. Removing a unique index also removes its uniqueness protection, so require a separate approval and keep application write controls in place.

No DBA approval, production index inspection, or index change was performed in this assessment.

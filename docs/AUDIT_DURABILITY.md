# Administrative audit durability

Administrative mutations that pass an authorized role check write an immutable
`INTENT` event before the controller runs. Before a JSON, send, or end response
is committed, the response gate appends a correlated `OUTCOME` event. If the
intent cannot be stored, the controller is not called. If the outcome cannot be
stored, the response is changed to HTTP 503 and does not acknowledge success.

The two rows share a server-generated correlation ID and carry the actor ID,
role, action, target, route, method, timestamps, and (for an outcome) status and
result. Request bodies, credentials, tokens, document contents, and client IP
addresses are excluded. An intent with no outcome is displayed as
“Outcome pending reconciliation”; it can mean the process stopped mid-request
or the operation's outcome write failed. Operators must compare that target
against its source record before deciding whether a retry is safe.

The application currently uses a generic `MONGODB_URI`. Development defaults to
a local standalone MongoDB, while the deployment guide describes Atlas, but a
URI alone does not prove that the connected deployment is a replica set or
sharded cluster. Before an audit insert, the app checks `hello` and requests
journal acknowledgement with a 5 second write timeout. Standalone servers use
`w: 1`; replica sets and mongos connections use `w: "majority"`. The app does
not assume multi-document transaction support. Intent/outcome records are
separate append-only inserts and do not make the business mutation and its
audit rows atomic.

Mongoose middleware blocks document saves after insertion and common query,
replacement, delete, and bulk mutation APIs. These are application-level
protections. Code with access to `Model.collection`, a native MongoDB client, or
database credentials can bypass them. Production immutability requires a
separate database role that can insert and read audit rows but cannot update or
delete them, plus operational controls over privileged database users. The
application does not create indexes or alter database roles automatically.
Each phase event uses a deterministic MongoDB `_id` derived from its
correlation ID and phase. MongoDB's built-in `_id` uniqueness makes repeated or
concurrent writes for the same phase idempotent without adding an index. This
does not make audit writes atomic with business mutations.

## Pending intent reconciliation

The operational command lists intents older than ten minutes by default. It does not assign an outcome during listing. A platform operator must compare the intent with authoritative business records and, when applicable, transaction or provider records before appending `SUCCESS` or `FAILURE` with a structured evidence reference. Free-text notes are rejected to reduce the chance of storing personal data or secrets. The command records the operator user ID, evidence reference, and reconciliation time. Repeating the same reconciliation is idempotent; conflicting evidence is reported for manual review.

Run a read-only listing from `backend` after confirming the intended environment:

```powershell
node scripts/reconcileAuditIntents.js --list --target-db <expected-db>
```

To append a reviewed result, first drain the application so no in-flight request can still produce an outcome, then run:

```powershell
node scripts/reconcileAuditIntents.js --correlation-id <uuid> --outcome SUCCESS --evidence-reference <ticket-or-record-ref> --operator-id <admin-user-object-id> --target-db <expected-db> --confirm-write --confirm-quiesced
```

Use `FAILURE` only when authoritative evidence confirms the mutation failed. The command will not infer a result from the intent, timestamps, or a missing business record. If evidence is inconclusive, leave the intent pending for investigation. The command verifies that `--target-db` matches the configured expected database and connected database; it never prints the connection URI. Reconciliation is an explicit operator write for an approved maintenance window. Do not run it against `blockcert_db` from a development or test environment.

## Deployment checklist

- Use a replica set or mongos deployment when majority acknowledgement is required. Standalone MongoDB provides single-node journal acknowledgement for these writes.
- Provision an application role that can `find` and `insert` documents in the `verificationlogs` collection and cannot `update` or `remove` them. Do not grant the application identity database-wide `readWrite` privileges, because they permit audit edits too. Grant required business collection privileges separately and review every deployed collection.
- Confirm the application identity cannot run `collMod`, create or drop the audit collection, or change database roles. Restrict administrator credentials and database role management.
- Verify the Mongoose collection name and effective privileges in a disposable deployment before applying the role to production. Role creation and verification require DBA/deployment access; this code does not perform either operation.
- Keep the reconciliation command disabled operationally until a maintenance process, authorized operator identity, and evidence review procedure are established.

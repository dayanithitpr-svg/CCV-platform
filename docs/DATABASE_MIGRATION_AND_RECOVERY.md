# BlockCert Database Migration and Recovery

This procedure applies only to a separately provisioned, explicitly verified database. It never targets `blockcert_db`.

## Configuration preflight

- Set `MONGODB_URI` to a valid MongoDB URI whose database path matches `MONGODB_EXPECTED_DB`.
- Set `MONGODB_EXPECTED_DB` to a non-protected database name.
- Do not set either value to `blockcert_db`.
- Configure `NODE_ENV=production` and `serverSelectionTimeoutMS` appropriate to the deployment.

## Migrations

Inspect pending migrations without writing:

```bash
npm run db:migrate:dry-run
```

Apply the reviewed migration registry explicitly:

```bash
npm run db:migrate
```

The migration runner refuses the protected database name, records versions in `schema_migrations`, and does not drop collections or documents.

## Backup and restore

Production backups require an approved DBA operation and a verified restore rehearsal in a new disposable database. The application cannot claim a backup or restore is successful until the DBA confirms the snapshot and the restore target passes application read checks. Restore rollback may require data reconciliation and cannot undo blockchain transactions.

## Access control

Use separate least-privilege identities for application reads/writes and migrations. Audit records should be insert/read-only in production; application and DBA privileges must deny ordinary updates and deletes. Perform database-level enforcement and backup restore evidence in the production DBA change process.

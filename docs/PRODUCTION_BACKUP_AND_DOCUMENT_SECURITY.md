# Production backup, restore and driver-document security

**Status: operational verification required.** Source review alone cannot prove deployed storage permissions, encryption-key custody, backup retention or restore capability. Do not upload real identity documents or launch production document collection until every applicable gate below has evidence.

## Driver-document controls

- Keep identity, licence, vehicle and selfie evidence in a private storage location; public bucket/container access must be disabled.
- API authorization must check both the caller's role and the specific driver/document ownership or owner-review permission on every read, write, delete and download.
- Never trust a client-supplied storage path, document owner ID, MIME type or filename. Generate object names server-side and validate file size, extension, MIME and file signature.
- Encrypt documents at rest with authenticated encryption. Keep encryption keys outside the database, source repository, mobile apps and logs; use separate keys per environment and a documented rotation/recovery process.
- Use short-lived, narrowly scoped signed download links only when necessary. Prefer streaming through the authenticated API. Do not return permanent public URLs.
- Audit document access and approval/rejection without recording document contents, signed URLs, access tokens or encryption keys.
- Apply malware scanning/quarantine before owner review where supported. Reject unsupported or malformed files.
- Test that passenger, unrelated driver and unauthorised support roles receive 403/404 and cannot infer whether another driver's document exists.
- Define retention and deletion triggers for rejected, expired, withdrawn and closed-account documents. Include backup expiry and legal-hold handling.

## Database backup and restore

Before any production/staging migration or launch:
1. Identify the database provider, project, region, backup mechanism, retention window, encryption and access roles.
2. Confirm a recent backup exists and record its timestamp, scope and restore point. Never paste credentials or backup URLs into GitHub or chat.
3. Restore the backup into an isolated, access-restricted temporary database. Do not restore over the live database as a test.
4. Verify schema, migration ledger, row counts for critical tables, RLS, grants, extensions, encrypted-document key availability and application connectivity.
5. Run a read-only application smoke test against the restored copy. Confirm the restored API can decrypt a synthetic test document using the correct environment key.
6. Record measured recovery time and recovery point; compare with owner-approved RTO/RPO.
7. Securely destroy the temporary restore and its credentials after evidence is recorded.

## Migration 0036–0039 stop conditions

Migrations 0036–0039 remain unapplied to live staging in the current project record. In particular, 0037 changes global default privileges for the migration role across schemas. Do not apply until the exact migration role, active schema/search_path, extensions, global and schema ACLs, pricing state and restore test are reviewed. Follow [the migration preflight](STAGING_DATABASE_MIGRATION_PREFLIGHT.md); CI on disposable PostgreSQL is not a substitute.

## Evidence required for sign-off

- [ ] Private bucket/container access policy exported and reviewed
- [ ] API authorization tests cover cross-user and cross-role document access
- [ ] Encryption-at-rest and key custody verified in deployed environment
- [ ] Signed URL expiry and scope tested, if used
- [ ] Document access audit and deletion/retention tested
- [ ] Backup schedule, retention, encryption and access roles recorded
- [ ] Isolated restore completed successfully and evidence retained securely
- [ ] RTO/RPO approved and recovery procedure assigned
- [ ] Post-restore API, RLS, grants and synthetic document decryption verified
- [ ] POPIA retention, data-subject request and breach-response procedures approved

Do not claim POPIA compliance based on this checklist. The owner must confirm lawful purposes, notices, retention, processor agreements, Information Officer responsibilities and applicable legal obligations with qualified South African privacy advice.

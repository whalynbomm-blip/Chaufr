# One-time Chaufr owner account bootstrap

Owner accounts are not publicly registerable. Create the first owner only after the staging database is provisioned and migrations have been applied.

## Procedure

1. Run this command from a trusted environment with the staging database connection available. Do not use a shared/public computer.
2. Set temporary environment variables only for the bootstrap process:
   - `ALLOW_OWNER_BOOTSTRAP=true`
   - `DATABASE_URL` (staging database connection)
   - `OWNER_BOOTSTRAP_EMAIL`
   - `OWNER_BOOTSTRAP_DISPLAY_NAME`
   - `OWNER_BOOTSTRAP_PASSWORD` (12–128 characters)
   - `DB_SSL=true` when required by the database host
3. From the repository root, run `npm --prefix services/api run bootstrap-owner`.
4. The script uses a PostgreSQL advisory lock, refuses to run unless explicitly enabled, and refuses if any owner account already exists.
5. Remove/unset all bootstrap variables immediately after the command. Do not put the password in GitHub, issue comments, screenshots, or ChatGPT. Prefer a secure terminal password manager and ensure shell history does not capture secrets.
6. Log in through the owner dashboard using the created account and confirm it is the intended owner. Configure MFA/strong account recovery before production.

The script only creates the first owner; it is not an owner password reset or account recovery tool. If an owner exists, stop and use a reviewed recovery procedure. Owner account creation marks the account active but does not itself prove email ownership; email verification/MFA must be completed before production access is approved.

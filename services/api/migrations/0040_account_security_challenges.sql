-- Single-use account verification and password recovery challenges.
-- Raw tokens are never persisted. A keyed HMAC digest is stored by the API.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS account_security_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','verify_phone','password_reset')),
  destination_hash CHAR(64) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  CHECK (expires_at > created_at),
  CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);
CREATE INDEX IF NOT EXISTS account_security_challenges_user_purpose
  ON account_security_challenges(user_id,purpose,created_at DESC);
CREATE INDEX IF NOT EXISTS account_security_challenges_expiry
  ON account_security_challenges(expires_at)
  WHERE consumed_at IS NULL;

-- This table contains credential-recovery metadata and must never be exposed
-- through Supabase's client-facing Data API. The backend uses its private DB role.
ALTER TABLE account_security_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE account_security_challenges FROM PUBLIC;
DO $$
DECLARE
  client_role TEXT;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE account_security_challenges FROM %I', client_role);
    END IF;
  END LOOP;
END
$$;

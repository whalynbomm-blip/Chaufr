-- Scheduled reminder delivery uses a lease so failed provider calls can be retried.
ALTER TABLE scheduled_rides
  ADD COLUMN IF NOT EXISTS reminder_claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reminder_attempt_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS scheduled_rides_reminder_claim_idx
  ON scheduled_rides(reminder_claimed_at, scheduled_for)
  WHERE status='scheduled' AND reminder_sent_at IS NULL;

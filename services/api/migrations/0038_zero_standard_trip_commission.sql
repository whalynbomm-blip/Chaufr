-- The approved ordinary-trip model is the R30 daily activation fee only.
-- Remove any previously saved percentage commission from owner-managed pricing.
-- Reward-ride commission is calculated separately in the trip workflow.
UPDATE platform_pricing_settings
SET config = jsonb_set(config, '{platformCommissionRate}', '0'::jsonb, true),
    version = version + 1,
    updated_at = now()
WHERE config->>'platformCommissionRate' IS DISTINCT FROM '0';

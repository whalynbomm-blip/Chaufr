import { createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from "node:crypto";
import { AuthError } from "./auth-service.mjs";

const minor = (amount) => Math.round(Number(amount) * 100);
const uuid = /^[0-9a-f-]{36}$/i;
const safeEqual = (a, b) => {
  const left = Buffer.from(String(a ?? ""));
  const right = Buffer.from(String(b ?? ""));
  return left.length === right.length && timingSafeEqual(left, right);
};

export function createPaystackService(pool, { secretKey = process.env.PAYSTACK_SECRET_KEY, webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET, enabled = String(process.env.CHAUFR_PAYMENTS_ENABLED ?? "false").toLowerCase() === "true", fetchImpl = fetch } = {}) {
  const configured = () => {
    if (!enabled) throw new AuthError("Chaufr payments are disabled until owner launch approval.", 503);
    if (!secretKey) throw new AuthError("Paystack is not configured. Contact Chaufr support.", 503);
  };
  const call = async (path, method = "GET", body) => {
    if (!secretKey) throw new AuthError("Paystack is not configured. Contact Chaufr support.", 503);
    // Bound provider latency so a stalled Paystack connection cannot occupy an
    // API request indefinitely. Ambiguous payout/refund outcomes remain in
    // processing and are resolved through the existing webhook/reconciliation flow.
    const response = await fetchImpl("https://api.paystack.co" + path, {
      method, headers: { authorization: "Bearer " + secretKey, "content-type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== true) throw new AuthError(data.message || "Payment provider request failed", 502);
    return data.data;
  };
  const payment = {
    async createCheckout(user, { purpose, tripId } = {}) {
      configured();
      if (!user || !["passenger", "driver"].includes(user.role)) throw new AuthError("Passenger or driver account required", 403);
      if (!["passenger_trip", "driver_activation"].includes(purpose)) throw new AuthError("Unsupported payment purpose");
      if ((purpose === "passenger_trip" && (user.role !== "passenger" || !uuid.test(tripId ?? ""))) ||
          (purpose === "driver_activation" && user.role !== "driver")) {
        throw new AuthError(purpose === "passenger_trip" ? "A valid passenger trip is required" : "Driver account required", 403);
      }

      // Session-level advisory lock serializes checkout creation across API
      // instances. Keep it until the provider reference and checkout URL are
      // persisted, so a second request reuses the same intent instead of
      // creating a second payable transaction.
      const lockKey = `payment-checkout:${user.id}:${purpose}:${purpose === "passenger_trip" ? tripId : "daily"}`;
      const client = await pool.connect();
      let lockAcquired = false;
      let destroyClient = false;
      try {
        await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [lockKey]);
        lockAcquired = true;

        let amount, activationId = null;
        if (purpose === "passenger_trip") {
          const trip = await client.query(
            "SELECT id, quoted_total, passenger_payable, status, payment_status FROM trips WHERE id=$1 AND passenger_user_id=$2",
            [tripId, user.id],
          );
          if (!trip.rowCount || ["cancelled","expired"].includes(trip.rows[0].status)) throw new AuthError("Trip cannot be paid", 409);
          if (["paid","refunded"].includes(trip.rows[0].payment_status)) throw new AuthError("Trip payment is already settled", 409);
          amount = Number(trip.rows[0].passenger_payable ?? trip.rows[0].quoted_total);
          if (!Number.isFinite(amount) || amount <= 0) throw new AuthError("This reward ride does not require a passenger payment", 409);
        } else {
          // Read the owner-managed activation fee from the database so every
          // API instance charges the same current amount, not a hardcoded R30.
          const pricing = await client.query(
            "SELECT config->>'dailyActivationFee' AS daily_activation_fee FROM platform_pricing_settings WHERE singleton=true",
          );
          const configuredFee = Number(pricing.rows[0]?.daily_activation_fee ?? 30);
          if (!Number.isFinite(configuredFee) || configuredFee < 0 || configuredFee > 1000) {
            throw new AuthError("The configured daily activation fee is invalid. Contact Chaufr support.", 503);
          }
          if (configuredFee <= 0) {
            throw new AuthError("No driver activation payment is due at the current pricing setting.", 409);
          }
          const result = await client.query(
            "INSERT INTO driver_daily_activations (driver_user_id, operating_date, amount, currency, status) " +
            "VALUES ($1, (now() AT TIME ZONE 'Africa/Johannesburg')::date, $2, 'ZAR', 'pending') " +
            "ON CONFLICT (driver_user_id, operating_date) DO UPDATE SET updated_at=now() " +
            "RETURNING id, amount, status",
            [user.id, configuredFee],
          );
          if (result.rows[0].status === "paid") throw new AuthError("Today's activation is already paid", 409);
          activationId = result.rows[0].id;
          amount = Number(result.rows[0].amount);
        }

        const userRow = await client.query("SELECT email FROM users WHERE id=$1", [user.id]);
        const email = userRow.rows[0]?.email;
        if (!email) throw new AuthError("Add an email address to your account before paying by card", 409);
        const amountMinor = minor(amount);
        if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new AuthError("Invalid payment amount");

        const existing = await client.query(
          "SELECT id,provider_reference,checkout_url,checkout_access_code,expires_at,amount_minor FROM payment_intents " +
          "WHERE user_id=$1 AND purpose=$2 AND COALESCE(trip_id,'00000000-0000-0000-0000-000000000000'::uuid)=COALESCE($3,'00000000-0000-0000-0000-000000000000'::uuid) " +
          "AND COALESCE(activation_id,'00000000-0000-0000-0000-000000000000'::uuid)=COALESCE($4,'00000000-0000-0000-0000-000000000000'::uuid) " +
          "AND status='pending' ORDER BY created_at DESC LIMIT 1",
          [user.id,purpose,purpose === "passenger_trip" ? tripId : null,activationId],
        );
        if (existing.rowCount) {
          const pending = existing.rows[0];
          if (pending.checkout_url && pending.expires_at && new Date(pending.expires_at).getTime() > Date.now()) {
            // A saved checkout keeps its original amount even if the owner
            // changes the daily fee after that checkout was initialized.
            return { intentId:pending.id,reference:pending.provider_reference,checkoutUrl:pending.checkout_url,accessCode:pending.checkout_access_code,amount:Number(pending.amount_minor)/100,currency:"ZAR" };
          }
          // Never ignore an expired pending intent: the provider may still report
          // a late successful payment. Reconciliation must settle or explicitly
          // void it before another payable intent can be created.
          throw new AuthError("A previous payment is unresolved or expired. Do not pay again; contact Chaufr support for reconciliation.", 409);
        }

        if (purpose === "driver_activation") {
          // No unresolved checkout exists, so this pending activation can safely
          // adopt the current owner-managed fee before a new intent is created.
          const refreshed = await client.query(
            "UPDATE driver_daily_activations SET amount=$2,updated_at=now() WHERE id=$1 AND status='pending' RETURNING amount",
            [activationId, amount],
          );
          if (!refreshed.rowCount) throw new AuthError("Today's driver activation is no longer payable. Refresh your activation status.", 409);
          amount = Number(refreshed.rows[0].amount);
        }

        const reference = "chf_" + randomBytes(18).toString("hex");
        const intent = await client.query(
          "INSERT INTO payment_intents (user_id,purpose,trip_id,activation_id,amount_minor,currency,provider,provider_reference) " +
          "VALUES ($1,$2,$3,$4,$5,'ZAR','paystack',$6) RETURNING id",
          [user.id, purpose, purpose === "passenger_trip" ? tripId : null, activationId, amountMinor, reference],
        );
        const checkout = await call("/transaction/initialize", "POST", {
          email, amount: amountMinor, currency: "ZAR", reference,
          callback_url: process.env.PAYSTACK_CALLBACK_URL || undefined,
          metadata: { chaufrIntentId: intent.rows[0].id, purpose, tripId: tripId || null, userId: user.id },
        });
        await client.query(
          "UPDATE payment_intents SET checkout_url=$2, checkout_access_code=$3, updated_at=now() WHERE id=$1",
          [intent.rows[0].id, checkout.authorization_url, checkout.access_code],
        );
        if (purpose === "passenger_trip") await client.query("UPDATE trips SET payment_status='pending' WHERE id=$1", [tripId]);
        return { intentId: intent.rows[0].id, reference, checkoutUrl: checkout.authorization_url, accessCode: checkout.access_code, amount, currency: "ZAR" };
      } finally {
        if (lockAcquired) {
          try {
            await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [lockKey]);
          } catch {
            // Never return a pooled connection that may still own a session lock.
            destroyClient = true;
          }
        }
        client.release(destroyClient);
      }
    },
    async handleWebhook(rawBody, signature) {
      // Keep verified inbound events available for reconciliation even after new payments are disabled.
      if (!secretKey) throw new AuthError("Paystack is not configured. Contact Chaufr support.", 503);
      if (!Buffer.isBuffer(rawBody) || !signature) throw new AuthError("Invalid payment webhook", 401);
      let signatureValid = false;
      if (signature.includes("t=") && signature.includes("v1=")) {
        if (!webhookSecret) throw new AuthError("Paystack webhook signing secret is not configured", 503);
        let timestamp = null;
        const signatures = [];
        for (const part of signature.split(",")) {
          const splitAt = part.indexOf("=");
          if (splitAt < 0) continue;
          const name = part.slice(0, splitAt).trim();
          const value = part.slice(splitAt + 1).trim();
          if (name === "t") timestamp = value;
          if (name === "v1") {
            const colon = value.indexOf(":");
            if (colon > 0) signatures.push(value.slice(colon + 1));
          }
        }
        const seconds = Number(timestamp);
        if (!Number.isSafeInteger(seconds) || Math.abs(Math.floor(Date.now() / 1000) - seconds) > 300) {
          throw new AuthError("Payment webhook timestamp is outside the allowed window", 401);
        }
        const expected = createHmac("sha512", webhookSecret).update(timestamp + ".").update(rawBody).digest("hex");
        signatureValid = signatures.some((candidate) => /^[0-9a-f]{128}$/.test(candidate) && safeEqual(expected, candidate));
      } else {
        const expected = createHmac("sha512", secretKey).update(rawBody).digest("hex");
        signatureValid = /^[0-9a-f]{128}$/.test(signature) && safeEqual(expected, signature);
      }
      if (!signatureValid) throw new AuthError("Invalid payment webhook signature", 401);
      let event;
      try { event = JSON.parse(rawBody.toString("utf8")); } catch { throw new AuthError("Invalid webhook payload", 400); }
      const data = event.data || {};
      const providerObjectId = String(data.id ?? data.reference ?? "");
      if (!providerObjectId) throw new AuthError("Webhook event reference missing", 400);
      // Include event type in the dedupe key: distinct lifecycle events for the same
      // provider object must not suppress one another.
      const eventId = String(event.event ?? "unknown") + ":" + providerObjectId;
      if (event.event === "charge.failed") {
        const reference = String(data.reference ?? "");
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const claimed = await client.query(
            "INSERT INTO payment_provider_events(provider,event_id,event_type) VALUES('paystack',$1,$2) " +
            "ON CONFLICT(provider,event_id) DO NOTHING RETURNING id",
            [eventId, event.event],
          );
          if (!claimed.rowCount) {
            await client.query("COMMIT");
            return { received: true, event: event.event, duplicate: true };
          }
          const failed = await client.query(
            "UPDATE payment_intents SET status='failed',updated_at=now() WHERE provider='paystack' AND provider_reference=$1 AND status='pending' RETURNING id,purpose,trip_id,activation_id",
            [reference],
          );
          if (failed.rowCount && failed.rows[0].purpose === "passenger_trip") {
            await client.query("UPDATE trips SET payment_status='failed' WHERE id=$1 AND payment_status='pending'", [failed.rows[0].trip_id]);
          }
          if (failed.rowCount && failed.rows[0].purpose === "driver_activation") {
            await client.query("UPDATE driver_daily_activations SET status='failed',updated_at=now() WHERE id=$1 AND status='pending'", [failed.rows[0].activation_id]);
          }
          await client.query("COMMIT");
        } catch (error) {
          try { await client.query("ROLLBACK"); } catch {}
          throw error;
        } finally { client.release(); }
        return { received: true, event: event.event };
      }
      if (event.event === "charge.success") {
        const verified = await call("/transaction/verify/" + encodeURIComponent(data.reference));
        if (verified.status !== "success" || verified.currency !== "ZAR") throw new AuthError("Payment has not been verified as successful", 409);
        const intentId = verified.metadata?.chaufrIntentId;
        if (!uuid.test(intentId ?? "")) throw new AuthError("Payment intent metadata is invalid", 409);
        const intent = await pool.query("SELECT id,amount_minor,user_id,purpose,trip_id,activation_id,status,provider_reference FROM payment_intents WHERE id=$1", [intentId]);
        if (!intent.rowCount) throw new AuthError("Verified payment intent does not exist", 409);
        const savedIntent = intent.rows[0];
        const metadataMatches =
          verified.metadata?.purpose === savedIntent.purpose &&
          String(verified.metadata?.userId ?? "") === String(savedIntent.user_id) &&
          (savedIntent.purpose === "passenger_trip"
            ? String(verified.metadata?.tripId ?? "") === String(savedIntent.trip_id)
            : verified.metadata?.tripId == null);
        if (Number(savedIntent.amount_minor) !== Number(verified.amount) ||
            savedIntent.provider_reference !== verified.reference || !metadataMatches) {
          throw new AuthError("Verified payment does not match Chaufr intent ownership and purpose", 409);
        }
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const claimedEvent = await client.query(
            "INSERT INTO payment_provider_events(provider,event_id,event_type,payment_intent_id) " +
            "VALUES('paystack',$1,$2,$3) ON CONFLICT(provider,event_id) DO NOTHING RETURNING id",
            [eventId, event.event, intentId],
          );
          if (!claimedEvent.rowCount) {
            await client.query("COMMIT");
            return { received: true, event: event.event, duplicate: true };
          }
          const locked = await client.query("SELECT * FROM payment_intents WHERE id=$1 FOR UPDATE", [intentId]);
          // Paystack verification is authoritative: a delayed success event may arrive after charge.failed.
          // Recover failed intents only after the verified transaction matches the stored intent.
          if (["pending", "failed"].includes(locked.rows[0].status)) {
            await client.query("UPDATE payment_intents SET status='paid',provider='paystack',provider_reference=$2,paid_at=now(),updated_at=now() WHERE id=$1", [intentId, verified.reference]);
            if (locked.rows[0].purpose === "passenger_trip") {
              const paidTrip = await client.query(
                "UPDATE trips SET payment_status='paid' WHERE id=$1 AND passenger_user_id=$2 RETURNING status",
                [locked.rows[0].trip_id, locked.rows[0].user_id],
              );
              if (paidTrip.rows[0]?.status === "cancelled") {
                await client.query(
                  "INSERT INTO payment_refunds(trip_id,payment_intent_id,passenger_user_id,amount_minor,reason,requested_by) " +
                  "VALUES($1,$2,$3,$4,'Late card payment received after passenger cancellation',$3) " +
                  "ON CONFLICT DO NOTHING",
                  [locked.rows[0].trip_id, intentId, locked.rows[0].user_id, locked.rows[0].amount_minor],
                );
              }
              await client.query(
                "INSERT INTO financial_ledger(trip_id,account_type,direction,amount_minor,source_reference) " +
                "SELECT id,'driver_earnings','credit',round(driver_earnings * 100)::bigint,'trip-earnings:' || id::text " +
                "FROM trips WHERE id=$1 AND status='completed' AND COALESCE(fare_snapshot->>'rewardRedemption','false') <> 'true' " +
                "ON CONFLICT(account_type,source_reference) DO NOTHING",
                [locked.rows[0].trip_id],
              );
              await client.query("INSERT INTO financial_ledger(payment_intent_id,trip_id,account_type,direction,amount_minor,source_reference) VALUES($1,$2,'passenger_payment','credit',$3,$4) ON CONFLICT DO NOTHING", [intentId, locked.rows[0].trip_id, verified.amount, "paystack:"+verified.reference]);
            } else {
              await client.query("UPDATE driver_daily_activations SET status='paid',payment_provider='paystack',provider_reference=$2,paid_at=now(),non_refundable_at=now(),updated_at=now() WHERE id=$1 AND driver_user_id=$3 AND status<>'paid'", [locked.rows[0].activation_id, verified.reference, locked.rows[0].user_id]);
              await client.query("INSERT INTO financial_ledger(payment_intent_id,account_type,direction,amount_minor,source_reference) VALUES($1,'driver_activation_revenue','credit',$2,$3) ON CONFLICT DO NOTHING", [intentId, verified.amount, "paystack:"+verified.reference]);
            }
          }
          await client.query("COMMIT");
        } catch (error) { await client.query("ROLLBACK"); throw error; }
        finally { client.release(); }
        return { received: true, event: event.event };
      }
      if (event.event?.startsWith("transfer.") || event.event?.startsWith("refund.")) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const claimed = await client.query(
            "INSERT INTO payment_provider_events(provider,event_id,event_type) VALUES('paystack',$1,$2) " +
            "ON CONFLICT(provider,event_id) DO NOTHING RETURNING id",
            [eventId, event.event],
          );
          if (!claimed.rowCount) {
            await client.query("COMMIT");
            return { received: true, event: event.event, duplicate: true };
          }
          if (event.event.startsWith("transfer.")) {
            const transferStatuses = { "transfer.success": "paid", "transfer.failed": "failed", "transfer.reversed": "reversed" };
            const status = transferStatuses[event.event];
            if (!status) {
              await client.query("COMMIT");
              return { received: true, event: event.event, ignored: true };
            }
            // Provider events can arrive late/out of order. Only a processing payout
            // can become paid/failed; only a paid payout can become reversed.
            const payout = await client.query(
              "UPDATE driver_payouts SET status=$1,provider_transfer_code=$2,updated_at=now() " +
              "WHERE provider_reference=$3 AND (status='processing' OR (status='paid' AND $1='reversed')) " +
              "RETURNING id,source_type,source_id,driver_user_id,amount_minor",
              [status, data.transfer_code ?? null, data.reference],
            );
            if (payout.rowCount && status === "paid") {
              await client.query(
                "INSERT INTO financial_ledger(account_type,direction,amount_minor,source_reference) VALUES('driver_earnings','debit',$1,$2) ON CONFLICT(account_type,source_reference) DO NOTHING",
                [payout.rows[0].amount_minor, "paystack-transfer:" + data.reference],
              );
            }
            if (payout.rowCount && status === "reversed") {
              const priorDebit = await client.query(
                "SELECT id FROM financial_ledger WHERE account_type='driver_earnings' AND direction='debit' AND source_reference=$1 LIMIT 1",
                ["paystack-transfer:" + data.reference],
              );
              if (priorDebit.rowCount) {
                await client.query(
                  "INSERT INTO financial_ledger(account_type,direction,amount_minor,source_reference) VALUES('driver_earnings','credit',$1,$2) ON CONFLICT(account_type,source_reference) DO NOTHING",
                  [payout.rows[0].amount_minor, "paystack-transfer-reversal:" + data.reference],
                );
              }
            }
            if (payout.rowCount && payout.rows[0].source_type === "reward_commission") {
              if (status === "paid") await client.query("UPDATE reward_driver_commission_requests SET status='paid',updated_at=now() WHERE id=$1 AND status='processing'", [payout.rows[0].source_id]);
              if (status === "failed" || status === "reversed") await client.query("UPDATE reward_driver_commission_requests SET status='approved',updated_at=now() WHERE id=$1 AND status='processing'", [payout.rows[0].source_id]);
            }
          } else {
            const refundStatuses = { "refund.processed": "processed", "refund.failed": "failed" };
            const status = refundStatuses[event.event];
            if (!status) {
              await client.query("COMMIT");
              return { received: true, event: event.event, ignored: true };
            }
            // Keep refund state and all corresponding accounting changes atomic.
            const refund = await client.query(
              "UPDATE payment_refunds SET status=$1,provider_refund_id=$2,updated_at=now() " +
              "WHERE provider_reference=$3 AND status='processing' RETURNING id,payment_intent_id,trip_id,amount_minor",
              [status, String(data.id ?? ""), data.reference],
            );
            if (refund.rowCount && status === "processed") {
              await client.query(
                "INSERT INTO financial_ledger(trip_id,account_type,direction,amount_minor,source_reference) " +
                "SELECT trip_id,'refund','debit',amount_minor,'paystack-refund:' || provider_reference FROM payment_refunds WHERE provider_reference=$1 " +
                "ON CONFLICT(account_type,source_reference) DO NOTHING",
                [data.reference],
              );
              await client.query("UPDATE payment_intents SET status='refunded',updated_at=now() WHERE id=$1", [refund.rows[0].payment_intent_id]);
              await client.query("UPDATE trips SET payment_status='refunded' WHERE id=$1", [refund.rows[0].trip_id]);
            }
          }
          await client.query("COMMIT");
        } catch (error) {
          try { await client.query("ROLLBACK"); } catch {}
          throw error;
        } finally { client.release(); }
        return { received: true, event: event.event };
      }
      await pool.query("INSERT INTO payment_provider_events(provider,event_id,event_type) VALUES('paystack',$1,$2) ON CONFLICT(provider,event_id) DO NOTHING", [eventId,event.event]);
      return { received: true, event: event.event };
    },
    async createRefundRequest(passenger, tripId, reason = "Passenger cancellation") {
      if (passenger?.role !== "passenger") throw new AuthError("Passenger account required", 403);
      if (!uuid.test(tripId ?? "")) throw new AuthError("Invalid trip ID");
      // Lock the trip while checking for an existing refund. This serializes
      // simultaneous requests for the same trip without blocking other trips.
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await client.query(
          "SELECT p.id AS intent_id,p.amount_minor FROM payment_intents p JOIN trips t ON t.id=p.trip_id " +
          "WHERE t.id=$1 AND t.passenger_user_id=$2 AND t.status IN ('cancelled','completed') AND p.status='paid' " +
          "ORDER BY p.created_at DESC LIMIT 1 FOR UPDATE OF t",
          [tripId, passenger.id],
        );
        if (!result.rowCount) {
          await client.query("COMMIT");
          return { refundRequested: false, reason: "No settled payment exists for this trip" };
        }
        const existing = await client.query(
          "SELECT id,status FROM payment_refunds WHERE trip_id=$1 AND status NOT IN ('rejected','failed') LIMIT 1",
          [tripId],
        );
        if (existing.rowCount) {
          await client.query("COMMIT");
          return { refundRequested: true, refundId: existing.rows[0].id, status: existing.rows[0].status };
        }
        const row = result.rows[0];
        const inserted = await client.query(
          "INSERT INTO payment_refunds(trip_id,payment_intent_id,passenger_user_id,amount_minor,reason,requested_by) " +
          "VALUES($1,$2,$3,$4,$5,$3) RETURNING id,status,amount_minor",
          [tripId, row.intent_id, passenger.id, row.amount_minor, String(reason).slice(0, 300)],
        );
        await client.query("COMMIT");
        return { refundRequested: true, refundId: inserted.rows[0].id, status: inserted.rows[0].status, amount: Number(inserted.rows[0].amount_minor) / 100 };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally {
        client.release();
      }
    },
    async requestRefund(owner, refundId) {
      configured();
      if (owner?.role !== "owner") throw new AuthError("Owner access required", 403);
      const reference = "chfr_" + randomBytes(16).toString("hex");
      // Claim the request before contacting Paystack. If the network times out after
      // Paystack accepts the refund, the row stays processing and cannot be submitted twice.
      const claimed = await pool.query(
        "UPDATE payment_refunds SET status='processing',provider_reference=$2,reviewed_by=$3,updated_at=now() " +
        "WHERE id=$1 AND status='requested' RETURNING id,trip_id,amount_minor,reason,payment_intent_id",
        [refundId, reference, owner.id],
      );
      if (!claimed.rowCount) throw new AuthError("Refund request not found or already processed", 404);
      const refund = claimed.rows[0];
      const payment = await pool.query("SELECT provider_reference FROM payment_intents WHERE id=$1", [refund.payment_intent_id]);
      if (!payment.rowCount || !payment.rows[0].provider_reference) {
        throw new AuthError("Original payment reference is unavailable; refund remains in reconciliation", 409);
      }
      const result = await call("/refund", "POST", {
        transaction: payment.rows[0].provider_reference, amount: Number(refund.amount_minor),
        currency: "ZAR", customer_note: refund.reason, merchant_note: "Chaufr trip refund " + refund.trip_id, reference,
      });
      await pool.query("UPDATE payment_refunds SET provider_refund_id=$2,updated_at=now() WHERE id=$1 AND provider_reference=$3",
        [refundId, String(result.id ?? ""), reference]);
      await pool.query("INSERT INTO audit_events(actor_user_id,action,resource_type,resource_id,details) VALUES($1,'refund.initiated','payment_refund',$2,$3::jsonb)",
        [owner.id, refundId, JSON.stringify({ amountMinor: Number(refund.amount_minor), provider: "paystack" })]);
      return { refundId, status: "processing", providerReference: reference };
    },
    async setPayoutAccount(driver, { accountNumber, accountHolderName, bankCode, bankName } = {}) {
      configured();
      if (driver?.role !== "driver") throw new AuthError("Driver account required", 403);
      const verifiedContact = await pool.query(
        "SELECT email_verified_at,phone_verified_at FROM users WHERE id=$1 AND status='active'",
        [driver.id],
      );
      if (!verifiedContact.rowCount || (!verifiedContact.rows[0].email_verified_at && !verifiedContact.rows[0].phone_verified_at)) {
        throw new AuthError("Verify your email address or phone number before adding or changing payout details", 403);
      }
      if (!/^\d{6,20}$/.test(accountNumber ?? "") || !/^\d{2,12}$/.test(bankCode ?? "") ||
          typeof bankName !== "string" || bankName.length > 100 ||
          typeof accountHolderName !== "string" || accountHolderName.trim().length < 3 || accountHolderName.length > 100) {
        throw new AuthError("Valid account holder name and South African bank details are required");
      }
      const key = Buffer.from(process.env.PAYOUT_DATA_ENCRYPTION_KEY || "", "base64");
      if (key.length !== 32) throw new AuthError("Payout data encryption is not configured", 503);
      // Paystack's ZA docs state that bank-account resolution is unavailable for South African accounts.
      // Create the recipient with the driver's supplied account-holder name, then require manual proof review.
      const recipient = await call("/transferrecipient", "POST", {
        type: "basa", name: accountHolderName.trim(), account_number: accountNumber, bank_code: bankCode, currency: "ZAR",
      });
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(accountNumber, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      await pool.query(
        "INSERT INTO driver_payout_accounts(driver_user_id,bank_code,bank_name,account_number_encrypted,account_name,paystack_recipient_code,status,verified_at) " +
        "VALUES($1,$2,$3,$4,$5,$6,'pending',NULL) ON CONFLICT(driver_user_id) DO UPDATE SET bank_code=EXCLUDED.bank_code,bank_name=EXCLUDED.bank_name,account_number_encrypted=EXCLUDED.account_number_encrypted,account_name=EXCLUDED.account_name,paystack_recipient_code=EXCLUDED.paystack_recipient_code,status='pending',verified_at=NULL,updated_at=now()",
        [driver.id, bankCode, bankName, Buffer.concat([iv,tag,encrypted]), accountHolderName.trim(), recipient.recipient_code],
      );
      await pool.query(
        "UPDATE driver_verification_documents SET status='rejected',review_note='Payout bank details changed. Upload new bank confirmation.',reviewer_user_id=NULL,reviewed_at=NULL " +
        "WHERE driver_user_id=$1 AND document_type='bank_confirmation' AND status='approved'",
        [driver.id],
      );
      return { status: "pending", accountName: accountHolderName.trim(), bankName, message: "Upload a bank confirmation letter or statement for owner verification." };
    },
    async payDriverEarnings(owner, tripId) {
      configured();
      if (owner?.role !== "owner") throw new AuthError("Owner access required", 403);
      if (!uuid.test(tripId ?? "")) throw new AuthError("Invalid trip ID");
      const client = await pool.connect();
      let row, amountMinor, reference;
      try {
        await client.query("BEGIN");
        const trip = await client.query(
          "SELECT t.id,t.driver_user_id,t.driver_earnings,t.fare_snapshot->>'rewardRedemption' AS reward_redemption,a.paystack_recipient_code " +
          "FROM trips t JOIN driver_payout_accounts a ON a.driver_user_id=t.driver_user_id AND a.status='verified' " +
          "WHERE t.id=$1 AND t.status='completed' AND t.payment_status='paid' FOR UPDATE OF t",
          [tripId],
        );
        if (!trip.rowCount || trip.rows[0].reward_redemption === "true") throw new AuthError("A completed, paid standard trip and verified driver bank account are required", 409);
        row = trip.rows[0];
        const existing = await client.query(
          "SELECT id,status FROM driver_payouts WHERE source_type='driver_earnings' AND source_id=$1 AND status IN ('processing','paid') LIMIT 1",
          [tripId],
        );
        if (existing.rowCount) throw new AuthError("This trip already has a pending or completed driver payout", 409);
        amountMinor = minor(row.driver_earnings);
        if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new AuthError("Trip has no payable driver earnings", 409);
        reference = "chaufd_" + randomBytes(16).toString("hex");
        await client.query(
          "INSERT INTO driver_payouts(driver_user_id,source_type,source_id,amount_minor,provider_reference,initiated_by,status) " +
          "VALUES($1,'driver_earnings',$2,$3,$4,$5,'processing')",
          [row.driver_user_id,tripId,amountMinor,reference,owner.id],
        );
        await client.query("COMMIT");
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
      try {
        const transfer = await call("/transfer","POST",{
          source:"balance",amount:amountMinor,recipient:row.paystack_recipient_code,
          reason:"Chaufr completed trip driver earnings",reference,
        });
        await pool.query("UPDATE driver_payouts SET status='processing',provider_transfer_code=$2,updated_at=now() WHERE provider_reference=$1",
          [reference,transfer.transfer_code]);
        return { tripId, amount: amountMinor/100, status:"processing", transferCode:transfer.transfer_code };
      } catch (error) {
        // A timeout or provider error can happen after Paystack accepted the transfer.
        // Keep the payout processing until a signed webhook or owner reconciliation
        // establishes its final state; never make the source payable again here.
        await pool.query("UPDATE driver_payouts SET status='processing',failure_reason=$2,updated_at=now() WHERE provider_reference=$1",
          [reference,String(error.message).slice(0,300)]);
        throw error;
      }
    },
    async payRewardCommission(owner, requestId) {
      configured();
      if (owner?.role !== "owner") throw new AuthError("Owner access required", 403);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const request = await client.query(
          "SELECT r.id,r.driver_user_id,r.amount,r.status,a.paystack_recipient_code FROM reward_driver_commission_requests r " +
          "JOIN driver_payout_accounts a ON a.driver_user_id=r.driver_user_id AND a.status='verified' WHERE r.id=$1 FOR UPDATE OF r",
          [requestId],
        );
        if (!request.rowCount || request.rows[0].status !== "approved") throw new AuthError("Approved payout and verified driver bank account required", 409);
        const item = request.rows[0];
        const amountMinor = minor(item.amount);
        const reference = "chaufp_" + randomBytes(16).toString("hex");
        await client.query("INSERT INTO driver_payouts(driver_user_id,source_type,source_id,amount_minor,provider_reference,initiated_by,status) VALUES($1,'reward_commission',$2,$3,$4,$5,'processing')",
          [item.driver_user_id, requestId, amountMinor, reference, owner.id]);
        await client.query("UPDATE reward_driver_commission_requests SET status='processing',updated_at=now() WHERE id=$1", [requestId]);
        await client.query("COMMIT");
        try {
          const transfer = await call("/transfer", "POST", { source: "balance", amount: amountMinor, recipient: item.paystack_recipient_code, reason: "Chaufr reward ride 50 percent payout", reference });
          await pool.query("UPDATE driver_payouts SET status='processing',provider_transfer_code=$2,updated_at=now() WHERE provider_reference=$1", [reference, transfer.transfer_code]);
          return { payoutId: requestId, status: "processing", transferCode: transfer.transfer_code };
        } catch (error) {
          // Do not reopen a commission request on an ambiguous provider response:
          // Paystack may have accepted the transfer even if the API call timed out.
          await pool.query("UPDATE driver_payouts SET status='processing',failure_reason=$2,updated_at=now() WHERE provider_reference=$1",
            [reference, String(error.message).slice(0,300)]);
          throw error;
        }
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally { client.release(); }
    },
  };
  return payment;
}

export function createDriverVerificationService(pool, { encryptionKey = process.env.DOCUMENT_ENCRYPTION_KEY, paymentsEnabled = process.env.CHAUFR_PAYMENTS_ENABLED === "true" } = {}) {
  const key = Buffer.from(encryptionKey || "", "base64");
  const configured = () => { if (key.length !== 32) throw new AuthError("Document encryption is not configured", 503); };
  return {
    async upload(driver, input = {}) {
      if (driver?.role !== "driver") throw new AuthError("Driver account required", 403);
      configured();
      // Collect only the approved initial checklist; defer ID/address/criminal-history data until legal basis and retention are signed off.
      const allowed = new Set(["drivers_licence","driver_selfie","vehicle_registration","vehicle_roadworthy","vehicle_operating_licence","bank_confirmation"]);
      const expiryRequired = new Set(["vehicle_roadworthy","vehicle_operating_licence"]);
      const expiryDate = input.expiryDate == null || input.expiryDate === "" ? null : String(input.expiryDate);
      const parsedExpiryDate = expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(expiryDate) ? new Date(expiryDate + "T00:00:00.000Z") : null;
      const validExpiryDate = parsedExpiryDate && !Number.isNaN(parsedExpiryDate.getTime()) && parsedExpiryDate.toISOString().slice(0, 10) === expiryDate;
      if (expiryDate && !validExpiryDate) throw new AuthError("Enter a valid calendar expiry date");
      if (expiryRequired.has(input.documentType) && !validExpiryDate) {
        throw new AuthError("Enter the expiry date for this document");
      }
      const types = { "image/jpeg":"jpg", "image/png":"png", "application/pdf":"pdf" };
      if (!allowed.has(input.documentType) || !types[input.mimeType] || typeof input.base64 !== "string") throw new AuthError("Unsupported document type or format");
      if (input.documentType === "bank_confirmation" && !paymentsEnabled) throw new AuthError("Bank confirmation uploads are disabled until Chaufr payments are activated", 403);
      const bytes = Buffer.from(input.base64, "base64");
      if (!bytes.length || bytes.length > 6 * 1024 * 1024 || bytes.toString("base64").replace(/=+$/,"") !== input.base64.replace(/=+$/,"")) throw new AuthError("Document must be a valid file no larger than 6 MB");
      const validSignature = input.mimeType === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : input.mimeType === "image/png" ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
        : bytes.subarray(0,5).toString("ascii") === "%PDF-";
      if (!validSignature) throw new AuthError("The uploaded file content does not match its declared file type");
      if (input.documentType === "driver_selfie" && !input.mimeType.startsWith("image/")) {
        throw new AuthError("A driver selfie must be uploaded as a JPG or PNG image");
      }
      const fileName = String(input.fileName || "document." + types[input.mimeType]).replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,100);
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
      const tag = cipher.getAuthTag();
      const requiresReapproval = ["drivers_licence","driver_selfie","vehicle_registration","vehicle_roadworthy","vehicle_operating_licence"].includes(input.documentType);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Use the same profile lock as owner review so a concurrent approval
        // cannot overwrite a new upload's in_review/offline state.
        const profile = await client.query(
          "SELECT user_id FROM driver_profiles WHERE user_id=$1 FOR UPDATE",
          [driver.id],
        );
        if (!profile.rowCount) throw new AuthError("Driver profile not found", 404);
        const result = await client.query(
          "INSERT INTO driver_verification_documents(driver_user_id,document_type,file_name,mime_type,file_size,encrypted_content,encryption_iv,encryption_tag,expiry_date) " +
          "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,document_type,file_name,mime_type,file_size,status,expiry_date,created_at",
          [driver.id,input.documentType,fileName,input.mimeType,bytes.length,encrypted,iv,tag,expiryDate],
        );
        if (requiresReapproval) {
          await client.query("UPDATE driver_profiles SET verification_status='in_review' WHERE user_id=$1 AND verification_status<>'suspended'", [driver.id]);
          await client.query("UPDATE driver_presence SET is_online=false,updated_at=now() WHERE driver_user_id=$1", [driver.id]);
        }
        if (input.documentType === "bank_confirmation") {
          await client.query(
            "UPDATE driver_payout_accounts SET status='pending',verified_at=NULL,updated_at=now() WHERE driver_user_id=$1",
            [driver.id],
          );
        }
        await client.query("COMMIT");
        return { document: result.rows[0] };
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch {}
        throw error;
      } finally {
        client.release();
      }
    },
    async listForDriver(driver) {
      if (driver?.role !== "driver") throw new AuthError("Driver account required", 403);
      const result = await pool.query("SELECT id,document_type,file_name,mime_type,file_size,status,review_note,expiry_date,created_at,reviewed_at FROM driver_verification_documents WHERE driver_user_id=$1 ORDER BY created_at DESC", [driver.id]);
      return { documents: result.rows };
    },
    async listForOwner(owner) {
      if (owner?.role !== "owner") throw new AuthError("Owner access required", 403);
      const result = await pool.query(
        "SELECT d.id,d.driver_user_id,u.display_name,d.document_type,d.file_name,d.mime_type,d.file_size,d.status,d.review_note,d.expiry_date,d.created_at " +
        "FROM driver_verification_documents d JOIN users u ON u.id=d.driver_user_id ORDER BY CASE d.status WHEN 'pending' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END,d.created_at ASC LIMIT 300",
      );
      return { documents: result.rows };
    },
    async readForOwner(owner, documentId) {
      if (owner?.role !== "owner") throw new AuthError("Owner access required", 403);
      configured();
      const result = await pool.query("SELECT * FROM driver_verification_documents WHERE id=$1", [documentId]);
      if (!result.rowCount) throw new AuthError("Document not found", 404);
      const d = result.rows[0];
      const iv = d.encryption_iv, tag = d.encryption_tag, ciphertext = d.encrypted_content;
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      const bytes = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      await pool.query("INSERT INTO audit_events(actor_user_id,action,resource_type,resource_id,details) VALUES($1,'driver.document.viewed','driver_document',$2,'{}'::jsonb)", [owner.id,documentId]);
      return { fileName:d.file_name,mimeType:d.mime_type,base64:bytes.toString("base64") };
    },
    async review(owner, documentId, status, note = "") {
      if (owner?.role !== "owner") throw new AuthError("Owner access required", 403);
      if (!["approved","rejected","in_review"].includes(status) || typeof note !== "string" || note.length > 500) throw new AuthError("Invalid document review");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const selected = await client.query(
          "SELECT driver_user_id,document_type FROM driver_verification_documents WHERE id=$1 FOR UPDATE",
          [documentId],
        );
        if (!selected.rowCount) throw new AuthError("Document not found",404);
        const driverId = selected.rows[0].driver_user_id;
        // Serialize document reviews against uploads: uploads move this same profile
        // to in_review after inserting, so a concurrent upload cannot be overwritten
        // by a stale approval decision.
        const profile = await client.query(
          "SELECT user_id FROM driver_profiles WHERE user_id=$1 FOR UPDATE",
          [driverId],
        );
        if (!profile.rowCount) throw new AuthError("Driver profile not found",404);
        await client.query(
          "UPDATE driver_verification_documents SET status=$1,reviewer_user_id=$2,review_note=$3,reviewed_at=now() WHERE id=$4",
          [status,owner.id,note,documentId],
        );
        const doc = { rows: selected.rows };
        if (doc.rows[0].document_type === "bank_confirmation") {
          const latestBankProof = await client.query(
            "SELECT id,status FROM driver_verification_documents WHERE driver_user_id=$1 AND document_type='bank_confirmation' ORDER BY created_at DESC,id DESC LIMIT 1",
            [driverId],
          );
          if (latestBankProof.rows[0]?.id === documentId) {
            await client.query(
              "UPDATE driver_payout_accounts SET status=$1,verified_at=CASE WHEN $1='verified' THEN now() ELSE NULL END,updated_at=now() WHERE driver_user_id=$2",
              [status === "approved" ? "verified" : status === "rejected" ? "rejected" : "pending", driverId],
            );
          }
        }
        const required = await client.query(
          "SELECT " +
          "(SELECT status FROM driver_verification_documents WHERE driver_user_id=$1 AND document_type='drivers_licence' ORDER BY created_at DESC,id DESC LIMIT 1) AS licence_status, " +
          "(SELECT status FROM driver_verification_documents WHERE driver_user_id=$1 AND document_type='driver_selfie' ORDER BY created_at DESC,id DESC LIMIT 1) AS selfie_status",
          [driverId]);
        if (required.rows[0].licence_status === "approved" && required.rows[0].selfie_status === "approved") {
          // Document approval must never clear an independent owner suspension.
          await client.query("UPDATE driver_profiles SET verification_status='verified' WHERE user_id=$1 AND verification_status<>'suspended'", [driverId]);
        } else {
          await client.query("UPDATE driver_profiles SET verification_status='in_review' WHERE user_id=$1 AND verification_status<>'suspended'", [driverId]);
          await client.query("UPDATE driver_presence SET is_online=false,updated_at=now() WHERE driver_user_id=$1", [driverId]);
        }
        await client.query("INSERT INTO audit_events(actor_user_id,action,resource_type,resource_id,details) VALUES($1,'driver.document.reviewed','driver_document',$2,$3::jsonb)",
          [owner.id,documentId,JSON.stringify({status,documentType:doc.rows[0].document_type,driverId,note})]);
        await client.query("COMMIT");
        return { documentId,status,driverId };
      } catch(error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
    },
  };
}

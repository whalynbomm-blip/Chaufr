package za.co.chaufr.driver

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

private const val MAX_CHAUFR_API_RESPONSE_BYTES = 1_048_576

private fun readBoundedApiResponse(connection: HttpURLConnection, status: Int): String {
    val input = if (status in 200..299) connection.inputStream else connection.errorStream ?: return ""
    val output = java.io.ByteArrayOutputStream()
    input.use { stream ->
        val buffer = ByteArray(8_192)
        var totalBytes = 0
        while (true) {
            val count = stream.read(buffer)
            if (count < 0) break
            if (count > MAX_CHAUFR_API_RESPONSE_BYTES - totalBytes) {
                throw IOException("Chaufr API response exceeded the size limit")
            }
            output.write(buffer, 0, count)
            totalBytes += count
        }
    }
    return String(output.toByteArray(), Charsets.UTF_8)
}

/** Calls the shared Chaufr API. Fare coefficients are never sent by the app. */
object ChaufrApi {
    suspend fun reportSafetyParticipant(baseUrl: String, token: String, tripId: String, reportedUserId: String, reasonCode: String, notes: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/safety/report",
            JSONObject().put("tripId", tripId).put("reportedUserId", reportedUserId)
                .put("reasonCode", reasonCode).put("notes", notes), token)

    suspend fun blockSafetyParticipant(baseUrl: String, token: String, tripId: String, blockedUserId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/safety/block",
            JSONObject().put("tripId", tripId).put("blockedUserId", blockedUserId), token)

    suspend fun triggerSafetySos(baseUrl: String, token: String, tripId: String, note: String = ""): JSONObject =
        requestJson(baseUrl, "POST", "/v1/safety/trips/$tripId/sos", JSONObject().put("note", note), token)

    suspend fun createTripShare(baseUrl: String, token: String, tripId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/safety/trips/$tripId/share", token = token)

    suspend fun trustedContacts(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/trusted-contacts", token = token)

    suspend fun addTrustedContact(baseUrl: String, token: String, name: String, phone: String, relationship: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trusted-contacts",
            JSONObject().put("contactName", name).put("phoneE164", phone).put("relationship", relationship), token)

    suspend fun deleteTrustedContact(baseUrl: String, token: String, id: String): JSONObject =
        requestJson(baseUrl, "DELETE", "/v1/driver/trusted-contacts/$id", token = token)

    suspend fun requestTrustedContactVerification(baseUrl: String, token: String, id: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/safety/trusted-contacts/$id/verify", token = token)

    suspend fun confirmTrustedContactVerification(baseUrl: String, token: String, id: String, code: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/safety/trusted-contacts/$id/confirm", JSONObject().put("code", code), token)

    suspend fun driverEarnings(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/earnings", token = token)

    suspend fun currentDriverTrip(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/trips/current", token = token)

    suspend fun markArrivedAtPickup(baseUrl: String, token: String, tripId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trips/$tripId/arrive", token = token)

    suspend fun cancelAcceptedTrip(baseUrl: String, token: String, tripId: String, reason: String = "driver_unavailable"): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trips/$tripId/cancel", JSONObject().put("reason", reason), token)

    suspend fun startTrip(baseUrl: String, token: String, tripId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trips/$tripId/start", token = token)

    suspend fun completeTrip(baseUrl: String, token: String, tripId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trips/$tripId/complete", token = token)

    suspend fun requestRewardCommission(baseUrl: String, token: String, tripId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trips/$tripId/reward-commission-request", token = token)

    suspend fun availableTrips(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/trips/available", token = token)

    suspend fun acceptTrip(baseUrl: String, token: String, tripId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trips/$tripId/accept", token = token)

    suspend fun declineTrip(baseUrl: String, token: String, tripId: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/trips/$tripId/decline", token = token)

    suspend fun driverProfile(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/profile", token = token)

    suspend fun driverAdvantageSettings(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/advantage-settings", token = token)

    suspend fun updateDriverAdvantageSettings(baseUrl: String, token: String, settings: JSONObject): JSONObject =
        requestJson(baseUrl, "PUT", "/v1/driver/advantage-settings", settings, token)

    suspend fun submitDriverVehicle(
        baseUrl: String, token: String, category: String, make: String, model: String,
        registration: String, licenceNumber: String, fuelConsumption: Double
    ): JSONObject = requestJson(
        baseUrl, "POST", "/v1/driver/vehicles",
        JSONObject()
            .put("category", category)
            .put("make", make)
            .put("model", model)
            .put("registration", registration)
            .put("licenceNumber", licenceNumber)
            .put("fuelConsumptionLitresPer100Km", fuelConsumption),
        token
    )

    suspend fun setDriverPresence(
        baseUrl: String, token: String, isOnline: Boolean,
        latitude: Double? = null, longitude: Double? = null, accuracyMeters: Double? = null
    ): JSONObject {
        val body = JSONObject().put("isOnline", isOnline)
        if (latitude != null && longitude != null) {
            body.put("latitude", latitude).put("longitude", longitude)
            if (accuracyMeters != null) body.put("accuracyMeters", accuracyMeters)
        }
        return requestJson(baseUrl, "PUT", "/v1/driver/presence", body, token)
    }


    suspend fun submitTripRating(baseUrl: String, token: String, tripId: String, score: Int, comment: String = ""): JSONObject =
        requestJson(baseUrl, "POST", "/v1/trips/$tripId/rating",
            JSONObject().put("score", score).put("comment", comment), token)

    suspend fun myRatings(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/me/ratings", token = token)

    suspend fun createSupportTicket(baseUrl: String, token: String, subject: String, message: String, category: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/support/tickets",
            JSONObject().put("subject", subject).put("message", message).put("category", category), token)

    suspend fun mySupportTickets(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/support/tickets", token = token)

    suspend fun registerPushDevice(baseUrl: String, token: String, fcmToken: String, deviceLabel: String): JSONObject =
        requestJson(
            baseUrl, "POST", "/v1/push-devices",
            JSONObject().put("fcmToken", fcmToken).put("platform", "android").put("deviceLabel", deviceLabel),
            token
        )

    suspend fun unregisterPushDevice(baseUrl: String, token: String, fcmToken: String): JSONObject =
        requestJson(
            baseUrl, "DELETE", "/v1/push-devices",
            JSONObject().put("fcmToken", fcmToken),
            token
        )

    suspend fun registerAccount(
        baseUrl: String, displayName: String, email: String, phone: String,
        password: String, role: String
    ): JSONObject = requestJson(
        baseUrl, "POST", "/v1/auth/register",
        JSONObject().put("displayName", displayName).put("email", email)
            .put("phone", phone).put("password", password).put("role", role)
    )

    suspend fun loginAccount(baseUrl: String, identifier: String, password: String): JSONObject =
        requestJson(
            baseUrl, "POST", "/v1/auth/login",
            JSONObject().put("identifier", identifier).put("password", password)
        )

    suspend fun currentAccount(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/auth/me", token = token).getJSONObject("user")

    suspend fun logoutAccount(baseUrl: String, token: String) {
        requestJson(baseUrl, "POST", "/v1/auth/logout", token = token)
    }

    suspend fun driverActivation(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/activation", token = token)

    suspend fun createActivationCheckout(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "POST", "/v1/payments/checkout",
            JSONObject().put("purpose", "driver_activation"), token)

    suspend fun setPayoutAccount(baseUrl: String, token: String, accountNumber: String, accountHolderName: String, bankCode: String, bankName: String): JSONObject =
        requestJson(baseUrl, "PUT", "/v1/driver/payout-account",
            JSONObject().put("accountNumber", accountNumber).put("accountHolderName", accountHolderName).put("bankCode", bankCode).put("bankName", bankName), token)

    suspend fun uploadVerificationDocument(baseUrl: String, token: String, documentType: String, fileName: String, mimeType: String, base64: String, expiryDate: String = ""): JSONObject =
        requestJson(baseUrl, "POST", "/v1/driver/verification-documents",
            JSONObject().put("documentType", documentType).put("fileName", fileName).put("mimeType", mimeType).put("base64", base64).put("expiryDate", expiryDate), token)

    suspend fun verificationDocuments(baseUrl: String, token: String): JSONObject =
        requestJson(baseUrl, "GET", "/v1/driver/verification-documents", token = token)

    private suspend fun requestJson(
        baseUrl: String, method: String, path: String,
        payload: JSONObject? = null, token: String? = null
    ): JSONObject = withContext(Dispatchers.IO) {
        require(baseUrl.startsWith("https://")) {
            "Configure a secure Chaufr API URL before using account services."
        }
        val connection = (URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 10000
            readTimeout = 10000
            setRequestProperty("Accept", "application/json")
            if (payload != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
        }
        try {
            if (payload != null) {
                connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val body = readBoundedApiResponse(connection, status)
            val result = if (body.isBlank()) JSONObject() else runCatching { JSONObject(body) }
                .getOrElse { JSONObject().put("error", "The Chaufr server returned an unreadable response (HTTP $status).") }
            if (status !in 200..299) {
                throw IllegalStateException(result.optString("error", "Chaufr account request failed (HTTP $status)"))
            }
            result
        } catch (error: UnknownHostException) {
            throw IllegalStateException("Cannot find the Chaufr server. Check the API URL and your internet connection.", error)
        } catch (error: SocketTimeoutException) {
            throw IllegalStateException("The Chaufr server took too long to respond. Please try again.", error)
        } catch (error: ConnectException) {
            throw IllegalStateException("Cannot connect to the Chaufr server right now. Please try again shortly.", error)
        } catch (error: IOException) {
            throw IllegalStateException("Network connection failed while contacting Chaufr. Check your internet connection and retry.", error)
        } finally {
            connection.disconnect()
        }
    }

    suspend fun requestFareQuote(
        baseUrl: String,
        distanceKm: Double,
        durationMinutes: Double,
        vehicleCategory: String
    ): JSONObject = withContext(Dispatchers.IO) {
        require(baseUrl.startsWith("https://")) {
            "Configure a secure Chaufr API URL before requesting live fares."
        }
        val connection = (URL(baseUrl.trimEnd('/') + "/v1/fare-quotes").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10000
            readTimeout = 10000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("Accept", "application/json")
        }
        try {
            val payload = JSONObject()
                .put("distanceKm", distanceKm)
                .put("durationMinutes", durationMinutes)
                .put("vehicleCategory", vehicleCategory)
            connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val body = readBoundedApiResponse(connection, status)
            if (status !in 200..299) throw IllegalStateException("Chaufr API request failed (HTTP $status)")
            JSONObject(body)
        } finally {
            connection.disconnect()
        }
    }
}

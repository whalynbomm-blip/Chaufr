package za.co.chaufr.driver

import android.location.Location
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import android.os.Bundle
import android.view.ViewGroup
import org.maplibre.android.MapLibre
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.MapView.OnDidFailLoadingMapListener
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.annotations.MarkerOptions
import org.maplibre.android.annotations.PolylineOptions
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.maplibre.android.geometry.LatLng
import org.json.JSONObject
import java.time.Instant
import java.time.Duration

@Composable
fun DriverLiveTripMap(trip: JSONObject) {
    val context = LocalContext.current
    val mapHasInternet = remember(context) { driverTripMapHasInternet(context) }
    val route = trip.optJSONObject("route") ?: JSONObject()
    val pickup = readDriverMapPoint(route.optJSONObject("pickup"))
    val destination = readDriverMapPoint(route.optJSONObject("destination"))
    val driverLocation = trip.optJSONObject("driverLocation")
    val driverPoint = readDriverMapPoint(driverLocation)
    val encoded = route.optString("encodedPolyline")
    val points = remember(encoded) { decodeDriverPolyline(encoded) }
    val status = trip.optString("status")
    val duration = trip.optDouble("durationMinutes", 0.0)
    val started = trip.optString("startedAt")
    val elapsed = if (started.isBlank()) 0.0 else try { Duration.between(Instant.parse(started), Instant.now()).seconds.coerceAtLeast(0) / 60.0 } catch (_: Exception) { 0.0 }
    val locationSeenAt = driverLocation?.optString("lastSeenAt").orEmpty()
    val locationAgeSeconds = if (locationSeenAt.isBlank()) null else try { Duration.between(Instant.parse(locationSeenAt), Instant.now()).seconds.coerceAtLeast(0) } catch (_: Exception) { null }
    val gpsRouteProgress = if (status == "in_progress" && driverPoint != null && locationAgeSeconds != null && locationAgeSeconds <= 30) calculateDriverRouteProgress(points, driverPoint) else null
    val gpsRemainingKm = gpsRouteProgress?.second
    val progress = if (status == "completed") 1f else gpsRouteProgress?.first ?: 0f
    val gpsEtaMinutes = if (gpsRemainingKm != null && trip.optDouble("distanceKm", 0.0) > 0 && duration > 0) {
        (gpsRemainingKm / (trip.optDouble("distanceKm") / duration)).toInt().coerceAtLeast(0)
    } else (duration - elapsed).coerceAtLeast(0.0).toInt()
    Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("LIVE NAVIGATION", color = Color(0xFF14243A), fontWeight = FontWeight.Bold)
            OpenMapLibreTripView(pickup, destination, driverPoint, points)
            Text("If map tiles are unavailable, use the pickup and destination details and follow road signs. Reconnect and try again.", color = Color(0xFF64748B))
            if (!mapHasInternet) Text("Map unavailable offline. Your pickup, destination and trip details remain visible; reconnect to load map tiles.", color = Color(0xFFB45309), fontWeight = FontWeight.SemiBold)

            Text(if (status == "accepted" || status == "driver_arriving") "Navigate to pickup" else "Navigate to destination", color = Color(0xFF14243A), fontWeight = FontWeight.SemiBold)
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth(), color = Color(0xFF2878F0))
            val liveTrafficEta = trip.optInt("liveRouteEtaMinutes", -1)
            val liveTrafficDistance = trip.optDouble("liveRouteRemainingKm", -1.0)
            Text(
                if (status == "in_progress") {
                    if (liveTrafficEta >= 0) "Live road-route estimate: ~${liveTrafficEta} min" +
                        if (liveTrafficDistance >= 0) " · ${String.format("%.1f", liveTrafficDistance)} km remaining" else ""
                    else if (gpsRemainingKm != null) "GPS route remaining: ${String.format("%.1f", gpsRemainingKm)} km · ETA ~${gpsEtaMinutes} min"
                    else "Live GPS route estimate unavailable. Planned route: ${duration.toInt()} min"
                } else "Planned route: ${duration.toInt()} min · ${String.format("%.1f", trip.optDouble("distanceKm"))} km",
                color = Color(0xFF64748B)
            )
            val accuracy = driverLocation?.optDouble("accuracyMeters", Double.NaN)
            Text(
                when {
                    locationAgeSeconds == null -> "GPS status: waiting for a fresh server location update."
                    locationAgeSeconds <= 30 -> "GPS status: updated ${locationAgeSeconds}s ago" + if (accuracy != null && accuracy.isFinite()) " · ±${accuracy.toInt()} m" else ""
                    else -> "GPS status: last update ${locationAgeSeconds}s ago · location may be stale"
                },
                color = if (locationAgeSeconds != null && locationAgeSeconds <= 30) Color(0xFF16865B) else Color(0xFFB45309)
            )
            Text("Progress uses the driver GPS position matched to the supplied road route. If fresh GPS or route geometry is unavailable, progress and live ETA are not estimated. Follow road signs and drive safely.", color = Color(0xFF64748B))
        }
    }
}

private fun decodeDriverPolyline(encoded: String): List<LatLng> {
    val points = mutableListOf<LatLng>()
    var index = 0
    var latitude = 0
    var longitude = 0
    fun readComponent(): Int? {
        var result = 0
        var shift = 0
        while (true) {
            if (index >= encoded.length || shift > 30) return null
            val byte = encoded[index++].code - 63
            if (byte !in 0..63) return null
            result = result or ((byte and 0x1f) shl shift)
            if (byte < 0x20) break
            shift += 5
        }
        return if ((result and 1) != 0) (result shr 1).inv() else result shr 1
    }
    while (index < encoded.length && points.size < 10000) {
        val latDelta = readComponent() ?: return emptyList()
        val lonDelta = readComponent() ?: return emptyList()
        latitude += latDelta
        longitude += lonDelta
        val lat = latitude / 1e5
        val lon = longitude / 1e5
        if (lat !in -90.0..90.0 || lon !in -180.0..180.0) return emptyList()
        points.add(LatLng(lat, lon))
    }
    return if (index == encoded.length) points else emptyList()
}


private fun readDriverMapPoint(value: JSONObject?): LatLng? {
    if (value == null) return null
    val latitude = value.optDouble("latitude", Double.NaN)
    val longitude = value.optDouble("longitude", Double.NaN)
    return if (latitude.isFinite() && latitude in -90.0..90.0 &&
        longitude.isFinite() && longitude in -180.0..180.0) LatLng(latitude, longitude) else null
}

private fun calculateDriverRouteProgress(points: List<LatLng>, current: LatLng): Pair<Float, Double>? {
    if (points.size < 2) return null
    fun metres(a: LatLng, b: LatLng): Double {
        val result = FloatArray(1)
        Location.distanceBetween(a.latitude, a.longitude, b.latitude, b.longitude, result)
        return result[0].toDouble()
    }
    val segmentLengths = points.zipWithNext { a, b -> metres(a, b) }
    val total = segmentLengths.sum()
    if (total <= 0.0) return null

    // Project GPS onto each route segment, rather than snapping to a route vertex.
    // This produces smoother progress on long or sparsely sampled route segments.
    val earthRadius = 6_371_000.0
    val referenceLatitude = Math.toRadians(current.latitude)
    fun projected(point: LatLng): Pair<Double, Double> {
        val x = Math.toRadians(point.longitude - current.longitude) * earthRadius * kotlin.math.cos(referenceLatitude)
        val y = Math.toRadians(point.latitude - current.latitude) * earthRadius
        return x to y
    }
    var bestDistance = Double.POSITIVE_INFINITY
    var bestTravelled = 0.0
    var distanceBeforeSegment = 0.0
    for (index in 0 until points.lastIndex) {
        val (ax, ay) = projected(points[index])
        val (bx, by) = projected(points[index + 1])
        val dx = bx - ax
        val dy = by - ay
        val lengthSquared = dx * dx + dy * dy
        val fraction = if (lengthSquared <= 0.0) 0.0 else
            (-(ax * dx + ay * dy) / lengthSquared).coerceIn(0.0, 1.0)
        val nearestX = ax + fraction * dx
        val nearestY = ay + fraction * dy
        val distance = kotlin.math.hypot(nearestX, nearestY)
        if (distance < bestDistance) {
            bestDistance = distance
            bestTravelled = distanceBeforeSegment + segmentLengths[index] * fraction
        }
        distanceBeforeSegment += segmentLengths[index]
    }
    // Do not report misleading progress if GPS is far away from the planned route.
    if (!bestDistance.isFinite() || bestDistance > 1_500.0) return null
    val remaining = (total - bestTravelled).coerceAtLeast(0.0)
    return ((bestTravelled / total).toFloat().coerceIn(0f, 0.99f)) to (remaining / 1000.0)
}

@Composable
private fun OpenMapLibreTripView(
    pickup: LatLng?,
    destination: LatLng?,
    movingPoint: LatLng?,
    routePoints: List<LatLng>
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var mapView by remember { mutableStateOf<MapView?>(null) }
    var mapFailureListener by remember { mutableStateOf<OnDidFailLoadingMapListener?>(null) }
    var liveMap by remember { mutableStateOf<MapLibreMap?>(null) }
    var mapError by remember { mutableStateOf("") }
    AndroidView(
        modifier = Modifier.fillMaxWidth().height(250.dp),
        factory = { ctx ->
            MapLibre.getInstance(ctx)
            MapView(ctx).also { view ->
                mapView = view
                view.onCreate(Bundle())
                OnDidFailLoadingMapListener { _ ->
                    mapError = "The live trip map could not load. Check your connection; trip details remain available."
                }.also { listener ->
                    mapFailureListener = listener
                    view.addOnDidFailLoadingMapListener(listener)
                }
                view.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                view.getMapAsync { map ->
                    map.setStyle("https://tiles.openfreemap.org/styles/liberty") {
                        liveMap = map
                    }
                }
            }
        },
        update = { }
    )
    LaunchedEffect(liveMap, pickup, destination, movingPoint, routePoints) {
        val map = liveMap ?: return@LaunchedEffect
        map.clear()
        pickup?.let { map.addMarker(MarkerOptions().position(it).title("Pickup")) }
        destination?.let { map.addMarker(MarkerOptions().position(it).title("Destination")) }
        movingPoint?.let { map.addMarker(MarkerOptions().position(it).title("Latest GPS location")) }
        if (routePoints.size > 1) map.addPolyline(PolylineOptions().addAll(routePoints).color(0xFF2878F0.toInt()).width(5f))
        val target = movingPoint ?: pickup ?: destination ?: routePoints.firstOrNull() ?: LatLng(-33.9249, 18.4241)
        map.cameraPosition = org.maplibre.android.camera.CameraPosition.Builder().target(target).zoom(13.0).build()
    }
    DisposableEffect(lifecycleOwner, mapView) {
        val view = mapView
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> view?.onStart()
                Lifecycle.Event.ON_RESUME -> view?.onResume()
                Lifecycle.Event.ON_PAUSE -> view?.onPause()
                Lifecycle.Event.ON_STOP -> view?.onStop()
                Lifecycle.Event.ON_DESTROY -> view?.onDestroy()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        val currentState = lifecycleOwner.lifecycle.currentState
        if (currentState.isAtLeast(Lifecycle.State.STARTED)) view?.onStart()
        if (currentState.isAtLeast(Lifecycle.State.RESUMED)) view?.onResume()
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            mapFailureListener?.let { listener -> view?.removeOnDidFailLoadingMapListener(listener) }
            mapFailureListener = null
            if (lifecycleOwner.lifecycle.currentState != Lifecycle.State.DESTROYED) {
                if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) view?.onPause()
                if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) view?.onStop()
                view?.onDestroy()
            }
        }
    }
    if (!mapHasInternet) {
        Text("No internet connection. The live map will appear when you reconnect.", color = Color(0xFFB3261E), fontWeight = FontWeight.SemiBold)
    }
    if (mapError.isNotBlank()) {
        Text(mapError, color = Color(0xFFB3261E), fontWeight = FontWeight.SemiBold)
    }
}

private fun driverTripMapHasInternet(context: Context): Boolean {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}

package za.co.chaufr.passenger

import android.location.Location
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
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
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView.OnDidFailLoadingMapListener
import org.maplibre.android.annotations.MarkerOptions
import org.maplibre.android.annotations.PolylineOptions
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.font.FontWeight
import org.maplibre.android.geometry.LatLng
import org.json.JSONObject
import java.time.Instant
import java.time.Duration

@Composable
fun PassengerLiveTripMap(snapshot: JSONObject) {
    val route = snapshot.optJSONObject("route") ?: JSONObject()
    val pickup = readPassengerMapPoint(route.optJSONObject("pickup"))
    val destination = readPassengerMapPoint(route.optJSONObject("destination"))
    val driver = snapshot.optJSONObject("driver")
    val location = driver?.optJSONObject("location")
    val driverPoint = location?.let {
        val latitude = it.optDouble("latitude", Double.NaN)
        val longitude = it.optDouble("longitude", Double.NaN)
        if (latitude.isFinite() && latitude in -90.0..90.0 && longitude.isFinite() && longitude in -180.0..180.0) LatLng(latitude, longitude) else null
    }
    val encoded = route.optString("encodedPolyline")
    val points = remember(encoded) { decodeTripPolyline(encoded) }
    val status = snapshot.optString("status")
    val context = LocalContext.current
    val mapHasInternet = remember(context) { tripMapHasInternet(context) }
    val duration = snapshot.optDouble("durationMinutes", 0.0)
    val started = snapshot.optString("startedAt")
    val elapsed = if (started.isBlank()) 0.0 else try { Duration.between(Instant.parse(started), Instant.now()).seconds.coerceAtLeast(0) / 60.0 } catch (_: Exception) { 0.0 }
    val remaining = (duration - elapsed).coerceAtLeast(0.0)
    val lastSeen = location?.optString("lastSeenAt").orEmpty()
    val ageSeconds = if (lastSeen.isBlank()) null else try { Duration.between(Instant.parse(lastSeen), Instant.now()).seconds.coerceAtLeast(0) } catch (_: Exception) { null }
    val gpsRouteProgress = if (status == "in_progress" && driverPoint != null && ageSeconds != null && ageSeconds <= 30) calculateRouteProgress(points, driverPoint) else null
    val gpsRemainingKm = gpsRouteProgress?.second
    val gpsProgress = gpsRouteProgress?.first
    val progress = if (status == "completed") 1f else gpsProgress ?: 0f
    val gpsEtaMinutes = if (gpsRemainingKm != null && snapshot.optDouble("distanceKm", 0.0) > 0 && duration > 0) {
        (gpsRemainingKm / (snapshot.optDouble("distanceKm") / duration)).toInt().coerceAtLeast(0)
    } else remaining.toInt()
    Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("LIVE TRIP MAP", color = Color(0xFF14243A), fontWeight = FontWeight.Bold)
            OpenMapLibreTripView(pickup, destination, driverPoint, points)
            Text("If map tiles are unavailable, your trip status and route estimate remain available. Reconnect and try again.", color = Color(0xFF64748B))
            if (mapError.isNotBlank()) Text(mapError, color = Color(0xFFB42318))
            if (!mapHasInternet) Text("Map unavailable offline. Your trip details and last known driver location remain available; reconnect to load map tiles.", color = Color(0xFFB45309), fontWeight = FontWeight.SemiBold)

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Estimated trip progress", color = Color(0xFF64748B), fontWeight = FontWeight.Medium)
                Text(if (status == "in_progress") "In progress" else status.replace("_", " ").replaceFirstChar { it.uppercase() }, color = Color(0xFF14243A), fontWeight = FontWeight.Bold)
            }
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth(), color = Color(0xFF2878F0))
            val liveTrafficEta = snapshot.optInt("liveRouteEtaMinutes", -1)
            val liveTrafficDistance = snapshot.optDouble("liveRouteRemainingKm", -1.0)
            Text(
                if (status == "in_progress") {
                    if (liveTrafficEta >= 0) "Live road-route estimate: ~${liveTrafficEta} min" +
                        if (liveTrafficDistance >= 0) " · ${String.format("%.1f", liveTrafficDistance)} km remaining" else ""
                    else if (gpsRemainingKm != null) "GPS route remaining: ${String.format("%.1f", gpsRemainingKm)} km · ETA ~${gpsEtaMinutes} min"
                    else "Live GPS route estimate unavailable. Planned route: ${duration.toInt()} min"
                } else "Route estimate: ${duration.toInt()} min",
                color = Color(0xFF14243A), fontWeight = FontWeight.SemiBold
            )
            val accuracy = location?.optDouble("accuracyMeters", Double.NaN)
            Text(
                when {
                    ageSeconds == null -> "Driver GPS: waiting for a fresh location update."
                    ageSeconds <= 30 -> "Driver GPS updated ${ageSeconds}s ago" + if (accuracy != null && accuracy.isFinite()) " · accuracy ±${accuracy.toInt()} m" else ""
                    else -> "Driver GPS is ${ageSeconds}s old. The displayed position may be stale."
                },
                color = if (ageSeconds != null && ageSeconds <= 30) Color(0xFF16865B) else Color(0xFFB45309)
            )
            Text("Progress uses the driver's GPS position matched to the supplied road route. If fresh GPS or route geometry is unavailable, progress and live ETA are not estimated.", color = Color(0xFF64748B))
        }
    }
}

private fun readPassengerMapPoint(value: JSONObject?): LatLng? {
    if (value == null) return null
    val latitude = value.optDouble("latitude", Double.NaN)
    val longitude = value.optDouble("longitude", Double.NaN)
    return if (latitude.isFinite() && latitude in -90.0..90.0 &&
        longitude.isFinite() && longitude in -180.0..180.0) LatLng(latitude, longitude) else null
}

private fun decodeTripPolyline(encoded: String): List<LatLng> {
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
        val latitudeDelta = readComponent() ?: return emptyList()
        val longitudeDelta = readComponent() ?: return emptyList()
        latitude += latitudeDelta
        longitude += longitudeDelta
        val lat = latitude / 1e5
        val lon = longitude / 1e5
        if (lat !in -90.0..90.0 || lon !in -180.0..180.0) return emptyList()
        points.add(LatLng(lat, lon))
    }
    return if (index == encoded.length) points else emptyList()
}


private fun calculateRouteProgress(points: List<LatLng>, current: LatLng): Pair<Float, Double>? {
    if (points.size < 2) return null
    fun metres(a: LatLng, b: LatLng): Double {
        val result = FloatArray(1)
        Location.distanceBetween(a.latitude, a.longitude, b.latitude, b.longitude, result)
        return result[0].toDouble()
    }
    val segmentLengths = points.zipWithNext { a, b -> metres(a, b) }
    val total = segmentLengths.sum()
    if (total <= 0.0) return null

    // Project the current GPS point onto each route segment for smooth progress.
    // A point too far from the planned route is treated as unavailable, not guessed.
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
        movingPoint?.let { map.addMarker(MarkerOptions().position(it).title("Latest driver GPS location")) }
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
}

private fun tripMapHasInternet(context: Context): Boolean {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
}

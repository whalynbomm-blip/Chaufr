package za.co.chaufr.driver

import android.location.Location
import android.Manifest
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.content.pm.PackageManager
import android.location.LocationManager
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
import org.maplibre.android.annotations.MarkerOptions
import org.maplibre.android.annotations.PolylineOptions
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import org.maplibre.android.geometry.LatLng
import org.json.JSONObject
import java.time.Instant
import java.time.Duration

@Composable
fun DriverLiveTripMap(trip: JSONObject) {
    val context = LocalContext.current
    val mapHasInternet = remember(context) { driverTripMapHasInternet(context) }
    val route = trip.optJSONObject("route") ?: JSONObject()
    val pickup = route.optJSONObject("pickup")?.let { LatLng(it.optDouble("latitude"), it.optDouble("longitude")) }
    val destination = route.optJSONObject("destination")?.let { LatLng(it.optDouble("latitude"), it.optDouble("longitude")) }
    val driverLocation = trip.optJSONObject("driverLocation")
    val driverPoint = driverLocation?.let { LatLng(it.optDouble("latitude"), it.optDouble("longitude")) }
        ?: lastKnownDriverLocation(context)
    val encoded = route.optString("encodedPolyline")
    val points = remember(encoded) { decodeDriverPolyline(encoded) }
    val status = trip.optString("status")
    val duration = trip.optDouble("durationMinutes", 0.0)
    val started = trip.optString("startedAt")
    val elapsed = if (started.isBlank()) 0.0 else try { Duration.between(Instant.parse(started), Instant.now()).seconds.coerceAtLeast(0) / 60.0 } catch (_: Exception) { 0.0 }
    val gpsRouteProgress = if (status == "in_progress" && driverPoint != null) calculateDriverRouteProgress(points, driverPoint) else null
    val gpsRemainingKm = gpsRouteProgress?.second
    val progress = gpsRouteProgress?.first ?: if (status == "in_progress" && duration > 0) (elapsed / duration).toFloat().coerceIn(0f,0.95f) else 0f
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
                    else "Route estimate: about ${(duration - elapsed).coerceAtLeast(0.0).toInt()} min remaining"
                } else "Planned route: ${duration.toInt()} min · ${String.format("%.1f", trip.optDouble("distanceKm"))} km",
                color = Color(0xFF64748B)
            )
            val locationSeenAt = driverLocation?.optString("lastSeenAt").orEmpty()
            val locationAgeSeconds = if (locationSeenAt.isBlank()) null else try {
                Duration.between(Instant.parse(locationSeenAt), Instant.now()).seconds.coerceAtLeast(0)
            } catch (_: Exception) { null }
            val accuracy = driverLocation?.optDouble("accuracyMeters", Double.NaN)
            Text(
                when {
                    locationAgeSeconds == null -> "GPS status: waiting for a fresh server location update."
                    locationAgeSeconds <= 30 -> "GPS status: updated ${locationAgeSeconds}s ago" + if (accuracy != null && accuracy.isFinite()) " · ±${accuracy.toInt()} m" else ""
                    else -> "GPS status: last update ${locationAgeSeconds}s ago · location may be stale"
                },
                color = if (locationAgeSeconds != null && locationAgeSeconds <= 30) Color(0xFF16865B) else Color(0xFFB45309)
            )
            Text("ETA and progress use the route estimate supplied by Chaufr and elapsed time. Live traffic and GPS-distance calculations are shown only when the relevant data is available. Follow road signs and drive safely.", color = Color(0xFF64748B))
        }
    }
}

private fun lastKnownDriverLocation(context: Context): LatLng? {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!fine && !coarse) return null
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    return try {
        val location = if (fine) manager.getLastKnownLocation(LocationManager.GPS_PROVIDER) ?: manager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER) else manager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
        location?.let { LatLng(it.latitude, it.longitude) }
    } catch (_: SecurityException) { null }
}

private fun decodeDriverPolyline(encoded: String): List<LatLng> {
    val points = mutableListOf<LatLng>(); var index=0; var lat=0; var lng=0
    while(index<encoded.length) {
        var result=0; var shift=0; var b:Int
        do { b=encoded[index++].code-63; result=result or ((b and 0x1f) shl shift); shift+=5 } while(b>=0x20 && index<encoded.length)
        lat += if((result and 1)!=0) (result shr 1).inv() else result shr 1
        result=0; shift=0
        do { b=encoded[index++].code-63; result=result or ((b and 0x1f) shl shift); shift+=5 } while(b>=0x20 && index<encoded.length)
        lng += if((result and 1)!=0) (result shr 1).inv() else result shr 1
        points.add(LatLng(lat/1e5,lng/1e5))
    }
    return points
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
    val nearestIndex = points.indices.minByOrNull { index -> metres(points[index], current) } ?: return null
    val travelled = segmentLengths.take(nearestIndex).sum()
    val remaining = (total - travelled).coerceAtLeast(0.0)
    return ((travelled / total).toFloat().coerceIn(0f, 0.99f)) to (remaining / 1000.0)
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
    AndroidView(
        modifier = Modifier.fillMaxWidth().height(250.dp),
        factory = { ctx ->
            MapLibre.getInstance(ctx)
            MapView(ctx).also { view ->
                mapView = view
                view.onCreate(Bundle())
                view.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                view.getMapAsync { map ->
                    map.setStyle("https://tiles.openfreemap.org/styles/liberty") {
                        val target = movingPoint ?: pickup ?: destination ?: LatLng(-33.9249, 18.4241)
                        map.cameraPosition = org.maplibre.android.camera.CameraPosition.Builder().target(target).zoom(13.0).build()
                        pickup?.let { map.addMarker(MarkerOptions().position(it).title("Pickup")) }
                        destination?.let { map.addMarker(MarkerOptions().position(it).title("Destination")) }
                        movingPoint?.let { map.addMarker(MarkerOptions().position(it).title("Live location")) }
                        if (routePoints.size > 1) map.addPolyline(PolylineOptions().addAll(routePoints).color(0xFF2878F0.toInt()).width(5f))
                    }
                }
            }
        },
        update = { }
    )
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
            if (lifecycleOwner.lifecycle.currentState != Lifecycle.State.DESTROYED) {
                if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) view?.onPause()
                if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) view?.onStop()
                view?.onDestroy()
            }
        }
    }
}

private fun driverTripMapHasInternet(context: Context): Boolean {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}

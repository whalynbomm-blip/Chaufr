package za.co.chaufr.driver

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.view.ViewGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import org.json.JSONObject
import org.maplibre.android.MapLibre
import org.maplibre.android.annotations.MarkerOptions
import org.maplibre.android.annotations.PolylineOptions
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.MapView.OnDidFailLoadingMapListener

private data class OfferMapPoint(val point: LatLng, val label: String)

@Composable
fun DriverOfferMap(offer: JSONObject) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val route = offer.optJSONObject("route") ?: JSONObject()
    val pickup = route.optJSONObject("pickup")?.let { readOfferPoint(it, "Pickup") }
    val destination = route.optJSONObject("destination")?.let { readOfferPoint(it, "Destination") }
    val encoded = route.optString("encodedPolyline").takeIf { it.isNotBlank() }
    val routePoints = remember(encoded) { encoded?.let(::decodeOfferPolyline).orEmpty() }
    val hasRouteData = pickup != null || destination != null || routePoints.size > 1
    val hasInternet = remember(context) { offerMapHasInternet(context) }
    var mapView by remember { mutableStateOf<MapView?>(null) }
    var mapFailureListener by remember { mutableStateOf<OnDidFailLoadingMapListener?>(null) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var mapError by remember { mutableStateOf("") }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = Color(0xFFF7F9FC))
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text("OFFER ROUTE", color = Color(0xFF2878F0), fontWeight = FontWeight.Bold)
            if (hasRouteData) {
                AndroidView(
                    modifier = Modifier.fillMaxWidth().height(165.dp),
                    factory = { ctx ->
                        MapLibre.getInstance(ctx)
                        MapView(ctx).also { view ->
                            mapView = view
                            view.onCreate(Bundle())
                            OnDidFailLoadingMapListener { _ ->
                                mapError = "The offer map could not load. Check your connection; pickup and destination details remain available."
                            }.also { listener ->
                                mapFailureListener = listener
                                view.addOnDidFailLoadingMapListener(listener)
                            }
                            view.layoutParams = ViewGroup.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT
                            )
                            view.getMapAsync { liveMap ->
                                liveMap.setStyle("https://tiles.openfreemap.org/styles/liberty") {
                                    map = liveMap
                                }
                            }
                        }
                    },
                    update = { }
                )
                LaunchedEffect(map, pickup, destination, encoded) {
                    val liveMap = map ?: return@LaunchedEffect
                    liveMap.clear()
                    pickup?.let { liveMap.addMarker(MarkerOptions().position(it.point).title(it.label)) }
                    destination?.let { liveMap.addMarker(MarkerOptions().position(it.point).title(it.label)) }
                    if (routePoints.size > 1) {
                        liveMap.addPolyline(
                            PolylineOptions().addAll(routePoints)
                                .color(0xFF2878F0.toInt())
                                .width(5f)
                        )
                    }
                    val visiblePoints = listOfNotNull(pickup?.point, destination?.point) + routePoints
                    when {
                        visiblePoints.size >= 2 -> {
                            val bounds = LatLngBounds.Builder().apply { visiblePoints.forEach { include(it) } }.build()
                            liveMap.animateCamera(CameraUpdateFactory.newLatLngBounds(bounds, 32))
                        }
                        visiblePoints.size == 1 -> liveMap.cameraPosition = CameraPosition.Builder()
                            .target(visiblePoints.first())
                            .zoom(14.0)
                            .build()
                    }
                }
                if (!hasInternet) {
                    Text(
                        "Map tiles are unavailable offline. Pickup and destination details are still shown above.",
                        color = Color(0xFFB45309)
                    )
                }
                if (mapError.isNotBlank()) Text(mapError, color = Color(0xFFB42318))
                Text("Map data © OpenStreetMap contributors · MapLibre", color = Color(0xFF718096))
            } else {
                Text(
                    "Route coordinates were not supplied for this offer. Review the pickup and destination details above; no route has been guessed.",
                    color = Color(0xFF64748B)
                )
            }
        }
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

private fun readOfferPoint(json: JSONObject, label: String): OfferMapPoint? {
    val latitude = json.optDouble("latitude", Double.NaN)
    val longitude = json.optDouble("longitude", Double.NaN)
    if (!latitude.isFinite() || latitude !in -90.0..90.0 ||
        !longitude.isFinite() || longitude !in -180.0..180.0) return null
    return OfferMapPoint(LatLng(latitude, longitude), label)
}

private fun decodeOfferPolyline(encoded: String): List<LatLng> {
    val points = mutableListOf<LatLng>()
    var index = 0
    var latitude = 0
    var longitude = 0
    try {
        while (index < encoded.length && points.size < 10000) {
            var result = 0
            var shift = 0
            var byte: Int
            do {
                if (index >= encoded.length || shift > 30) return emptyList()
                byte = encoded[index++].code - 63
                if (byte !in 0..63) return emptyList()
                result = result or ((byte and 0x1f) shl shift)
                shift += 5
            } while (byte >= 0x20)
            latitude += if ((result and 1) != 0) (result shr 1).inv() else result shr 1

            result = 0
            shift = 0
            do {
                if (index >= encoded.length || shift > 30) return emptyList()
                byte = encoded[index++].code - 63
                if (byte !in 0..63) return emptyList()
                result = result or ((byte and 0x1f) shl shift)
                shift += 5
            } while (byte >= 0x20)
            longitude += if ((result and 1) != 0) (result shr 1).inv() else result shr 1

            val lat = latitude / 1e5
            val lon = longitude / 1e5
            if (lat !in -90.0..90.0 || lon !in -180.0..180.0) return emptyList()
            points.add(LatLng(lat, lon))
        }
    } catch (_: Exception) {
        return emptyList()
    }
    return points
}

private fun offerMapHasInternet(context: Context): Boolean {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
}

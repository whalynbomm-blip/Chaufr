package za.co.chaufr.driver

import android.Manifest
import android.content.Context
import android.net.ConnectivityManager
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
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
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.annotations.MarkerOptions

@Composable
fun DriverMapPanel() {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var mapError by remember { mutableStateOf("") }
    var fallbackStyleAttempted by remember { mutableStateOf(false) } }
    val location = remember { lastKnownDriverLocation(context) }

    LaunchedEffect(Unit) {
        if (!hasMapInternet(context)) mapError = "No internet connection. The map will appear when you reconnect."
    }

    var mapView by remember { mutableStateOf<MapView?>(null) }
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

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White)
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("YOUR LOCATION", color = Color(0xFF2878F0))
            AndroidView(
                modifier = Modifier.fillMaxWidth().height(190.dp),
                factory = { ctx ->
                    MapLibre.getInstance(ctx.applicationContext)
                    MapView(ctx).also { view ->
                        mapView = view
                        view.onCreate(Bundle())
                        view.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                        view.getMapAsync { liveMap ->
                            map = liveMap
                            liveMap.addOnDidFinishLoadingStyleListener { mapError = "" }
                            liveMap.addOnDidFailLoadingMapListener { failure ->
                                if (!fallbackStyleAttempted) {
                                    fallbackStyleAttempted = true
                                    liveMap.setStyle("https://demotiles.maplibre.org/style.json")
                                } else {
                                    mapError = "Map failed to load: $failure. Check your connection and retry."
                                }
                            }
                            liveMap.setStyle("https://tiles.openfreemap.org/styles/liberty") {
                                val point = location ?: Location("chaufr").apply {
                                    latitude = -33.9249
                                    longitude = 18.4241
                                }
                                liveMap.cameraPosition = CameraPosition.Builder()
                                    .target(LatLng(point.latitude, point.longitude))
                                    .zoom(if (location == null) 10.5 else 14.0)
                                    .build()
                                if (location != null) {
                                    liveMap.addMarker(MarkerOptions().position(LatLng(location.latitude, location.longitude)).title("Your current location"))
                                }
                            }
                        }
                    }
                },
                update = { }
            )
            Text(
                if (location == null) "Map centred on Cape Town. Allow location permission and enable GPS to show your position."
                else "Your last known GPS position is marked on the map. Live trip updates are shared when you go online.",
                color = Color(0xFF718096)
            )
            if (mapError.isNotBlank()) Text(mapError, color = Color(0xFFB3261E))
            Text("Map data © OpenStreetMap contributors · MapLibre", color = Color(0xFF718096))
            Text("If map tiles do not load, the community map service may be temporarily unavailable. Check your connection and try again.", color = Color(0xFF718096))
        }
    }
}

private fun lastKnownDriverLocation(context: Context): Location? {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!fine && !coarse) return null
    return try {
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = if (fine) listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER) else listOf(LocationManager.NETWORK_PROVIDER)
        providers.firstNotNullOfOrNull { provider ->
            try { manager.getLastKnownLocation(provider) } catch (_: SecurityException) { null }
        }
    } catch (_: Exception) { null }
}


private fun hasMapInternet(context: Context): Boolean {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
}

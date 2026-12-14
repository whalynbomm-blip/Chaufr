package za.co.chaufr.passenger

import android.content.Context
import android.net.ConnectivityManager
import android.os.Bundle
import android.os.SystemClock
import android.view.ViewGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.MapView.OnDidFailLoadingMapListener
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.annotations.MarkerOptions
import org.maplibre.android.annotations.PolylineOptions
import java.net.URLEncoder
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.net.URL
import javax.net.ssl.HttpsURLConnection

data class ChaufrLatLng(val latitude: Double, val longitude: Double) {
    fun toMapLibre() = LatLng(latitude, longitude)
}

private data class OSMPlace(val label: String, val point: ChaufrLatLng)

@Composable
fun OpenStreetMapRoutePicker(
    pickup: ChaufrLatLng?,
    destination: ChaufrLatLng?,
    encodedRoute: String?,
    driverLocation: ChaufrLatLng? = null,
    onPickupSelected: (String, ChaufrLatLng) -> Unit,
    onDestinationSelected: (String, ChaufrLatLng) -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    var mapView by remember { mutableStateOf<MapView?>(null) }
    var mapFailureListener by remember { mutableStateOf<OnDidFailLoadingMapListener?>(null) }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var mapError by remember { mutableStateOf("") }

    var searchText by remember { mutableStateOf("") }
    var searchResults by remember { mutableStateOf<List<OSMPlace>>(emptyList()) }
    var searching by remember { mutableStateOf(false) }
    var selectingPickup by remember { mutableStateOf(true) }
    var selectionMessage by remember { mutableStateOf("Choose pickup, then destination. You can also tap the map.") }

    LaunchedEffect(Unit) {
        if (!hasMapInternet(context)) mapError = "No internet connection. The map may not load until you reconnect. You can still enter an address when service returns."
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

    fun choose(place: OSMPlace) {
        if (selectingPickup) {
            onPickupSelected(place.label, place.point)
            selectingPickup = false
            selectionMessage = "Pickup selected. Now choose your destination."
        } else {
            onDestinationSelected(place.label, place.point)
            selectionMessage = "Both locations selected. Preview your fare when ready."
        }
        searchText = place.label
        searchResults = emptyList()
        map?.animateCamera(org.maplibre.android.camera.CameraUpdateFactory.newLatLngZoom(place.point.toMapLibre(), 14.0))
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White)
    ) {
        Column(
            modifier = Modifier.padding(13.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            Text("OPENSTREETMAP LOCATIONS", color = Color(0xFF101C2C), fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = selectingPickup, onClick = { selectingPickup = true; selectionMessage = "Tap the map or search for your pickup." }, label = { Text("Set pickup") })
                FilterChip(selected = !selectingPickup, onClick = { selectingPickup = false; selectionMessage = "Tap the map or search for your destination." }, label = { Text("Set destination") })
            }
            AndroidView(
                modifier = Modifier.fillMaxWidth().height(235.dp),
                factory = { ctx ->
                    MapLibre.getInstance(ctx.applicationContext)
                    MapView(ctx).also { view ->
                        mapView = view
                        view.onCreate(Bundle())
                        OnDidFailLoadingMapListener { _ ->
                            mapError = "The map could not load. Check your connection and try again; address search may still be available."
                        }.also { listener ->
                            mapFailureListener = listener
                            view.addOnDidFailLoadingMapListener(listener)
                        }
                        view.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                        view.getMapAsync { liveMap ->
                            map = liveMap
                            liveMap.setStyle("https://tiles.openfreemap.org/styles/liberty") {
                                liveMap.cameraPosition = CameraPosition.Builder()
                                    .target(LatLng(-33.9249, 18.4241)).zoom(10.5).build()
                                liveMap.addOnMapClickListener { tapped ->
                                    scope.launch {
                                        try {
                                            val place = reverseGeocode(tapped.latitude, tapped.longitude)
                                            choose(OSMPlace(place, ChaufrLatLng(tapped.latitude, tapped.longitude)))
                                        } catch (_: Exception) {
                                            mapError = "Could not identify that place. Search for an address or try again when connected."
                                        }
                                    }
                                    true
                                }
                            }
                        }
                    }
                },
                update = { }
            )
            LaunchedEffect(map, pickup, destination, driverLocation, encodedRoute) {
                val liveMap = map ?: return@LaunchedEffect
                liveMap.clear()
                pickup?.let { liveMap.addMarker(MarkerOptions().position(it.toMapLibre()).title("Pickup")) }
                destination?.let { liveMap.addMarker(MarkerOptions().position(it.toMapLibre()).title("Destination")) }
                driverLocation?.let { liveMap.addMarker(MarkerOptions().position(it.toMapLibre()).title("Your driver")) }
                val points = encodedRoute?.let(::decodePolyline).orEmpty()
                if (points.size > 1) liveMap.addPolyline(PolylineOptions().addAll(points.map { it.toMapLibre() }).color(0xFF2878F0.toInt()).width(5f))
                val visiblePoints = listOfNotNull(pickup, destination, driverLocation).map { it.toMapLibre() } + points.map { it.toMapLibre() }
                when {
                    visiblePoints.size >= 2 -> {
                        val bounds = LatLngBounds.Builder().apply { visiblePoints.forEach { include(it) } }.build()
                        liveMap.animateCamera(CameraUpdateFactory.newLatLngBounds(bounds, 36))
                    }
                    visiblePoints.size == 1 -> liveMap.animateCamera(CameraUpdateFactory.newLatLngZoom(visiblePoints.first(), 14.0))
                }
            }
            OutlinedTextField(
                value = searchText,
                onValueChange = { searchText = it.take(MAX_NOMINATIM_QUERY_CHARS) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text(if (selectingPickup) "Search pickup address" else "Search destination address") },
                singleLine = true
            )
            Button(
                onClick = {
                    scope.launch {
                        searching = true
                        mapError = ""
                        try { searchResults = searchPlaces(searchText) }
                        catch (_: Exception) { mapError = "Address search is unavailable. Check your connection or tap the map to choose a point." }
                        finally { searching = false }
                    }
                },
                enabled = searchText.isNotBlank() && !searching,
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (searching) "Searching…" else "Search address") }
            searchResults.forEach { result ->
                Button(onClick = { choose(result) }, modifier = Modifier.fillMaxWidth()) { Text(result.label, maxLines = 2) }
            }
            Text(selectionMessage, color = Color(0xFF718096))
            if (mapError.isNotBlank()) {
                Text(mapError, color = Color(0xFFB3261E), fontWeight = FontWeight.SemiBold)
            }
            if (driverLocation != null) {
                Text("Your driver’s latest shared location is shown on the map.", color = Color(0xFF16865B))
            }
            Text("Map data © OpenStreetMap contributors · MapLibre · Address search uses OpenStreetMap Nominatim.", color = Color(0xFF718096))
            Text("If map tiles or address search do not load, the community map service may be temporarily unavailable. Check your connection and try again.", color = Color(0xFF718096))
        }
    }
}

private const val NOMINATIM_HOST = "nominatim.openstreetmap.org"

// Nominatim's public service policy requires applications to stay at or below
// one request per second. A shared gate covers both search and reverse lookup.
private object NominatimRequestGate {
    private val mutex = Mutex()
    private var lastRequestStartedAt = 0L

    suspend fun awaitSlot() {
        mutex.withLock {
            val now = SystemClock.elapsedRealtime()
            val waitMillis = 1_000L - (now - lastRequestStartedAt)
            if (lastRequestStartedAt > 0L && waitMillis > 0L) delay(waitMillis)
            lastRequestStartedAt = SystemClock.elapsedRealtime()
        }
    }
}
private const val CHAUFR_USER_AGENT = "ChaufrAndroid/0.1.0 (https://github.com/whalynbomm-blip/Chaufr)"

private fun openNominatimConnection(urlValue: String): HttpsURLConnection {
    val url = URL(urlValue)
    require(url.protocol == "https" && url.host == NOMINATIM_HOST && url.port in listOf(-1, 443)) {
        "Address lookup URL is not an approved HTTPS endpoint"
    }
    val connection = url.openConnection() as? HttpsURLConnection
        ?: throw IOException("Address lookup requires HTTPS")
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 8000
    connection.readTimeout = 10000
    connection.requestMethod = "GET"
    connection.setRequestProperty("User-Agent", CHAUFR_USER_AGENT)
    connection.setRequestProperty("Accept", "application/json")
    connection.setRequestProperty("Cache-Control", "no-cache")
    return connection
}

private const val MAX_NOMINATIM_QUERY_CHARS = 200
private const val MAX_NOMINATIM_RESPONSE_BYTES = 1_048_576

private fun readSuccessfulResponse(connection: HttpsURLConnection): String {
    val status = connection.responseCode
    if (status !in 200..299) {
        throw IOException("Address lookup failed with HTTP $status")
    }

    // Never trust a public geocoding response to have a small body just because
    // the request asks for a limited number of results.
    val output = ByteArrayOutputStream()
    connection.inputStream.use { input ->
        val buffer = ByteArray(8_192)
        var totalBytes = 0
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            if (count > MAX_NOMINATIM_RESPONSE_BYTES - totalBytes) {
                throw IOException("Address lookup response exceeded the size limit")
            }
            output.write(buffer, 0, count)
            totalBytes += count
        }
    }
    return String(output.toByteArray(), StandardCharsets.UTF_8)
}

private suspend fun searchPlaces(query: String): List<OSMPlace> = withContext(Dispatchers.IO) {
    val normalizedQuery = query.trim()
    require(normalizedQuery.isNotEmpty() && normalizedQuery.length <= MAX_NOMINATIM_QUERY_CHARS) {
        "Address search must contain between 1 and $MAX_NOMINATIM_QUERY_CHARS characters"
    }
    val encoded = URLEncoder.encode(normalizedQuery, "UTF-8")
    NominatimRequestGate.awaitSlot()
    val connection = openNominatimConnection(
        "https://$NOMINATIM_HOST/search?q=$encoded&format=jsonv2&limit=5&countrycodes=za"
    )
    try {
        val json = JSONArray(readSuccessfulResponse(connection))
        (0 until json.length()).mapNotNull { index ->
            val item = json.optJSONObject(index) ?: return@mapNotNull null
            val lat = item.optString("lat").toDoubleOrNull() ?: return@mapNotNull null
            val lon = item.optString("lon").toDoubleOrNull() ?: return@mapNotNull null
            if (lat !in -90.0..90.0 || lon !in -180.0..180.0) return@mapNotNull null
            val label = item.optString("display_name").trim().ifBlank { "Selected map location" }
            OSMPlace(label, ChaufrLatLng(lat, lon))
        }
    } finally { connection.disconnect() }
}

private suspend fun reverseGeocode(latitude: Double, longitude: Double): String = withContext(Dispatchers.IO) {
    require(latitude in -90.0..90.0 && longitude in -180.0..180.0) { "Invalid map coordinates" }
    NominatimRequestGate.awaitSlot()
    val connection = openNominatimConnection(
        "https://$NOMINATIM_HOST/reverse?lat=$latitude&lon=$longitude&format=jsonv2"
    )
    try {
        val json = org.json.JSONObject(readSuccessfulResponse(connection))
        json.optString("display_name").ifBlank { "Selected map location" }
    } finally { connection.disconnect() }
}

private fun decodePolyline(encoded: String): List<ChaufrLatLng> {
    val points = mutableListOf<ChaufrLatLng>()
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
        points.add(ChaufrLatLng(lat, lon))
    }
    return if (index == encoded.length) points else emptyList()
}


private fun hasMapInternet(context: Context): Boolean {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)
}

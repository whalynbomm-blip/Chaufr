package za.co.chaufr.passenger

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@Composable
fun PassengerAccountCard(onSignedIn: (String) -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val apiUrl = BuildConfig.CHAUFR_API_BASE_URL
    var token by remember { mutableStateOf<String?>(null) }
    var displayName by remember { mutableStateOf("") }
    var identifier by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var registering by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    LaunchedEffect(apiUrl) {
        val saved = SecureTokenStore.load(context)
        if (!saved.isNullOrBlank() && apiUrl.isNotBlank()) {
            try {
                val user = ChaufrApi.currentAccount(apiUrl, saved)
                token = saved
                displayName = user.optString("displayName")
                identifier = user.optString("email").ifBlank { user.optString("phone") }
            } catch (_: Exception) {
                SecureTokenStore.clear(context)
            }
        }
    }

    LaunchedEffect(token, apiUrl) {
        val activeToken = token ?: return@LaunchedEffect
        if (apiUrl.isNotBlank()) {
            runCatching { ChaufrPushSetup.register(context, apiUrl, activeToken) }
        }
    }
    LaunchedEffect(token) {
        if (token != null && Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White)
    ) {
        Column(
            modifier = Modifier.padding(17.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            Text("PASSENGER ACCOUNT", color = Color(0xFF101C2C), fontWeight = FontWeight.Bold)
            if (token != null) {
                Text("Signed in as $displayName", color = Color(0xFF53647A))
                Text("Your Chaufr account session is active on this device.", color = Color(0xFF8291A5))
                Button(
                    onClick = {
                        if (!busy) scope.launch {
                            busy = true
                            try {
                                runCatching { ChaufrPushSetup.unregister(context, apiUrl, token!!) }
                                ChaufrApi.logoutAccount(apiUrl, token!!)
                                SecureTokenStore.clear(context)
                                token = null
                                password = ""
                                message = "You have been signed out."
                            } catch (error: Exception) {
                                message = error.message ?: "Unable to sign out."
                            } finally { busy = false }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (busy) "Please wait..." else "Sign out") }
            } else {
                Text(
                    if (registering) "Create your passenger account." else "Sign in to your passenger account.",
                    color = Color(0xFF53647A)
                )
                if (registering) {
                    OutlinedTextField(
                        value = displayName, onValueChange = { displayName = it },
                        modifier = Modifier.fillMaxWidth(), label = { Text("Full name") }, singleLine = true
                    )
                }
                OutlinedTextField(
                    value = identifier, onValueChange = { identifier = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(if (registering) "Email address (optional)" else "Email or phone number") },
                    singleLine = true
                )
                if (registering) {
                    OutlinedTextField(
                        value = phone, onValueChange = { phone = it },
                        modifier = Modifier.fillMaxWidth(), label = { Text("Phone in international format (optional)") },
                        singleLine = true
                    )
                }
                OutlinedTextField(
                    value = password, onValueChange = { password = it },
                    modifier = Modifier.fillMaxWidth(), label = { Text("Password") },
                    singleLine = true, visualTransformation = PasswordVisualTransformation()
                )
                Button(
                    onClick = {
                        if (!busy) scope.launch {
                            busy = true
                            message = ""
                            try {
                                if (apiUrl.isBlank()) {
                                    throw IllegalStateException("Chaufr is not connected to its server in this build. Registration and sign-in are unavailable until the API URL is configured.")
                                }
                                if (registering && displayName.trim().length < 2) {
                                    throw IllegalArgumentException("Enter your full name (at least 2 characters).")
                                }
                                if (registering && identifier.isBlank() && phone.isBlank()) {
                                    throw IllegalArgumentException("Enter an email address or an international phone number.")
                                }
                                if (!registering && identifier.isBlank()) {
                                    throw IllegalArgumentException("Enter your email address or phone number.")
                                }
                                if (password.length !in 12..128) {
                                    throw IllegalArgumentException("Password must be between 12 and 128 characters.")
                                }
                                val result = if (registering) {
                                    ChaufrApi.registerAccount(
                                        apiUrl, displayName, identifier, phone, password, "passenger"
                                    )
                                } else {
                                    ChaufrApi.loginAccount(apiUrl, identifier, password)
                                }
                                val newToken = result.getString("accessToken")
                                SecureTokenStore.save(context, newToken)
                                token = newToken
                                onSignedIn(newToken)
                                displayName = result.getJSONObject("user").optString("displayName")
                                password = ""
                                message = if (registering) "Your account has been created." else "Welcome back."
                            } catch (error: Exception) {
                                message = error.message ?: "Unable to access your account."
                            } finally { busy = false }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (busy) "Please wait..." else if (registering) "Create account" else "Sign in") }
                TextButton(onClick = { registering = !registering; message = "" }) {
                    Text(if (registering) "Already have an account? Sign in" else "New to Chaufr? Create account")
                }
            }
            if (message.isNotBlank()) Text(message, color = if (message.contains("created") || message.contains("Welcome") || message.contains("signed out")) Color(0xFF16865B) else Color(0xFFB42318), fontWeight = FontWeight.SemiBold)
            if (apiUrl.isBlank()) {
                Text(
                    "SERVER NOT CONNECTED: account creation and sign-in cannot complete in this APK. The Chaufr API URL must be configured in the GitHub build before these services can work.",
                    color = Color(0xFFB42318), fontWeight = FontWeight.SemiBold
                )
            } else if (token == null) {
                Text("Connected server: $apiUrl", color = Color(0xFF16865B))
            }
            Spacer(Modifier.height(2.dp))
        }
    }
}

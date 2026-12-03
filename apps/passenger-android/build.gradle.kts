plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("org.jetbrains.kotlin.plugin.compose")
}
android {
  namespace = "za.co.chaufr.passenger"
  compileSdk = 35
  defaultConfig {
    applicationId = "za.co.chaufr.passenger"
    minSdk = 26
    targetSdk = 35
    versionCode = 1
    versionName = "0.1.0"
    val paymentsEnabled = providers.gradleProperty("chaufrPaymentsEnabled").orNull?.toBooleanStrictOrNull() ?: false
    buildConfigField("boolean", "PAYMENTS_ENABLED", paymentsEnabled.toString())
    buildConfigField("String", "CHAUFR_API_BASE_URL", "\"${providers.gradleProperty("chaufrApiBaseUrl").orNull ?: ""}\"")
    buildConfigField("String", "FIREBASE_API_KEY", "\"${providers.gradleProperty("firebaseApiKey").orNull ?: ""}\"")
    buildConfigField("String", "FIREBASE_APP_ID", "\"${providers.gradleProperty("firebaseAppId").orNull ?: ""}\"")
    buildConfigField("String", "FIREBASE_PROJECT_ID", "\"${providers.gradleProperty("firebaseProjectId").orNull ?: ""}\"")
    buildConfigField("String", "FIREBASE_SENDER_ID", "\"${providers.gradleProperty("firebaseSenderId").orNull ?: ""}\"")
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
  kotlinOptions { jvmTarget = "17" }
  signingConfigs {
    create("release") {
      val keystorePath = providers.environmentVariable("CHAUFR_ANDROID_KEYSTORE_PATH").orNull
      val storePasswordValue = providers.environmentVariable("CHAUFR_ANDROID_KEYSTORE_PASSWORD").orNull
      val keyAliasValue = providers.environmentVariable("CHAUFR_ANDROID_KEY_ALIAS").orNull
      val keyPasswordValue = providers.environmentVariable("CHAUFR_ANDROID_KEY_PASSWORD").orNull
      if (!keystorePath.isNullOrBlank() && !storePasswordValue.isNullOrBlank() &&
          !keyAliasValue.isNullOrBlank() && !keyPasswordValue.isNullOrBlank()) {
        storeFile = file(keystorePath)
        storePassword = storePasswordValue
        keyAlias = keyAliasValue
        keyPassword = keyPasswordValue
      }
    }
  }
  buildTypes {
    getByName("release") {
      signingConfig = signingConfigs.getByName("release")
      isMinifyEnabled = false
    }
  }
  buildFeatures {
    compose = true
    buildConfig = true
  }
}
dependencies {
  implementation(platform("androidx.compose:compose-bom:2024.12.01"))
  implementation("androidx.activity:activity-compose:1.10.0")
  implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
  implementation("org.maplibre.gl:android-sdk:11.8.0")
  implementation("androidx.compose.ui:ui")
  implementation("androidx.compose.ui:ui-tooling-preview")
  implementation("androidx.compose.material3:material3")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")
  implementation("com.google.firebase:firebase-messaging:24.1.0")
  debugImplementation("androidx.compose.ui:ui-tooling")
}

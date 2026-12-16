import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val signingFile = rootProject.file("key.properties")
val signing = Properties().apply {
    if (signingFile.isFile) signingFile.inputStream().use { load(it) }
}

android {
    if (signingFile.isFile) {
        signingConfigs.create("privateRelease") {
            storeFile = rootProject.file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
        buildTypes.getByName("release").signingConfig = signingConfigs.getByName("privateRelease")
    }

    namespace = "com.tetsuburger.delivery"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    buildFeatures {
        resValues = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.tetsuburger.delivery"
        minSdk = maxOf(flutter.minSdkVersion, 24)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["googleMapsAndroidKey"] =
            providers.environmentVariable("GOOGLE_MAPS_ANDROID_KEY").orElse("").get()
        mapOf(
            "google_app_id" to "FIREBASE_APP_ID",
            "google_api_key" to "FIREBASE_ANDROID_API_KEY",
            "gcm_defaultSenderId" to "FIREBASE_SENDER_ID",
            "project_id" to "FIREBASE_PROJECT_ID"
        ).forEach { (resource, variable) ->
            val value = providers.environmentVariable(variable).orNull
            if (!value.isNullOrBlank()) resValue("string", resource, value)
        }
    }

}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

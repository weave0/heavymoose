plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Optional local test signing. Credentials come from environment variables pointing at a keystore
// kept OUTSIDE the repository (see android/README.md). Without them the release build is unsigned
// and CI ships the debug APK instead. Nothing here is a secret.
val hmKeystore: String? = System.getenv("HM_KEYSTORE")
// Release builds are PUBLIC (no test hooks) unless -PhmTestHooks=true builds the private emulator-only APK.
val hmReleaseHooks: Boolean = (providers.gradleProperty("hmTestHooks").orNull ?: "false").toBoolean()

android {
    namespace = "com.heavymoose.listen"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.heavymoose.listen"
        minSdk = 26
        targetSdk = 35
        versionCode = 7
        versionName = "0.2.4"
        // Update-flow test only: -PhmVersionCode/-PhmVersionName build a "next version" of the same source so
        // the in-app updater can be exercised end to end from a local server. Never used for a shipped build.
        providers.gradleProperty("hmVersionCode").orNull?.let { versionCode = it.toInt() }
        providers.gradleProperty("hmVersionName").orNull?.let { versionName = it }
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "CATALOG_URL", "\"https://listen.heavymoose.com/catalog.json\"")
        buildConfigField("boolean", "DIAGNOSTICS_DEFAULT_ON", "true")
    }

    // -PhmTestBuildType=release runs the instrumented suites against the signed release APK.
    testBuildType = providers.gradleProperty("hmTestBuildType").orNull ?: "debug"

    signingConfigs {
        if (hmKeystore != null) {
            create("localTest") {
                storeFile = file(hmKeystore)
                storePassword = System.getenv("HM_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("HM_KEY_ALIAS") ?: "hm-test"
                keyPassword = System.getenv("HM_KEY_PASSWORD") ?: System.getenv("HM_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // PUBLIC by default: the release APK has no test hooks (no fixture-catalog or loopback update-manifest
            // override, no AUTOPLAY/skim/worker launch extras, no test session commands, no logcat mirror).
            // A private, emulator-only release with hooks is built with -PhmTestHooks=true and is never shipped.
            buildConfigField("boolean", "TEST_HOOKS", hmReleaseHooks.toString())
            if (hmKeystore != null) signingConfig = signingConfigs.getByName("localTest")
        }
        debug {
            applicationIdSuffix = ""
            // Debug builds (CI, Robolectric, local emulator work) keep the test hooks.
            buildConfigField("boolean", "TEST_HOOKS", (providers.gradleProperty("hmTestHooks").orNull ?: "true"))
        }
    }

    // The public release also drops the loopback cleartext exception (src/publicRelease/res overrides main).
    sourceSets.getByName("release") { if (!hmReleaseHooks) res.srcDir("src/publicRelease/res") }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.isReturnDefaultValues = true
    }

    packaging {
        resources.excludes += setOf("META-INF/LICENSE*", "META-INF/NOTICE*")
    }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

val media3 = "1.11.1"
val coroutines = "1.10.2"

dependencies {
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-session:$media3")
    implementation("androidx.media3:media3-datasource:$media3")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.work:work-runtime:2.10.5")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:$coroutines")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:$coroutines")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
    testImplementation("org.robolectric:robolectric:4.16")
    testImplementation("androidx.test:core:1.7.0")

    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test:rules:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    androidTestImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}

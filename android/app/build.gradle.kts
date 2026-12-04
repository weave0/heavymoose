plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Optional local test signing. Credentials come from environment variables pointing at a keystore
// kept OUTSIDE the repository (see android/README.md). Without them the release build is unsigned
// and CI ships the debug APK instead. Nothing here is a secret.
val hmKeystore: String? = System.getenv("HM_KEYSTORE")

android {
    namespace = "com.heavymoose.listen"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.heavymoose.listen"
        minSdk = 26
        targetSdk = 35
        versionCode = 6
        versionName = "0.2.3-test"
        // Update-flow test only: -PhmVersionCode/-PhmVersionName build a "next version" of the same source so
        // the in-app updater can be exercised end to end from a local server. Never used for a shipped build.
        providers.gradleProperty("hmVersionCode").orNull?.let { versionCode = it.toInt() }
        providers.gradleProperty("hmVersionName").orNull?.let { versionName = it }
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "CATALOG_URL", "\"https://listen.heavymoose.com/catalog.json\"")
        buildConfigField("boolean", "DIAGNOSTICS_DEFAULT_ON", "true")
        // Private test builds (debug and the owner-signed "-test" release) keep in-process test hooks:
        // a local fixture-catalog override, the AUTOPLAY launch extra and a logcat mirror of the
        // diagnostics events, so the emulator suites can run against the exact signed binary.
        // A future public build sets -PhmTestHooks=false.
        buildConfigField("boolean", "TEST_HOOKS", (providers.gradleProperty("hmTestHooks").orNull ?: "true"))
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
            if (hmKeystore != null) signingConfig = signingConfigs.getByName("localTest")
        }
        debug {
            applicationIdSuffix = ""
        }
    }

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

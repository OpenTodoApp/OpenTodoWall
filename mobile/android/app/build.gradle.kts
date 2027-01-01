import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    // Kotlin is built into the Android Gradle Plugin from 9.0; no kotlin-android plugin.
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The release version comes from the tag (OTW_VERSION=0.2.0 in CI); local builds say "dev".
val appVersion: String = (System.getenv("OTW_VERSION") ?: "0.0.0-dev").removePrefix("v")
val versionParts = Regex("""^(\d+)\.(\d+)\.(\d+)""").find(appVersion)?.destructured?.toList()?.map { it.toInt() } ?: listOf(0, 0, 0)

// The release key, only in CI on a tag: keystore.properties is written there and deleted after the build. Never committed
// (.gitignore). Without it the release build is unsigned.
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "app.opentodo.wall"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "app.opentodo.wall"
        minSdk = 26
        targetSdk = 36
        versionCode = (versionParts[0] * 10000 + versionParts[1] * 100 + versionParts[2]).coerceAtLeast(1)
        versionName = appVersion
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (keystoreProps.getProperty("storeFile") != null) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfigs.findByName("release")?.let { signingConfig = it }
            vcsInfo.include = false
        }
        debug {
            // Side by side with the release app.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    // No dependency block and no commit file in the APK, as OpenTodo's (F-Droid, reproducible builds).
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    // The typeface is the web app's, as it is on the iPhone.
    sourceSets["main"].assets.srcDir("../../fonts")

    buildFeatures { compose = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        warningsAsErrors = false
        abortOnError = true
        // The words asked from the context are those said once, when something happens: a phone that changes language starts anew.
        disable += setOf("GradleDependency", "OldTargetApi", "UseKtx", "LocalContextGetResourceValueCall")
        error += setOf("ContentDescription", "ClickableViewAccessibility", "LabelFor", "KeyboardInaccessibleWidget", "MissingTranslation")
    }
    testOptions {
        unitTests {
            isReturnDefaultValues = true
            isIncludeAndroidResources = true
            all {
                it.maxHeapSize = "3g"
                // A phone lets an app say where it comes from; Java asks first.
                it.systemProperty("sun.net.http.allowRestrictedHeaders", "true")
                // `SHOTS=<folder>` keeps pictures of the screens.
                it.inputs.property("shots", System.getenv("SHOTS") ?: "")
            }
        }
    }
}

kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }

dependencies {
    // The platform and AndroidX only, no third-party code and no network calls of their own (as OpenTodo's and Read's).
    implementation(platform("androidx.compose:compose-bom:2026.05.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.1")
    testImplementation("junit:junit:4.13.2")
    // The screens, drawn without a phone (MIT and Apache 2.0, only for the tests).
    testImplementation("org.robolectric:robolectric:4.18.1")
    testImplementation(platform("androidx.compose:compose-bom:2026.05.00"))
    testImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}

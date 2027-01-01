package app.opentodo.wall

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier

class MainActivity : ComponentActivity() {
    private val model get() = (application as WallApp).model

    override fun onCreate(saved: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(saved)
        if (saved == null) asked(intent)
        setContent {
            Theme {
                CompositionLocalProvider(LocalContentColor provides colours.text.color) {
                    Box(Modifier.fillMaxSize().background(colours.wall.color)) {
                        when (val now = model.phase) {
                            AppModel.Phase.Starting -> {}
                            AppModel.Phase.Setup -> SetupScreen(model)
                            is AppModel.Phase.Walls -> key(now.session) { HomeScreen(model, now.session) }
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        asked(intent)
    }
    private fun asked(i: Intent) { Asked.of(i)?.let { model.asked = it } }

    override fun onStart() {
        super.onStart()
        model.seen(true)
    }
    override fun onStop() {
        super.onStop()
        if (!isChangingConfigurations) model.seen(false)
    }
}

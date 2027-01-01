package app.opentodo.wall

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Bundle
import android.service.quicksettings.TileService
import android.widget.RemoteViews
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.ui.res.stringResource
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** How the walls look, in light and dark, for the widgets, which cannot draw them. */
object Previews {
    private fun folder(c: Context) = File(c.filesDir, "previews")
    private fun file(c: Context, wall: String, dark: Boolean) = File(folder(c), "$wall-${if (dark) "dark" else "light"}.jpg")

    suspend fun draw(c: Context, sight: Sight, wall: String, pictures: Pictures) = withContext(Dispatchers.Default) {
        folder(c).mkdirs()
        for (colours in listOf(Colours.light, Colours.dark)) {
            val image = Painter.preview(sight, wall, 720, 560, 2.2, colours, pictures)
            val part = File(folder(c), "part")
            part.outputStream().use { image.compress(Bitmap.CompressFormat.JPEG, 85, it) }
            part.renameTo(file(c, wall, colours.isDark))
        }
    }
    fun of(c: Context, wall: String, dark: Boolean): Bitmap? = BitmapFactory.decodeFile(file(c, wall, dark).path)
    fun clear(c: Context) { folder(c).deleteRecursively() }
}

object Widgets {
    fun update(c: Context) {
        val all = AppWidgetManager.getInstance(c) ?: return
        for (id in all.getAppWidgetIds(ComponentName(c, WallWidget::class.java))) all.updateAppWidget(id, WallWidget.view(c, id))
    }
    fun press(c: Context, code: Int, i: Intent): PendingIntent = PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
}

/** A wall on the home screen, as it looks now. */
class WallWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, all: AppWidgetManager, ids: IntArray) { for (id in ids) all.updateAppWidget(id, view(c, id)) }
    override fun onDeleted(c: Context, ids: IntArray) { for (id in ids) choose(c, id, null) }

    companion object {
        private fun kept(c: Context) = c.getSharedPreferences("widgets", Context.MODE_PRIVATE)
        fun choose(c: Context, id: Int, wall: String?) = kept(c).edit().putString("$id", wall).apply()

        fun view(c: Context, id: Int): RemoteViews {
            val v = RemoteViews(c.packageName, R.layout.widget_wall)
            val to = Destination.now(c)
            val wall = to?.walls?.firstOrNull { it.id == kept(c).getString("$id", null) } ?: to?.walls?.firstOrNull()
            if (wall == null) {
                v.setTextViewText(R.id.name, c.getString(R.string.open_first))
                v.setOnClickPendingIntent(R.id.all, Widgets.press(c, id, Intent(c, MainActivity::class.java)))
                return v
            }
            v.setTextViewText(R.id.name, Words.title(c, wall.title))
            // Both are there, and the layout shows the one for the day or for the night.
            Previews.of(c, wall.id, dark = false)?.let { v.setImageViewBitmap(R.id.light, it) }
            Previews.of(c, wall.id, dark = true)?.let { v.setImageViewBitmap(R.id.dark, it) }
            v.setOnClickPendingIntent(R.id.all, Widgets.press(c, id, Asked.wall(c, wall.id)))
            return v
        }
    }
}

/** Chooses the wall of a widget. */
class WidgetActivity : ComponentActivity() {
    override fun onCreate(saved: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(saved)
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        setResult(Activity.RESULT_CANCELED)
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()
        val walls = Destination.now(this)?.walls?.filter { it.path.isEmpty() } ?: emptyList()
        setContent {
            Theme {
                Over(stringResource(R.string.choose_a_wall), ::finish) {
                    if (walls.isEmpty()) Centred { Text(stringResource(R.string.open_first)) }
                    LazyColumn {
                        items(walls, { it.id }) { p ->
                            PlaceRow(p) {
                                WallWidget.choose(this@WidgetActivity, id, p.id)
                                AppWidgetManager.getInstance(this@WidgetActivity).updateAppWidget(id, WallWidget.view(this@WidgetActivity, id))
                                setResult(Activity.RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
                                finish()
                            }
                        }
                    }
                }
            }
        }
    }
}

/** The ways to keep something, on the home screen. */
class CaptureWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, all: AppWidgetManager, ids: IntArray) = all.updateAppWidget(ids, view(c))

    companion object {
        fun view(c: Context) = RemoteViews(c.packageName, R.layout.widget_capture).apply {
            for ((n, pair) in listOf(R.id.text to Way.text, R.id.photo to Way.photo, R.id.camera to Way.camera, R.id.voice to Way.voice).withIndex()) {
                setOnClickPendingIntent(pair.first, Widgets.press(c, 1000 + n, Asked.capture(c, pair.second)))
            }
        }
    }
}

/** A tile among the quick settings: something to keep, from anywhere. */
class CaptureTile : TileService() {
    override fun onClick() {
        val i = Asked.capture(this, Way.text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        unlockAndRun {
            @Suppress("DEPRECATION", "StartActivityAndCollapseDeprecated")
            if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(Widgets.press(this, 999, i)) else startActivityAndCollapse(i)
        }
    }
}

/** What a long press on the app's icon offers, and the walls the share menu puts beside one's friends. */
object Shortcuts {
    fun publish(c: Context, walls: List<Destination.Place>) {
        val all = c.getSystemService(ShortcutManager::class.java) ?: return
        fun shortcut(id: String, name: String, icon: Int, i: Intent, rank: Int, isWall: Boolean) = ShortcutInfo.Builder(c, id)
            .setShortLabel(name.take(40)).setIcon(Icon.createWithResource(c, icon)).setIntent(i).setRank(rank).apply {
                if (isWall) setCategories(setOf("app.opentodo.wall.PLACE"))
                if (isWall && Build.VERSION.SDK_INT >= 29) setLongLived(true)
            }.build()
        val ways = listOf(Way.text, Way.camera).mapIndexed { n, w -> shortcut("way-${w.name}", c.getString(w.title), w.icon, Asked.capture(c, w), n, false) }
        val places = walls.take(2).mapIndexed { n, p -> shortcut(p.id, Words.title(c, p.title), R.drawable.ic_wall, Asked.wall(c, p.id), 2 + n, true) }
        try { all.dynamicShortcuts = ways + places } catch (_: IllegalStateException) {} // asked too often while the app is away
    }
}

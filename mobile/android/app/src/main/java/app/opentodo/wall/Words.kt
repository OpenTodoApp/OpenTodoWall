package app.opentodo.wall

import android.content.Context
import android.text.format.DateUtils
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Refusal
import app.opentodo.wall.core.Store
import app.opentodo.wall.core.Sync
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.bare
import app.opentodo.wall.core.headline
import app.opentodo.wall.core.isColumn

/** What is said in more than one place. */
object Words {
    fun title(c: Context, title: String): String = title.ifEmpty { c.getString(R.string.untitled) }

    fun name(type: String): Int = when (type) {
        Kinds.note -> R.string.note
        Kinds.task -> R.string.task
        Kinds.link -> R.string.link
        Kinds.image -> R.string.picture
        Kinds.palette -> R.string.palette
        Kinds.ink -> R.string.drawing
        Kinds.wall -> R.string.wall
        Kinds.zone -> R.string.section
        Kinds.table -> R.string.table
        Kinds.file -> R.string.file
        else -> R.string.card
    }

    /** A card, for somebody who listens. */
    fun spoken(c: Context, card: Card, store: Store): String {
        val words = when (card.type) {
            Kinds.wall -> title(c, store.title(card.to))
            Kinds.link -> "${card.text} ${card.headline ?: ""}"
            else -> bare(listOf(card.text, card.caption).filter { it.isNotEmpty() }.joinToString(", "))
        }
        val done = if (card.type == Kinds.task && card.done) c.getString(R.string.done) else ""
        return listOf(c.getString(if (card.isColumn) R.string.column else name(card.type)), done, words.replace("\t", ", ").take(400)).filter { it.isNotEmpty() }.joinToString(", ")
    }

    fun refusal(e: Refusal): Int = when (e.code) {
        "wrong_code" -> R.string.wrong_code
        "set_up" -> R.string.already_set_up
        "wrong_sign_in" -> R.string.wrong_sign_in
        "email" -> R.string.write_an_email
        "name" -> R.string.write_a_name
        "password" -> R.string.choose_a_password
        "slow_down" -> R.string.slow_down
        "demo_many" -> R.string.demo_many
        "demo_full" -> R.string.demo_full
        "signed_out" -> R.string.signed_out
        else -> R.string.cannot_be_reached
    }

    fun sync(s: Sync.State): Pair<Int, Int> = when (s) {
        Sync.State.saved -> R.string.saved to R.drawable.ic_cloud
        Sync.State.saving -> R.string.saving to R.drawable.ic_cloud
        Sync.State.offline -> R.string.offline to R.drawable.ic_cloud_off
        Sync.State.noRoom -> R.string.no_room to R.drawable.ic_alert
        Sync.State.signedOut -> R.string.signed_out to R.drawable.ic_alert
    }

    fun ago(c: Context, ms: Long): String = if (ms <= 0) "" else if (System.currentTimeMillis() - ms < 60_000) c.getString(R.string.just_now) else DateUtils.getRelativeTimeSpanString(ms, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
}

package app.opentodo.wall

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.GeneralSecurityException
import java.security.Key
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec

/**
 * The sign-in, and the key that only adds, which the share menu and the widgets use. They are kept encrypted, with a key that
 * never leaves the phone's own store, and are in no backup.
 */
class Secrets(c: Context) {
    private val kept = c.getSharedPreferences("secrets", Context.MODE_PRIVATE)

    operator fun get(name: String): String? {
        val all = Base64.decode(kept.getString(name, null) ?: return null, Base64.NO_WRAP)
        return try {
            val cipher = Cipher.getInstance(WAY)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, all, 0, 12))
            cipher.doFinal(all, 12, all.size - 12).decodeToString()
        } catch (_: GeneralSecurityException) {
            null // the phone lost its key, as after a repair: one signs in again
        }
    }

    operator fun set(name: String, value: String?) {
        if (value == null) return kept.edit().remove(name).apply()
        val cipher = Cipher.getInstance(WAY)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        kept.edit().putString(name, Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()), Base64.NO_WRAP)).apply()
    }

    companion object {
        const val SESSION = "session"
        const val KEY = "phone"
        private const val WAY = "AES/GCM/NoPadding"

        /** The phone's store; the tests have none. */
        var key: () -> Key = {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            store.getKey("wall", null) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(
                    KeyGenParameterSpec.Builder("wall", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build(),
                )
                generateKey()
            }
        }
    }
}

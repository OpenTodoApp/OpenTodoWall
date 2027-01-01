package app.opentodo.wall

import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.text.format.DateFormat
import androidx.annotation.RequiresApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.File
import java.io.IOException
import java.util.Date
import java.util.Locale
import kotlin.coroutines.resume
import kotlin.math.log10
import kotlin.math.pow
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** Records what one says, and writes it down when the phone can do that by itself: no sound leaves it for that. */
class Voice(private val c: Context) {
    var isOn by mutableStateOf(false)
        private set
    var isWriting by mutableStateOf(false)
        private set
    var problem by mutableIntStateOf(0)
        private set
    var levels by mutableStateOf(emptyList<Float>())
        private set
    var seconds by mutableIntStateOf(0)
        private set
    private var recorder: MediaRecorder? = null
    private var file: File? = null
    private var hearing: Job? = null

    fun refuse() {
        isOn = true
        problem = R.string.no_microphone
    }

    fun begin() {
        if (recorder != null) return
        isOn = true
        problem = 0
        levels = emptyList()
        seconds = 0
        val now = Date()
        val to = Incoming.place(c, "${c.getString(R.string.voice)} ${DateFormat.format("d MMM HH.mm", now)}.m4a")
        @Suppress("DEPRECATION")
        val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(c) else MediaRecorder()
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioSamplingRate(44_100)
            r.setAudioEncodingBitRate(64_000)
            r.setOutputFile(to.path)
            r.prepare()
            r.start()
        } catch (_: Exception) { // the microphone is taken, or there is none
            r.release()
            problem = R.string.recording_failed
            return
        }
        recorder = r
        file = to
        val start = System.nanoTime()
        hearing = MainScope().launch {
            while (isActive) {
                delay(60)
                val loud = 20 * log10(maxOf(1, r.maxAmplitude) / 32_767.0)
                levels = (levels + 10.0.pow(loud / 34).toFloat()).takeLast(60)
                seconds = ((System.nanoTime() - start) / 1_000_000_000).toInt()
            }
        }
    }

    private fun stop(): File? {
        hearing?.cancel()
        val r = recorder ?: return null
        recorder = null
        return try { r.stop(); file } catch (_: RuntimeException) { null /* nothing was heard yet */ } finally { r.release() }
    }

    /** Ends the recording: the sound, and the words in it when the phone can tell them. */
    suspend fun end(): Pair<File, String>? {
        val sound = stop()
        isWriting = sound != null
        val words = if (sound != null && Build.VERSION.SDK_INT >= 33) withTimeoutOrNull(60_000) { words(sound) } ?: "" else ""
        isWriting = false
        isOn = false
        return sound?.let { it to words }
    }

    fun drop() {
        stop()?.delete()
        isOn = false
        isWriting = false
        problem = 0
    }

    @RequiresApi(33)
    private suspend fun words(sound: File): String {
        if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(c)) return ""
        val (raw, rate) = withContext(Dispatchers.IO) { plain(sound) } ?: return ""
        val from = ParcelFileDescriptor.open(raw, ParcelFileDescriptor.MODE_READ_ONLY)
        val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(c)
        try {
            return suspendCancellableCoroutine { done ->
                val said = StringBuilder()
                fun end(words: String) { if (done.isActive) done.resume(words) }
                fun heard(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { said.append(if (said.isEmpty()) "" else " ").append(it) }
                r.setRecognitionListener(object : RecognitionListener {
                    override fun onResults(b: Bundle?) { if (said.isEmpty()) heard(b); end("$said") }
                    override fun onSegmentResults(b: Bundle) { heard(b) }
                    override fun onEndOfSegmentedSession() = end("$said")
                    override fun onError(e: Int) = end("$said")
                    override fun onPartialResults(b: Bundle?) {}
                    override fun onReadyForSpeech(b: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(v: Float) {}
                    override fun onBufferReceived(b: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onEvent(t: Int, b: Bundle?) {}
                })
                r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag())
                    putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, from)
                    putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
                    putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
                    putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, rate)
                    putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)
                    putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)
                })
            }
        } finally {
            r.destroy()
            from.close()
            raw.delete()
        }
    }

    /** The sound as plain samples, and how many there are in a second. */
    private fun plain(sound: File): Pair<File, Int>? {
        val from = MediaExtractor()
        var codec: MediaCodec? = null
        try {
            from.setDataSource(sound.path)
            val format = from.getTrackFormat(0)
            from.selectTrack(0)
            val d = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME) ?: return null)
            codec = d
            d.configure(format, null, null, 0)
            d.start()
            val to = File(c.cacheDir, "voice.raw")
            val info = MediaCodec.BufferInfo()
            to.outputStream().buffered().use { out ->
                while (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM == 0) {
                    val i = d.dequeueInputBuffer(10_000)
                    if (i >= 0) {
                        val n = from.readSampleData(d.getInputBuffer(i)!!, 0)
                        if (n < 0) d.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM) else {
                            d.queueInputBuffer(i, 0, n, from.sampleTime, 0)
                            from.advance()
                        }
                    }
                    val o = d.dequeueOutputBuffer(info, 10_000)
                    if (o >= 0) {
                        val some = ByteArray(info.size)
                        d.getOutputBuffer(o)!!.get(some)
                        out.write(some)
                        d.releaseOutputBuffer(o, false)
                    }
                }
            }
            return to to format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        } catch (_: IOException) {
            return null
        } catch (_: IllegalStateException) {
            return null
        } finally {
            codec?.release()
            from.release()
        }
    }
}

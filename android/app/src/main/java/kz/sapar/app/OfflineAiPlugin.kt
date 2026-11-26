package kz.sapar.app

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kz.sapar.app.offlineai.OfflineAiEngine
import java.io.File
import java.util.concurrent.Executors

/**
 * Capacitor bridge for the on-device review extractor. JS side: `src/lib/offline-ai.ts`.
 *
 * The plugin only moves text in and the raw model answer out. The answer is parsed and validated in
 * TypeScript, the model never decides anything about routes or prices.
 */
@CapacitorPlugin(name = "OfflineAi")
class OfflineAiPlugin : Plugin() {
    private val worker = Executors.newSingleThreadExecutor()
    private var engine: OfflineAiEngine? = null

    private fun modelFile(): File = File(context.filesDir, "models/$MODEL_NAME")

    /** Where the model is: the app's own folder first, then a file pushed with `adb push` (development only). */
    private fun existingModel(): File? =
        listOf(modelFile(), File(DEV_MODEL_PATH)).firstOrNull { it.isFile && it.length() > 0 }

    private fun supported() = Build.SUPPORTED_ABIS.contains("arm64-v8a")

    @PluginMethod
    fun status(call: PluginCall) {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mem = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val state = when {
            !supported() -> "unsupported"
            existingModel() == null -> "absent"
            else -> "ready"
        }
        call.resolve(
            JSObject()
                .put("state", state)
                .put("ramMb", mem.totalMem / MB)
                .put("freeMb", mem.availMem / MB)
                .put("loaded", engine?.isLoaded == true),
        )
    }

    @PluginMethod
    fun extract(call: PluginCall) {
        val text = call.getString("text")
        if (text.isNullOrBlank()) return call.reject("text is empty")
        if (!supported()) return call.reject("unsupported")
        val model = existingModel() ?: return call.reject("model is absent")
        worker.execute {
            try {
                val current = engine ?: OfflineAiEngine(model.path, context.cacheDir.path).also { engine = it }
                val loadMs = current.load()
                val started = System.nanoTime()
                val raw = current.extract(PROMPT_PREFIX + text.trim())
                call.resolve(
                    JSObject()
                        .put("raw", raw)
                        .put("loadMs", loadMs)
                        .put("answerMs", (System.nanoTime() - started) / 1_000_000),
                )
            } catch (t: Throwable) {
                call.reject("extract failed: ${t.message}")
            }
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        worker.execute {
            engine?.unload()
            engine = null
            modelFile().delete()
            call.resolve()
        }
    }

    /** The download (with SHA-256 check and progress) belongs to N6; until then the model is pushed with adb. */
    @PluginMethod
    fun download(call: PluginCall) {
        call.unimplemented("download is not implemented yet")
    }

    /** The model must not stay in memory while the app is in the background. */
    override fun handleOnStop() {
        worker.execute {
            engine?.unload()
            engine = null
        }
    }

    private companion object {
        const val MB = 1024L * 1024L
        const val MODEL_NAME = "gemma270.litertlm"
        const val DEV_MODEL_PATH = "/data/local/tmp/llm/$MODEL_NAME"
        const val PROMPT_PREFIX = "REPORT: "
    }
}

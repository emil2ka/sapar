package kz.sapar.app.offlineai

import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig

/**
 * Thin wrapper around LiteRT-LM for the on-device review extractor (Gemma 3 270M).
 *
 * Plain Kotlin on purpose: no Capacitor and no Android classes, so the same file runs inside the
 * Capacitor plugin and inside the standalone probe app (`ml/android-probe`).
 *
 * The model only understands text. It returns the raw answer line(s); parsing and validation of the
 * answer happens in TypeScript (`src/domain/offline-ai.ts`).
 */
class OfflineAiEngine(
    private val modelPath: String,
    private val cacheDir: String? = null,
) : AutoCloseable {

    private var engine: Engine? = null

    val isLoaded: Boolean
        @Synchronized get() = engine != null

    /** Loads the model into memory. Slow (up to ~10 s): call off the main thread. Returns the load time in ms. */
    @Synchronized
    fun load(): Long {
        if (engine != null) return 0
        val started = System.nanoTime()
        val config = EngineConfig(
            modelPath = modelPath,
            backend = Backend.CPU(),
            cacheDir = cacheDir,
        )
        val created = Engine(config)
        created.initialize()
        engine = created
        return (System.nanoTime() - started) / 1_000_000
    }

    /**
     * One review in, the raw model answer out. A fresh conversation per call keeps requests independent:
     * no history may leak from one review to the next.
     */
    @Synchronized
    fun extract(prompt: String): String {
        val current = engine ?: error("model is not loaded")
        current.createConversation().use { conversation ->
            return conversation.sendMessage(prompt).toString().trim()
        }
    }

    /** Releases the native memory (called when the app goes to the background). */
    @Synchronized
    fun unload() {
        engine?.close()
        engine = null
    }

    override fun close() = unload()
}

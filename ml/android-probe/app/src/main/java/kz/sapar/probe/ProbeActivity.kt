package kz.sapar.probe

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Debug
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kz.sapar.app.offlineai.OfflineAiEngine
import java.io.File
import java.util.concurrent.Executors

/**
 * N3 probe: loads the .litertlm model and answers "REPORT: <text>" prompts, printing load time,
 * answer time and memory. Throwaway tool, not shipped; the real UI is the Capacitor app.
 *
 * Put the model at /data/local/tmp/llm/gemma270.litertlm (adb push) or into this app's external files dir.
 */
class ProbeActivity : Activity() {
    private lateinit var output: TextView
    private lateinit var input: EditText
    private var engine: OfflineAiEngine? = null
    private val worker = Executors.newSingleThreadExecutor()

    private val samples = listOf(
        "Парковка забита, ждали минут сорок, туалет закрыт",
        "Дорога на Кольсай перекрыта, развернулись и уехали",
        "Көлге кіру 5000 теңге болды, күтпеген баға",
        "Жел қатты, холодно, но виды ОГОНЬ",
        "Всё отлично, очередей не было, чисто",
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 48, 24, 24)
        }
        input = EditText(this).apply { setText(samples[0]) }
        val load = Button(this).apply { text = "Load model"; setOnClickListener { run { loadModel() } } }
        val ask = Button(this).apply { text = "Run this review"; setOnClickListener { run { ask(input.text.toString()) } } }
        val five = Button(this).apply { text = "Run 5 samples"; setOnClickListener { run { samples.forEach { ask(it) } } } }
        val unload = Button(this).apply { text = "Unload"; setOnClickListener { run { unload() } } }
        output = TextView(this).apply { textSize = 12f; setTextIsSelectable(true) }
        val scroll = ScrollView(this).apply { addView(output) }
        listOf(input, load, ask, five, unload).forEach { root.addView(it) }
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)

        val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mem = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        log("${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), ABI ${Build.SUPPORTED_ABIS.joinToString()}")
        log("RAM total ${mem.totalMem / MB} MB, free ${mem.availMem / MB} MB")
        log("model search: ${candidates().joinToString { it.path }}")
    }

    private fun candidates() = listOfNotNull(
        getExternalFilesDir(null)?.let { File(it, "gemma270.litertlm") },
        File("/data/local/tmp/llm/gemma270.litertlm"),
    )

    private fun loadModel() {
        if (engine?.isLoaded == true) return log("already loaded")
        val file = candidates().firstOrNull { it.exists() } ?: return log("MODEL NOT FOUND, adb push it first")
        log("loading ${file.path} (${file.length() / MB} MB) ...")
        val created = OfflineAiEngine(file.path, cacheDir?.path)
        val ms = created.load()
        engine = created
        log("loaded in $ms ms; ${memoryLine()}")
    }

    private fun ask(text: String) {
        if (engine?.isLoaded != true) loadModel()
        val e = engine ?: return
        val started = System.nanoTime()
        val answer = e.extract("REPORT: ${text.trim()}")
        val ms = (System.nanoTime() - started) / 1_000_000
        log("> $text\n< ${answer.replace("\n", " / ")}\n  $ms ms; ${memoryLine()}")
    }

    private fun unload() {
        engine?.unload()
        engine = null
        log("unloaded; ${memoryLine()}")
    }

    private fun memoryLine(): String {
        val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mem = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val pss = Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss / 1024
        return "free RAM ${mem.availMem / MB} MB, app PSS $pss MB"
    }

    private fun run(block: () -> Unit) {
        worker.execute {
            try {
                block()
            } catch (t: Throwable) {
                log("ERROR ${t.javaClass.simpleName}: ${t.message}")
            }
        }
    }

    private fun log(line: String) {
        runOnUiThread { output.append(line + "\n\n") }
        android.util.Log.i("SaparProbe", line)
    }

    override fun onDestroy() {
        engine?.unload()
        worker.shutdown()
        super.onDestroy()
    }

    private companion object {
        const val MB = 1024L * 1024L
    }
}

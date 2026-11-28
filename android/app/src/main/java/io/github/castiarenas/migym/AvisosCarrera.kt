package io.github.castiarenas.migym

import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import android.util.Log
import java.util.Locale

/** Voz (TextToSpeech en español rioplatense) y vibración de la carrera. Se usa desde el hilo principal del servicio. */
class AvisosCarrera(ctx: Context) : TextToSpeech.OnInitListener {
    private val app = ctx.applicationContext
    private val tts = TextToSpeech(app, this)
    private var listo = false
    private var cerrado = false

    // Lo que se pidió decir antes de que el motor de voz terminara de iniciar (con la hora del pedido).
    private val pendientes = ArrayList<Pair<String, Long>>()

    override fun onInit(status: Int) {
        if (cerrado) return
        if (status != TextToSpeech.SUCCESS) {
            Log.w(TAG, "TextToSpeech no disponible ($status)")
            return
        }
        @Suppress("DEPRECATION")
        val ar = Locale("es", "AR")
        val r = tts.setLanguage(ar)
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
            @Suppress("DEPRECATION")
            tts.setLanguage(Locale("es"))
        }
        // Guía de navegación: baja el volumen de la música mientras habla, en vez de cortarla.
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        listo = true
        val ahora = SystemClock.elapsedRealtime()
        // Lo viejo ya no sirve (una cuenta "3" dicha a los 4 s confunde): solo lo de los últimos 2 s.
        pendientes.filter { ahora - it.second <= VIGENCIA_PENDIENTE_MS }.forEach { hablar(it.first) }
        pendientes.clear()
    }

    fun decir(texto: String) {
        if (cerrado) return
        if (!listo) {
            pendientes.add(texto to SystemClock.elapsedRealtime())
            return
        }
        hablar(texto)
    }

    fun vibrar() {
        try {
            val v: Vibrator? = if (Build.VERSION.SDK_INT >= 31) {
                app.getSystemService(VibratorManager::class.java)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                app.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (v == null || !v.hasVibrator()) return
            if (Build.VERSION.SDK_INT >= 26) {
                v.vibrate(VibrationEffect.createWaveform(PATRON_VIBRACION, -1))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(PATRON_VIBRACION, -1)
            }
        } catch (e: Exception) {
            Log.w(TAG, "No se pudo vibrar: ${e.message}")
        }
    }

    /** Aviso del registro (km, intervalo, fin de intervalos, objetivo). */
    fun avisar(a: RegistroCarrera.Aviso) {
        when (a) {
            is RegistroCarrera.Aviso.Km -> decir(textoKm(a.n, a.ritmoSKm))
            is RegistroCarrera.Aviso.CambioIntervalo -> {
                vibrar()
                decir(textoIntervalo(a.tipo, a.s))
            }
            RegistroCarrera.Aviso.FinIntervalos -> {
                vibrar()
                decir(TEXTO_FIN_INTERVALOS)
            }
            RegistroCarrera.Aviso.ObjetivoCumplido -> decir(TEXTO_OBJETIVO)
        }
    }

    fun cerrar() {
        cerrado = true
        pendientes.clear()
        try {
            tts.stop()
            tts.shutdown()
        } catch (_: Exception) {
        }
    }

    private fun hablar(texto: String) {
        tts.speak(texto, TextToSpeech.QUEUE_ADD, null, "rumbo-${SystemClock.elapsedRealtime()}")
    }

    companion object {
        private const val TAG = "RumboCarrera"
        private const val VIGENCIA_PENDIENTE_MS = 2000L
        val PATRON_VIBRACION = longArrayOf(0, 300, 150, 300)

        const val TEXTO_YA = "¡Ya!"
        const val TEXTO_PAUSA = "Pausa"
        const val TEXTO_SEGUIMOS = "Seguimos"
        const val TEXTO_FIN_INTERVALOS = "Terminaste el entrenamiento de hoy"
        const val TEXTO_OBJETIVO = "Llegaste a tu objetivo"

        private fun plural(n: Int, uno: String, varios: String) = if (n == 1) "1 $uno" else "$n $varios"

        /** "Kilómetro N. Ritmo M minutos S segundos." */
        fun textoKm(n: Int, ritmoSKm: Int): String {
            val m = ritmoSKm / 60
            val s = ritmoSKm % 60
            val seg = if (s == 0) "" else " ${plural(s, "segundo", "segundos")}"
            return "Kilómetro $n. Ritmo ${plural(m, "minuto", "minutos")}$seg."
        }

        fun nombreIntervalo(tipo: String) = when (tipo) {
            "correr" -> "Correr"
            "caminar" -> "Caminar"
            "suave" -> "Trote suave"
            "rapido" -> "Rápido"
            else -> tipo.replaceFirstChar { it.uppercase() }
        }

        /** "Correr 1 minuto", "Caminar 1 minuto 30", "Trote suave 5 minutos", "Rápido 3 minutos", "Caminar 30 segundos". */
        fun duracionHablada(s: Int): String {
            val m = s / 60
            val r = s % 60
            return when {
                m == 0 -> plural(r, "segundo", "segundos")
                r == 0 -> plural(m, "minuto", "minutos")
                else -> "${plural(m, "minuto", "minutos")} $r"
            }
        }

        fun textoIntervalo(tipo: String, s: Int) = "${nombreIntervalo(tipo)} ${duracionHablada(s)}"
    }
}

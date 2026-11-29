package io.github.castiarenas.migym

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Configuración de una carrera, tal como la devuelve `POST /api/carreras/iniciar`. */
class ConfigCarrera(
    val id: String,
    val persona: String?,
    val modo: String,
    val objetivoJson: JSONObject?,
    val planId: String?,
    val planDia: Int?,
    val intervalos: List<RegistroCarrera.Intervalo>,
) {
    val objetivo: RegistroCarrera.Objetivo?
        get() = objetivoJson?.let { o ->
            val tipo = o.optString("tipo")
            val valor = o.optDouble("valor")
            if (tipo.isNotEmpty() && !valor.isNaN()) RegistroCarrera.Objetivo(tipo, valor) else null
        }

    companion object {
        /** Lee la configuración; null si el texto no es un objeto JSON. Un id que no es UUID se reemplaza por uno nuevo. */
        fun desdeJson(texto: String?): ConfigCarrera? {
            val o = try {
                JSONObject(texto ?: return null)
            } catch (_: Exception) {
                return null
            }
            val id = o.optString("id").takeIf { ArchivoCarrera.idValido(it) } ?: UUID.randomUUID().toString()
            val objetivo = o.optJSONObject("objetivo")?.let { j ->
                val valor = j.optDouble("valor")
                if (j.optString("tipo").isEmpty() || valor.isNaN()) null else JSONObject().put("tipo", j.optString("tipo")).put("valor", j.get("valor"))
            }
            val intervalos = ArrayList<RegistroCarrera.Intervalo>()
            val arr: JSONArray? = o.optJSONArray("intervalos")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val iv = arr.optJSONObject(i) ?: continue
                    val s = iv.optInt("s", 0)
                    if (s > 0) intervalos.add(RegistroCarrera.Intervalo(iv.optString("tipo", "correr"), s))
                }
            }
            return ConfigCarrera(
                id = id,
                persona = o.optString("persona").takeIf { !o.isNull("persona") && it.isNotEmpty() },
                modo = o.optString("modo").takeIf { it.isNotEmpty() } ?: "libre",
                objetivoJson = objetivo,
                planId = o.optString("plan_id").takeIf { !o.isNull("plan_id") && it.isNotEmpty() },
                planDia = if (o.isNull("plan_dia") || !o.has("plan_dia")) null else o.optInt("plan_dia"),
                intervalos = intervalos,
            )
        }
    }
}

/**
 * Servicio en primer plano (tipo location) que registra la carrera: GPS cada 2 s, archivo JSONL, voz y la
 * notificación fija con Pausa/Terminar. El estado vive en el companion (mismo proceso que el puente JS), protegido
 * por `lock`; los callbacks de GPS y los relojes corren en el hilo principal y el puente llama desde su propio hilo.
 */
class ServicioCarrera : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var ubicacion: LocationManager
    private lateinit var avisos: AvisosCarrera
    private var wakeLock: PowerManager.WakeLock? = null
    private var enPrimerPlano = false
    private var gpsPedido = false
    private var miSesion: Sesion? = null
    private var ticks = 0

    private val gps = object : LocationListener {
        override fun onLocationChanged(loc: Location) = alPunto(loc)

        // Se implementan todos: en Android 10 o menos la interfaz no trae métodos por defecto (AbstractMethodError).
        override fun onProviderEnabled(provider: String) {}

        override fun onProviderDisabled(provider: String) {}

        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
    }

    private val reloj = object : Runnable {
        override fun run() {
            alSegundo()
            handler.postDelayed(this, 1000L)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        servicio = this
        ubicacion = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        avisos = AvisosCarrera(this)
        crearCanal()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACCION_INICIAR -> alIniciar()
            ACCION_PAUSA -> pausar()
            ACCION_REANUDAR -> reanudar()
            ACCION_TERMINAR -> terminar()
        }
        // Sin carrera no hay nada que hacer (por ejemplo, una acción vieja de la notificación): el servicio no queda vivo.
        if (intent?.action != ACCION_INICIAR && synchronized(lock) { sesion } == null) detener()
        // Si Android mata el proceso no se relanza: el archivo `en-curso-` queda y el servidor lo trae como huérfana.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        servicio = null
        liberar()
        avisos.cerrar()
        synchronized(lock) {
            // Destruido sin Terminar (lo paró el sistema): se cierra el archivo sin renombrar, queda como huérfana.
            val s = sesion
            if (s != null && s === miSesion) {
                s.archivo?.cerrar()
                sesion = null
            }
        }
        super.onDestroy()
    }

    private fun alIniciar() {
        val s = synchronized(lock) { sesion }
        if (!enPrimerPlano) {
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    startForeground(ID_NOTIFICACION, notificacion(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
                } else {
                    startForeground(ID_NOTIFICACION, notificacion())
                }
                enPrimerPlano = true
                inicioPendiente = false
            } catch (e: Exception) {
                inicioPendiente = false
                Log.e(TAG, "No se pudo pasar a primer plano: ${e.message}")
                cancelar(s)
                return
            }
        }
        if (s == null) {
            detener()
            return
        }
        if (miSesion === s) return
        miSesion = s
        wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RumboFit:carrera")
            .apply {
                setReferenceCounted(false)
                acquire(TOPE_WAKE_LOCK_MS)
            }
        try {
            ubicacion.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 0f, gps, Looper.getMainLooper())
            gpsPedido = true
        } catch (e: SecurityException) {
            Log.e(TAG, "Sin permiso de ubicación: ${e.message}")
            cancelar(s)
            return
        } catch (e: IllegalArgumentException) {
            Log.e(TAG, "Sin GPS: ${e.message}")
            cancelar(s)
            return
        }
        cuentaRegresiva(s, 3)
        handler.removeCallbacks(reloj)
        handler.postDelayed(reloj, 1000L)
    }

    // "3", "2", "1" un segundo cada uno y después "¡Ya!": recién ahí se escribe la cabecera y cuentan los puntos.
    private fun cuentaRegresiva(s: Sesion, n: Int) {
        val sigue = synchronized(lock) {
            if (sesion !== s || s.fase != FASE_CUENTA) return@synchronized false
            if (n > 0) s.cuenta = n
            true
        }
        if (!sigue) return
        if (n > 0) {
            avisos.decir(n.toString())
            actualizarNotificacion()
            handler.postDelayed({ cuentaRegresiva(s, n - 1) }, 1000L)
        } else {
            arrancar(s)
        }
    }

    private fun arrancar(s: Sesion) {
        val t = System.currentTimeMillis()
        val ok = synchronized(lock) {
            if (sesion !== s || s.fase != FASE_CUENTA) return
            try {
                val a = ArchivoCarrera.abrir(this, s.config.id)
                a.inicio(s.config, t)
                s.archivo = a
                s.tInicio = t
                s.cuenta = null
                s.fase = FASE_CORRIENDO
                s.registro.iniciar(t)
                true
            } catch (e: Exception) {
                Log.e(TAG, "No se pudo crear el archivo de la carrera: ${e.message}")
                false
            }
        }
        if (!ok) {
            cancelar(s)
            return
        }
        avisos.decir(AvisosCarrera.TEXTO_YA)
        repartirAvisos(s)
        actualizarNotificacion()
    }

    private fun alPunto(loc: Location) {
        // Hora del fix en el reloj del sistema (el mismo que usan pausa/reanudar), corrigiendo la demora de entrega.
        val edadMs = (SystemClock.elapsedRealtimeNanos() - loc.elapsedRealtimeNanos) / 1_000_000L
        val t = System.currentTimeMillis() - edadMs.coerceAtLeast(0L)
        val precision = if (loc.hasAccuracy()) loc.accuracy else null
        val s = synchronized(lock) {
            val s = sesion ?: return
            s.ultimoFix = SystemClock.elapsedRealtime()
            s.ultimaPrecision = precision
            val a = s.archivo
            if (a == null || (s.fase != FASE_CORRIENDO && s.fase != FASE_PAUSADA)) return
            // El servidor descarta puntos anteriores a la cabecera o que no avanzan en el tiempo.
            if (t < s.tInicio || t <= s.ultimoT) return
            s.ultimoT = t
            val pausa = s.fase == FASE_PAUSADA
            try {
                a.punto(t, loc.latitude, loc.longitude, precision, pausa)
            } catch (e: Exception) {
                Log.e(TAG, "No se pudo escribir el punto: ${e.message}")
            }
            if (!pausa) s.registro.punto(t, loc.latitude, loc.longitude, precision)
            s
        }
        repartirAvisos(s)
    }

    private fun alSegundo() {
        val s = synchronized(lock) {
            val s = sesion ?: return
            if (s.fase == FASE_CORRIENDO) s.registro.revisar(System.currentTimeMillis())
            try {
                s.archivo?.syncSiToca()
            } catch (_: Exception) {
            }
            s
        }
        repartirAvisos(s)
        if (++ticks % 5 == 0) actualizarNotificacion()
    }

    private fun repartirAvisos(s: Sesion) {
        val lista = synchronized(lock) { ArrayList(s.avisos).also { s.avisos.clear() } }
        lista.forEach { avisos.avisar(it) }
    }

    /** Pausa / reanudar / terminar desde el puente: la voz y la notificación van al hilo principal. */
    private fun alCambiar(texto: String?) {
        handler.post {
            texto?.let { avisos.decir(it) }
            actualizarNotificacion()
        }
    }

    private fun cancelar(s: Sesion?) {
        synchronized(lock) {
            if (s != null && sesion === s) {
                s.archivo?.cerrar()
                sesion = null
            }
        }
        detener()
    }

    /** Suelta GPS, wake lock y relojes y saca el servicio de primer plano. Hilo principal. */
    private fun detener() {
        liberar()
        // Android 8/9 mata la app si un servicio pedido con startForegroundService se detiene sin haber llamado a
        // startForeground (por ejemplo, Terminar durante la cuenta antes de que llegue ACCION_INICIAR).
        if (!enPrimerPlano && inicioPendiente) {
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    startForeground(ID_NOTIFICACION, notificacion(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
                } else {
                    startForeground(ID_NOTIFICACION, notificacion())
                }
            } catch (e: Exception) {
                Log.w(TAG, "startForeground antes de detener: ${e.message}")
            }
            inicioPendiente = false
        }
        enPrimerPlano = false
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    /** `detener` en el hilo principal, esperando a que termine (el puente llama desde su propio hilo). */
    private fun detenerYEsperar() {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            detener()
            return
        }
        val listo = CountDownLatch(1)
        handler.post {
            try {
                detener()
            } finally {
                listo.countDown()
            }
        }
        listo.await(2, TimeUnit.SECONDS)
    }

    private fun liberar() {
        handler.removeCallbacksAndMessages(null)
        if (gpsPedido) {
            try {
                ubicacion.removeUpdates(gps)
            } catch (_: Exception) {
            }
            gpsPedido = false
        }
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    private fun crearCanal() {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CANAL, "Carrera en curso", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Distancia y tiempo mientras corrés"
                setShowBadge(false)
            },
        )
    }

    private fun actualizarNotificacion() {
        if (!enPrimerPlano) return
        try {
            getSystemService(NotificationManager::class.java).notify(ID_NOTIFICACION, notificacion())
        } catch (e: Exception) {
            Log.w(TAG, "No se pudo actualizar la notificación: ${e.message}")
        }
    }

    private fun notificacion(): Notification {
        val (texto, pausada) = synchronized(lock) {
            val s = sesion
            if (s == null || s.fase == FASE_CUENTA) {
                "Preparando la carrera…" to false
            } else {
                val e = s.registro.estado(System.currentTimeMillis())
                val km = String.format(LOCALE_AR, "%.1f", e.distanciaM / 1000.0)
                val pausada = s.fase == FASE_PAUSADA
                "${if (pausada) "En pausa" else "Corriendo"} · $km km · ${reloj(e.segundos)}" to pausada
            }
        }
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CANAL) else @Suppress("DEPRECATION") Notification.Builder(this)
        val icono = Icon.createWithResource(this, R.drawable.ic_correr)
        val abrir = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        b.setSmallIcon(R.drawable.ic_correr)
            .setContentTitle("Rumbo Fit")
            .setContentText(texto)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(abrir)
            .addAction(
                Notification.Action.Builder(
                    icono,
                    if (pausada) "Reanudar" else "Pausa",
                    accion(if (pausada) ACCION_REANUDAR else ACCION_PAUSA, 1),
                ).build(),
            )
            .addAction(Notification.Action.Builder(icono, "Terminar", accion(ACCION_TERMINAR, 2)).build())
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return b.build()
    }

    private fun accion(accion: String, codigo: Int): PendingIntent = PendingIntent.getService(
        this, codigo,
        Intent(this, ServicioCarrera::class.java).setAction(accion),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Una carrera: configuración, registro en vivo y archivo. Se toca siempre bajo `lock`. */
    private class Sesion(val config: ConfigCarrera) {
        var fase = FASE_CUENTA
        var cuenta: Int? = 3
        var archivo: ArchivoCarrera? = null
        var tInicio = 0L
        var ultimoT = 0L
        var ultimoFix = 0L
        var ultimaPrecision: Float? = null
        val avisos = ArrayList<RegistroCarrera.Aviso>()
        val registro = RegistroCarrera(config.intervalos, config.objetivo) { avisos.add(it) }
    }

    companion object {
        private const val TAG = "RumboCarrera"
        const val ACCION_INICIAR = "io.github.castiarenas.migym.carrera.INICIAR"
        const val ACCION_PAUSA = "io.github.castiarenas.migym.carrera.PAUSA"
        const val ACCION_REANUDAR = "io.github.castiarenas.migym.carrera.REANUDAR"
        const val ACCION_TERMINAR = "io.github.castiarenas.migym.carrera.TERMINAR"
        private const val CANAL = "carrera"
        private const val ID_NOTIFICACION = 7301
        private const val TOPE_WAKE_LOCK_MS = 6 * 60 * 60 * 1000L
        private const val GPS_VIGENTE_MS = 10_000L

        const val FASE_INACTIVA = "inactiva"
        const val FASE_CUENTA = "cuenta_regresiva"
        const val FASE_CORRIENDO = "corriendo"
        const val FASE_PAUSADA = "pausada"
        const val FASE_TERMINADA = "terminada"

        private val LOCALE_AR: Locale = Locale.forLanguageTag("es-AR")

        private val lock = Any()
        private var sesion: Sesion? = null
        private var terminada: JSONObject? = null

        @Volatile
        private var servicio: ServicioCarrera? = null

        // Se pidió startForegroundService y el servicio todavía no llamó a startForeground.
        @Volatile
        private var inicioPendiente = false

        /** Arranca una carrera (los permisos y el GPS ya los revisó el puente): "ok" | "ya_hay_una" | "sin_permiso". */
        fun iniciar(ctx: Context, config: ConfigCarrera): String {
            synchronized(lock) {
                // También mientras el servicio anterior termina de cerrarse (unos milisegundos después de Terminar).
                if (sesion != null || servicio != null) return "ya_hay_una"
                sesion = Sesion(config)
                terminada = null
            }
            val intent = Intent(ctx, ServicioCarrera::class.java).setAction(ACCION_INICIAR)
            return try {
                inicioPendiente = Build.VERSION.SDK_INT >= 26
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent) else ctx.startService(intent)
                "ok"
            } catch (e: Exception) {
                inicioPendiente = false
                // Android no dejó arrancar el servicio en primer plano (por ejemplo, permiso revocado recién).
                Log.e(TAG, "No se pudo iniciar el servicio: ${e.message}")
                synchronized(lock) { sesion = null }
                "sin_permiso"
            }
        }

        fun pausar() {
            val t = System.currentTimeMillis()
            synchronized(lock) {
                val s = sesion ?: return
                if (s.fase != FASE_CORRIENDO) return
                try {
                    s.archivo?.pausa(t)
                } catch (e: Exception) {
                    Log.e(TAG, "No se pudo escribir la pausa: ${e.message}")
                }
                s.registro.pausar(t)
                s.fase = FASE_PAUSADA
            }
            servicio?.alCambiar(AvisosCarrera.TEXTO_PAUSA)
        }

        fun reanudar() {
            val t = System.currentTimeMillis()
            synchronized(lock) {
                val s = sesion ?: return
                if (s.fase != FASE_PAUSADA) return
                try {
                    s.archivo?.reanudar(t)
                } catch (e: Exception) {
                    Log.e(TAG, "No se pudo escribir reanudar: ${e.message}")
                }
                s.registro.reanudar(t)
                s.fase = FASE_CORRIENDO
            }
            servicio?.alCambiar(AvisosCarrera.TEXTO_SEGUIMOS)
        }

        /**
         * Termina sincrónicamente: escribe `fin`, sincroniza, cierra, renombra a `carrera-<id>.jsonl` y detiene el
         * servicio antes de volver. Devuelve `{"id": …}` o "" si no había carrera (o seguía la cuenta regresiva).
         */
        fun terminar(): String {
            val t = System.currentTimeMillis()
            val id = synchronized(lock) {
                val s = sesion
                sesion = null
                if (s == null) return@synchronized null
                val a = s.archivo
                if (s.fase == FASE_CUENTA || a == null) {
                    null
                } else {
                    a.terminar(t)
                    terminada = estado(s, t).put("fase", FASE_TERMINADA).put("gps", "buscando")
                    s.config.id
                }
            }
            servicio?.detenerYEsperar()
            return if (id == null) "" else JSONObject().put("id", id).toString()
        }

        fun estadoJson(): String = synchronized(lock) {
            val s = sesion
            when {
                s != null -> estado(s, System.currentTimeMillis())
                terminada != null -> terminada!!
                else -> vacio(FASE_INACTIVA)
            }.toString()
        }

        private fun vacio(fase: String) = JSONObject()
            .put("fase", fase).put("id", JSONObject.NULL).put("cuenta", JSONObject.NULL)
            .put("segundos", 0).put("distancia_m", 0.0)
            .put("ritmo_actual_s_km", JSONObject.NULL).put("ritmo_promedio_s_km", JSONObject.NULL)
            .put("intervalo", JSONObject.NULL).put("progreso_objetivo", JSONObject.NULL)
            .put("gps", "buscando")

        private fun estado(s: Sesion, t: Long): JSONObject {
            val e = s.registro.estado(t)
            val bueno = s.ultimoFix > 0 &&
                SystemClock.elapsedRealtime() - s.ultimoFix <= GPS_VIGENTE_MS &&
                (s.ultimaPrecision ?: 0f) <= RegistroCarrera.PRECISION_MAX_M
            return JSONObject()
                .put("fase", s.fase)
                .put("id", s.config.id)
                .put("cuenta", if (s.fase == FASE_CUENTA) s.cuenta ?: JSONObject.NULL else JSONObject.NULL)
                .put("segundos", e.segundos)
                .put("distancia_m", Math.round(e.distanciaM * 10.0) / 10.0)
                .put("ritmo_actual_s_km", e.ritmoActualSKm ?: JSONObject.NULL)
                .put("ritmo_promedio_s_km", e.ritmoPromedioSKm ?: JSONObject.NULL)
                .put(
                    "intervalo",
                    e.intervalo?.let {
                        JSONObject().put("indice", it.indice).put("total", it.total).put("tipo", it.tipo).put("restante_s", it.restanteS)
                    } ?: JSONObject.NULL,
                )
                .put("progreso_objetivo", e.progresoObjetivo ?: JSONObject.NULL)
                .put("gps", if (bueno) "bueno" else "buscando")
        }

        /** "12:40" o "1:02:05". */
        fun reloj(seg: Int): String {
            val h = seg / 3600
            val m = seg % 3600 / 60
            val s = seg % 60
            return if (h > 0) String.format(Locale.ROOT, "%d:%02d:%02d", h, m, s) else String.format(Locale.ROOT, "%d:%02d", m, s)
        }
    }
}

package io.github.castiarenas.migym

import kotlin.math.asin
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Totales en vivo de una carrera (Kotlin puro, sin APIs de Android). El filtro de puntos es el mismo algoritmo que
 * `filtrar` de server/carreras/recorrido.js (el servidor es el canónico: recalcula todo al importar el archivo).
 * Las constantes tienen que coincidir con las del servidor (lo verifica test/android.test.js).
 *
 * El tiempo en movimiento es el total menos las pausas. No es thread-safe: el servicio lo usa bajo su lock.
 */
class RegistroCarrera(
    private val intervalos: List<Intervalo> = emptyList(),
    private val objetivo: Objetivo? = null,
    private val alAviso: (Aviso) -> Unit = {},
) {
    data class Intervalo(val tipo: String, val s: Int)
    data class Objetivo(val tipo: String, val valor: Double)
    data class IntervaloActual(val indice: Int, val total: Int, val tipo: String, val restanteS: Int)
    data class Estado(
        val segundos: Int,
        val distanciaM: Double,
        val ritmoActualSKm: Int?,
        val ritmoPromedioSKm: Int?,
        val intervalo: IntervaloActual?,
        val progresoObjetivo: Double?,
    )

    sealed class Aviso {
        data class Km(val n: Int, val ritmoSKm: Int) : Aviso()
        /** `indice` empieza en 1. */
        data class CambioIntervalo(val indice: Int, val total: Int, val tipo: String, val s: Int) : Aviso()
        object FinIntervalos : Aviso()
        object ObjetivoCumplido : Aviso()
    }

    private class Ref(val t: Long, val lat: Double, val lon: Double, val tramo: Int)
    private class Muestra(val m: Double, val d: Double)

    private var inicio: Long? = null
    private var pausadoDesde: Long? = null
    private var pausasMs = 0L
    private var tramo = 0

    private var ref: Ref? = null
    private var rechazos = 0
    private var d = 0.0
    private val muestras = ArrayDeque<Muestra>()

    private var kmAvisados = 0
    private var mKmAnterior = 0.0
    private var intervaloAvisado = -1
    private var finIntervalosAvisado = false
    private var objetivoAvisado = false

    // Límites acumulados de los intervalos: acumulado[i] = segundo en que empieza el intervalo i.
    private val acumulado = IntArray(intervalos.size + 1).also { a ->
        for (i in intervalos.indices) a[i + 1] = a[i] + intervalos[i].s
    }

    val iniciado get() = inicio != null
    val pausado get() = pausadoDesde != null

    /** Arranca el reloj (fin de la cuenta regresiva) y avisa el primer intervalo. */
    fun iniciar(t: Long) {
        if (inicio != null) return
        inicio = t
        revisar(t)
    }

    /** Segundos en movimiento hasta `t` (total menos pausas). */
    fun movimientoS(t: Long): Double {
        val i = inicio ?: return 0.0
        val enPausa = pausasMs + (pausadoDesde?.let { t - it } ?: 0L)
        return ((t - i - enPausa).coerceAtLeast(0L)) / 1000.0
    }

    /** Un punto del GPS. Devuelve true si el filtro lo aceptó. Los puntos en pausa no se pasan (o se ignoran). */
    fun punto(t: Long, lat: Double, lon: Double, precision: Float?): Boolean {
        if (inicio == null || pausado) return false
        if (precision != null && precision > PRECISION_MAX_M) return false
        val r = ref
        // El primer punto de cada tramo nunca se valida por velocidad (no hay referencia).
        if (r == null || r.tramo != tramo) {
            aceptar(t, lat, lon)
            return true
        }
        val dt = (t - r.t) / 1000.0
        if (dt <= 0) return false
        val dist = haversine(r.lat, r.lon, lat, lon)
        if (dist / dt * 3.6 > VELOCIDAD_MAX_KMH) {
            if (++rechazos < SALTOS_PARA_REINICIAR) return false
            // Reinicio: el tiempo corre, la distancia no.
            aceptar(t, lat, lon)
            return true
        }
        val anterior = muestras.lastOrNull()
        d += dist
        aceptar(t, lat, lon)
        avisarKm(anterior, muestras.last())
        revisar(t)
        return true
    }

    fun pausar(t: Long) {
        if (inicio == null || pausado) return
        pausadoDesde = t
    }

    fun reanudar(t: Long) {
        val desde = pausadoDesde ?: return
        pausasMs += (t - desde).coerceAtLeast(0L)
        pausadoDesde = null
        tramo++
    }

    /** Avisos por tiempo (intervalos, objetivo de tiempo). El servicio lo llama cada segundo. */
    fun revisar(t: Long) {
        if (inicio == null) return
        val m = movimientoS(t)
        if (intervalos.isNotEmpty()) {
            val total = acumulado.last()
            if (m >= total) {
                if (!finIntervalosAvisado) {
                    finIntervalosAvisado = true
                    alAviso(Aviso.FinIntervalos)
                }
            } else {
                val i = indiceIntervalo(m)
                if (i > intervaloAvisado) {
                    intervaloAvisado = i
                    alAviso(Aviso.CambioIntervalo(i + 1, intervalos.size, intervalos[i].tipo, intervalos[i].s))
                }
            }
        }
        val o = objetivo
        if (o != null && !objetivoAvisado) {
            val cumplido = when (o.tipo) {
                "distancia" -> d >= o.valor
                "tiempo" -> m >= o.valor
                else -> false
            }
            if (cumplido) {
                objetivoAvisado = true
                alAviso(Aviso.ObjetivoCumplido)
            }
        }
    }

    fun estado(t: Long): Estado {
        val m = movimientoS(t)
        val segundos = m.toInt()
        val promedio = if (d >= MIN_DISTANCIA_RITMO_M) (m / (d / 1000.0)).roundToInt() else null
        val intervalo = if (intervalos.isNotEmpty() && m < acumulado.last()) {
            val i = indiceIntervalo(m)
            IntervaloActual(i + 1, intervalos.size, intervalos[i].tipo, ceil(acumulado[i + 1] - m).toInt())
        } else {
            null
        }
        val o = objetivo
        val progreso = when {
            o != null && o.valor > 0 && o.tipo == "distancia" -> min(1.0, d / o.valor)
            o != null && o.valor > 0 && o.tipo == "tiempo" -> min(1.0, m / o.valor)
            intervalos.isNotEmpty() && acumulado.last() > 0 -> min(1.0, m / acumulado.last())
            else -> null
        }
        return Estado(segundos, d, ritmoActual(m), promedio, intervalo, progreso)
    }

    private fun aceptar(t: Long, lat: Double, lon: Double) {
        ref = Ref(t, lat, lon, tramo)
        rechazos = 0
        val m = movimientoS(t)
        muestras.addLast(Muestra(m, d))
        // Solo hace falta la ventana del ritmo actual (más una muestra antes, para interpolar).
        while (muestras.size >= 2 && muestras[1].m <= m - VENTANA_RITMO_S) muestras.removeFirst()
    }

    // Ritmo actual: distancia recorrida en los últimos 30 s de tiempo en movimiento -> 30 / d * 1000 s/km.
    private fun ritmoActual(m: Double): Int? {
        val desde = m - VENTANA_RITMO_S
        if (muestras.isEmpty() || muestras.first().m > desde) return null
        var dDesde = muestras.last().d
        for (k in 1 until muestras.size) {
            val a = muestras[k - 1]
            val b = muestras[k]
            if (b.m >= desde) {
                dDesde = if (b.m == a.m) b.d else a.d + (b.d - a.d) * (desde - a.m) / (b.m - a.m)
                break
            }
        }
        val dist = d - dDesde
        if (dist < MIN_DISTANCIA_RITMO_M) return null
        return (VENTANA_RITMO_S / dist * 1000).roundToInt()
    }

    private fun avisarKm(a: Muestra?, b: Muestra) {
        while (b.d >= (kmAvisados + 1) * 1000.0) {
            val k = kmAvisados + 1
            val mCruce = if (a == null || b.d == a.d) b.m else a.m + (b.m - a.m) * (k * 1000.0 - a.d) / (b.d - a.d)
            alAviso(Aviso.Km(k, (mCruce - mKmAnterior).roundToInt()))
            mKmAnterior = mCruce
            kmAvisados = k
        }
    }

    private fun indiceIntervalo(m: Double): Int {
        for (i in intervalos.indices) if (m < acumulado[i + 1]) return i
        return intervalos.size - 1
    }

    companion object {
        const val RADIO_TIERRA_M = 6371008.8
        const val PRECISION_MAX_M = 25.0
        const val VELOCIDAD_MAX_KMH = 30.0
        const val SALTOS_PARA_REINICIAR = 5
        const val VENTANA_RITMO_S = 30
        private const val MIN_DISTANCIA_RITMO_M = 10.0

        /** Distancia en metros entre dos coordenadas (igual que `haversine` del servidor). */
        fun haversine(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
            val f1 = Math.toRadians(lat1)
            val f2 = Math.toRadians(lat2)
            val df = f2 - f1
            val dl = Math.toRadians(lon2 - lon1)
            val s1 = sin(df / 2)
            val s2 = sin(dl / 2)
            val h = s1 * s1 + cos(f1) * cos(f2) * s2 * s2
            return 2 * RADIO_TIERRA_M * asin(min(1.0, sqrt(h)))
        }
    }
}

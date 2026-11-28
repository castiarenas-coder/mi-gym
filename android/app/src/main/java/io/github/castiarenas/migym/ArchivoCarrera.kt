package io.github.castiarenas.migym

import android.content.Context
import org.json.JSONObject
import java.io.BufferedWriter
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStreamWriter

/**
 * Archivo JSONL de una carrera (formato v1, una línea JSON por evento). Es la fuente de verdad de la carrera en curso:
 * cada línea se vacía al disco apenas se escribe (`flush`) y cada 15 s se fuerza a la memoria (`fd.sync()`), así una
 * muerte del proceso deja el archivo `en-curso-<id>.jsonl` legible y el servidor lo importa como huérfana.
 * Al terminar se escribe `fin`, se sincroniza, se cierra y se renombra a `carrera-<id>.jsonl`.
 */
class ArchivoCarrera private constructor(private val carpeta: File, val id: String) {
    private val enCurso = File(carpeta, PREFIJO_EN_CURSO + id + EXTENSION)
    private val terminado = File(carpeta, PREFIJO_TERMINADA + id + EXTENSION)
    private val fos: FileOutputStream
    private val out: BufferedWriter
    private var ultimoSync = 0L
    private var cerrado = false

    init {
        if (!carpeta.isDirectory && !carpeta.mkdirs() && !carpeta.isDirectory) throw java.io.IOException("No se pudo crear $carpeta")
        fos = FileOutputStream(enCurso, true)
        out = BufferedWriter(OutputStreamWriter(fos, Charsets.UTF_8))
        ultimoSync = System.currentTimeMillis()
    }

    fun inicio(c: ConfigCarrera, t: Long) = linea(
        JSONObject()
            .put("v", 1).put("tipo", "inicio").put("id", c.id).put("persona", c.persona ?: JSONObject.NULL)
            .put("modo", c.modo).put("objetivo", c.objetivoJson ?: JSONObject.NULL)
            .put("plan_id", c.planId ?: JSONObject.NULL).put("plan_dia", c.planDia ?: JSONObject.NULL)
            .put("t", t),
        sync = true,
    )

    fun punto(t: Long, lat: Double, lon: Double, precision: Float?, pausa: Boolean) = linea(
        JSONObject().put("tipo", "punto").put("t", t).put("lat", lat).put("lon", lon)
            .put("precision", precision?.let { Math.round(it * 10.0) / 10.0 } ?: JSONObject.NULL)
            .put("pausa", pausa),
    )

    fun pausa(t: Long) = linea(JSONObject().put("tipo", "pausa").put("t", t), sync = true)

    fun reanudar(t: Long) = linea(JSONObject().put("tipo", "reanudar").put("t", t), sync = true)

    /** Sincroniza si pasaron 15 s desde la última vez (lo llama también el reloj del servicio, aunque no lleguen puntos). */
    fun syncSiToca(ahora: Long = System.currentTimeMillis()) {
        if (cerrado || ahora - ultimoSync < SYNC_MS) return
        sincronizar(ahora)
    }

    /** Escribe `fin`, sincroniza, cierra y renombra. Devuelve true si el archivo quedó como `carrera-<id>.jsonl`. */
    fun terminar(t: Long): Boolean {
        if (cerrado) return terminado.isFile
        try {
            linea(JSONObject().put("tipo", "fin").put("t", t), sync = true)
        } catch (_: Exception) {
            // Sin `fin` el servidor usa el último evento como final: igual se renombra y se importa.
        }
        cerrar()
        // Si el renombre falla, queda `en-curso-` y el servidor lo trae como huérfana: la carrera no se pierde.
        return enCurso.renameTo(terminado)
    }

    /** Cierra sin renombrar (el servicio murió sin Terminar): queda como huérfana para el servidor. */
    fun cerrar() {
        if (cerrado) return
        try {
            out.flush()
            fos.fd.sync()
        } catch (_: Exception) {
        }
        try {
            out.close()
        } catch (_: Exception) {
        }
        cerrado = true
    }

    private fun linea(o: JSONObject, sync: Boolean = false) {
        if (cerrado) return
        out.write(o.toString())
        out.write("\n")
        out.flush()
        val ahora = System.currentTimeMillis()
        if (sync || ahora - ultimoSync >= SYNC_MS) sincronizar(ahora)
    }

    private fun sincronizar(ahora: Long) {
        try {
            out.flush()
            fos.fd.sync()
        } catch (_: Exception) {
        }
        ultimoSync = ahora
    }

    companion object {
        const val CARPETA = "datos/carreras"
        const val PREFIJO_EN_CURSO = "en-curso-"
        const val PREFIJO_TERMINADA = "carrera-"
        const val EXTENSION = ".jsonl"
        const val SYNC_MS = 15_000L

        // Mismo patrón que NOMBRE_ARCHIVO del servidor (server/carreras/importar.js): si no, el archivo nunca se importa.
        private val UUID = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

        fun idValido(id: String?) = id != null && UUID.matches(id)

        fun carpeta(ctx: Context) = File(ctx.filesDir, "datos/carreras")

        fun abrir(ctx: Context, id: String): ArchivoCarrera {
            require(idValido(id)) { "id de carrera no válido" }
            return ArchivoCarrera(carpeta(ctx), id)
        }
    }
}

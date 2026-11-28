package io.github.castiarenas.migym

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.provider.Settings
import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * Puente JS `window.RumboNativo` para la sección Correr. Todos los valores viajan como texto (JSON cuando hace falta).
 * Los métodos corren en el hilo del puente del WebView, no en el principal.
 */
class PuenteCarrera(private val activity: MainActivity) {
    private val app: Context = activity.applicationContext

    /** `{"gps": Boolean, "permiso": "concedido" | "aproximada" | "pendiente" | "denegado"}` */
    @JavascriptInterface
    fun disponible(): String {
        val lm = app.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val gps = try {
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
        } catch (_: Exception) {
            false
        }
        return JSONObject().put("gps", gps).put("permiso", permiso()).toString()
    }

    @JavascriptInterface
    fun pedirPermisos() {
        activity.runOnUiThread { activity.pedirPermisosCarrera() }
    }

    @JavascriptInterface
    fun abrirAjustes() {
        abrir(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app.packageName, null)))
    }

    @JavascriptInterface
    fun abrirAjustesUbicacion() {
        abrir(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
    }

    /** `"ok" | "sin_permiso" | "sin_gps" | "ya_hay_una"`; `json` es la respuesta de POST /api/carreras/iniciar. */
    @JavascriptInterface
    fun iniciarCarrera(json: String?): String {
        if (!concedido(Manifest.permission.ACCESS_FINE_LOCATION)) return "sin_permiso"
        val lm = app.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val gps = try {
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
        } catch (_: Exception) {
            false
        }
        if (!gps) return "sin_gps"
        val config = ConfigCarrera.desdeJson(json) ?: throw IllegalArgumentException("configuración de carrera no válida")
        return ServicioCarrera.iniciar(app, config)
    }

    @JavascriptInterface
    fun pausar() = ServicioCarrera.pausar()

    @JavascriptInterface
    fun reanudar() = ServicioCarrera.reanudar()

    /** `{"id": "<uuid>"}` o "" si no había carrera. Vuelve con el archivo ya cerrado y renombrado. */
    @JavascriptInterface
    fun terminar(): String = ServicioCarrera.terminar()

    @JavascriptInterface
    fun estado(): String = ServicioCarrera.estadoJson()

    private fun concedido(p: String) = app.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    private fun permiso(): String = when {
        concedido(Manifest.permission.ACCESS_FINE_LOCATION) -> "concedido"
        concedido(Manifest.permission.ACCESS_COARSE_LOCATION) -> "aproximada"
        // Ya se pidió y Android no lo va a volver a mostrar: solo desde los ajustes de la app.
        activity.permisosCarreraPedidos() && !activity.shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION) -> "denegado"
        else -> "pendiente"
    }

    private fun abrir(intent: Intent) {
        activity.runOnUiThread {
            try {
                activity.startActivity(intent)
            } catch (_: ActivityNotFoundException) {
                try {
                    activity.startActivity(Intent(Settings.ACTION_SETTINGS))
                } catch (_: ActivityNotFoundException) {
                }
            }
        }
    }
}

package io.github.castiarenas.migym

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.provider.Settings
import android.view.WindowManager
import android.webkit.JavascriptInterface
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Puente crudo de la sección Correr, registrado como `RumboNativoPuente`. Android lo inyecta en TODOS los frames
 * (también en el iframe de YouTube), así que cada método exige la `clave`: solo la conoce el script de inicio de
 * documento que MainActivity instala para el origen de la app, y ese script arma `window.RumboNativo` (ver [script]).
 * Sin la clave correcta no hace nada y devuelve "". Los métodos corren en el hilo del puente del WebView.
 */
class PuenteCarrera(private val activity: MainActivity) {
    private val app: Context = activity.applicationContext
    private val clave: String = ByteArray(32).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }

    private fun valida(c: String?) = c != null && MessageDigest.isEqual(c.toByteArray(), clave.toByteArray())

    /** JS que define `window.RumboNativo` (mismos métodos y valores en texto, sin la clave) en el frame de la app. */
    fun script(): String = """(function(){
  var p = window.RumboNativoPuente, k = '$clave';
  if (!p || window.RumboNativo) return;
  window.RumboNativo = Object.freeze({
    disponible: function(){ return p.disponible(k); },
    pedirPermisos: function(){ p.pedirPermisos(k); },
    abrirAjustes: function(){ p.abrirAjustes(k); },
    abrirAjustesUbicacion: function(){ p.abrirAjustesUbicacion(k); },
    iniciarCarrera: function(json){ return p.iniciarCarrera(k, String(json)); },
    pausar: function(){ p.pausar(k); },
    reanudar: function(){ p.reanudar(k); },
    terminar: function(){ return p.terminar(k); },
    estado: function(){ return p.estado(k); },
    pantallaEncendida: function(b){ p.pantallaEncendida(k, !!b); }
  });
})();"""

    /** `{"gps": Boolean, "permiso": "concedido" | "aproximada" | "pendiente" | "denegado"}` */
    @JavascriptInterface
    fun disponible(clave: String?): String {
        if (!valida(clave)) return ""
        val lm = app.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val gps = try {
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
        } catch (_: Exception) {
            false
        }
        return JSONObject().put("gps", gps).put("permiso", permiso()).toString()
    }

    @JavascriptInterface
    fun pedirPermisos(clave: String?) {
        if (!valida(clave)) return
        activity.runOnUiThread { activity.pedirPermisosCarrera() }
    }

    @JavascriptInterface
    fun abrirAjustes(clave: String?) {
        if (!valida(clave)) return
        abrir(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app.packageName, null)))
    }

    @JavascriptInterface
    fun abrirAjustesUbicacion(clave: String?) {
        if (!valida(clave)) return
        abrir(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
    }

    /**
     * `"ok" | "sin_permiso" | "sin_gps" | "ya_hay_una"`; `json` es la respuesta de POST /api/carreras/iniciar.
     * Una configuración que no es un objeto JSON (error de programación) devuelve "sin_permiso" y no arranca nada.
     */
    @JavascriptInterface
    fun iniciarCarrera(clave: String?, json: String?): String {
        if (!valida(clave)) return ""
        if (!concedido(Manifest.permission.ACCESS_FINE_LOCATION)) return "sin_permiso"
        val lm = app.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val gps = try {
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
        } catch (_: Exception) {
            false
        }
        if (!gps) return "sin_gps"
        val config = ConfigCarrera.desdeJson(json) ?: return "sin_permiso"
        return ServicioCarrera.iniciar(app, config)
    }

    @JavascriptInterface
    fun pausar(clave: String?) {
        if (valida(clave)) ServicioCarrera.pausar()
    }

    @JavascriptInterface
    fun reanudar(clave: String?) {
        if (valida(clave)) ServicioCarrera.reanudar()
    }

    /** `{"id": "<uuid>"}` o "" si no había carrera. Vuelve con el archivo ya cerrado y renombrado. */
    @JavascriptInterface
    fun terminar(clave: String?): String = if (valida(clave)) ServicioCarrera.terminar() else ""

    @JavascriptInterface
    fun estado(clave: String?): String = if (valida(clave)) ServicioCarrera.estadoJson() else ""

    /** Mantiene la pantalla encendida mientras suena una clase. Los flags de la ventana solo se tocan desde el hilo de la interfaz. */
    @JavascriptInterface
    fun pantallaEncendida(clave: String?, encendida: Boolean) {
        if (!valida(clave)) return
        activity.runOnUiThread {
            if (encendida) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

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

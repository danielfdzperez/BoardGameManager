/* ============================================================================
 * PLATAFORMA: lo que depende del dispositivo (no es acceso a datos).
 *  - Dentro de la app: el archivo se escribe en la caché y se abre la hoja de compartir de
 *    Android (guardar en Drive/Descargas, enviar por WhatsApp o correo…). Un <a download> no
 *    funciona en el WebView.
 *  - En un navegador: descarga normal.
 * ========================================================================== */
const Plataforma = {
  _plugins() {
    const c = window.Capacitor;
    if (!(c && typeof c.isNativePlatform === "function" && c.isNativePlatform() && c.Plugins)) return null;
    return c.Plugins.Filesystem && c.Plugins.Share ? c.Plugins : null;
  },

  /**
   * Abre un PDF. En la app, en su propia pantalla de lectura (plugin AbrirPdf); en el navegador, en otra pestaña.
   * La pestaña se abre antes de leer el archivo (`obtener`) para que no la bloquee el navegador.
   * @returns {Promise<boolean>} false si no hay archivo
   */
  async abrirPdf(obtener, nombre) {
    const plugins = this._plugins();
    if (plugins) {
      const archivo = await obtener();
      if (!archivo) return false;
      const escrito = await plugins.Filesystem.writeFile({ path: "guia-" + nombre.replace(/[^a-z0-9_-]/gi, "_") + ".pdf", directory: "CACHE", data: await blobABase64(archivo) });
      await plugins.AbrirPdf.abrir({ uri: escrito.uri, titulo: tr("guia.abrir"), cerrar: tr("comun.cerrar"), error: tr("guia.ilegible") });
      return true;
    }
    const pestana = window.open("", "_blank");
    try {
      const archivo = await obtener();
      if (!archivo) { if (pestana) pestana.close(); return false; }
      const url = URL.createObjectURL(archivo);
      if (pestana) { pestana.opener = null; pestana.location.href = url; }
      else {   // ventana emergente bloqueada: descargar
        const enlace = document.createElement("a");
        enlace.href = url;
        enlace.download = nombre + ".pdf";
        document.body.appendChild(enlace); enlace.click(); enlace.remove();
      }
      setTimeout(function () { URL.revokeObjectURL(url); }, 5 * 60 * 1000);
      return true;
    } catch (error) {
      if (pestana) pestana.close();
      throw error;
    }
  },

  /**
   * @param {string|Blob} contenido texto, o Blob para archivos binarios (ZIP)
   * @returns {Promise<boolean>} false si el usuario cerró la hoja de compartir sin elegir nada
   */
  async entregarArchivo(nombre, contenido, tipo) {
    const p = this._plugins();
    if (p) {
      const opciones = typeof contenido === "string" ? { encoding: "utf8", data: contenido } : { data: await blobABase64(contenido) };
      const r = await p.Filesystem.writeFile(Object.assign({ path: nombre, directory: "CACHE" }, opciones));
      try {
        await p.Share.share({ title: nombre, url: r.uri, dialogTitle: tr("copia.dialogoCompartir") });
        return true;
      } catch (e) {
        if (/cancel/i.test(String(e && e.message))) return false;
        throw e;
      }
    }
    const blob = typeof contenido === "string" ? new Blob([contenido], { type: (tipo || "application/json") + ";charset=utf-8" }) : contenido;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    return true;
  }
};

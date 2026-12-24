/* Guías como ficheros privados de la app (Directory.Data/guias/<id>.pdf). */
class AlmacenArchivosCapacitor extends AlmacenArchivos {
  _fs() { return window.Capacitor.Plugins.Filesystem; }
  _ruta(idJuego) { return "guias/" + String(idJuego).replace(/[^a-z0-9_-]/gi, "_") + ".pdf"; }

  async leer(idJuego) {
    try {
      const resultado = await this._fs().readFile({ path: this._ruta(idJuego), directory: "DATA" });
      return base64ABlob(resultado.data);
    } catch (error) { return null; }   // no existe
  }

  async escribir(idJuego, archivo) {
    await this._fs().writeFile({ path: this._ruta(idJuego), directory: "DATA", data: await blobABase64(archivo), recursive: true });
  }

  async borrar(idJuego) {
    try { await this._fs().deleteFile({ path: this._ruta(idJuego), directory: "DATA" }); }
    catch (error) { /* no existía */ }
  }
}

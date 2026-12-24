/* Guías en IndexedDB (web). */
class AlmacenArchivosIndexedDB extends AlmacenArchivos {
  constructor(nombreBase) { super(); this._nombreBase = nombreBase || "mesa_archivos"; }

  async leer(idJuego) {
    const archivo = await this._operar("readonly", function (tabla) { return tabla.get(idJuego); });
    return archivo || null;
  }

  async escribir(idJuego, archivo) {
    try { await this._operar("readwrite", function (tabla) { return tabla.put(archivo, idJuego); }); }
    catch (error) { throw new Error(tr("guia.noGuardada")); }
  }

  async borrar(idJuego) {
    await this._operar("readwrite", function (tabla) { return tabla.delete(idJuego); });
  }

  _abrir() {
    const nombreBase = this._nombreBase;
    return new Promise(function (resolver, rechazar) {
      const peticion = indexedDB.open(nombreBase, 1);
      peticion.onupgradeneeded = function () { peticion.result.createObjectStore("guias"); };
      peticion.onsuccess = function () { resolver(peticion.result); };
      peticion.onerror = function () { rechazar(peticion.error); };
    });
  }

  async _operar(modo, accion) {
    const base = await this._abrir();
    return new Promise(function (resolver, rechazar) {
      const transaccion = base.transaction("guias", modo);
      const peticion = accion(transaccion.objectStore("guias"));
      transaccion.oncomplete = function () { base.close(); resolver(peticion.result); };
      transaccion.onabort = transaccion.onerror = function () { base.close(); rechazar(transaccion.error); };
    });
  }
}

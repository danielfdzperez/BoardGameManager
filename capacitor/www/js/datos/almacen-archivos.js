/* ============================================================================
 * CONTRATO DEL ALMACÉN DE ARCHIVOS (guías rápidas en PDF, una por juego)
 *
 * Los PDF no van dentro del documento de juegos: ocupan demasiado para localStorage.
 * El documento solo guarda juego.guia = { nombre, tamano }; el archivo vive aquí,
 * indexado por el id del juego. Implementaciones: IndexedDB (web) y fichero (app).
 * ========================================================================== */
class AlmacenArchivos {
  /** @returns {Promise<Blob|null>} */
  async leer(idJuego) { throw new Error("AlmacenArchivos.leer no implementado"); }
  async escribir(idJuego, archivo) { throw new Error("AlmacenArchivos.escribir no implementado"); }
  async borrar(idJuego) { throw new Error("AlmacenArchivos.borrar no implementado"); }
}

/** @returns {Promise<string>} el contenido en base64, sin el prefijo data: */
function blobABase64(blob) {
  return new Promise(function (resolver, rechazar) {
    const lector = new FileReader();
    lector.onload = function () { resolver(String(lector.result).split(",")[1] || ""); };
    lector.onerror = function () { rechazar(lector.error); };
    lector.readAsDataURL(blob);
  });
}

function base64ABlob(base64, tipo) {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let posicion = 0; posicion < binario.length; posicion++) bytes[posicion] = binario.charCodeAt(posicion);
  return new Blob([bytes], { type: tipo || "application/pdf" });
}

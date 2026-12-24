/* ============================================================================
 * ZIP mínimo, sin dependencias, para la copia de seguridad con PDFs.
 * Escribe sin comprimir (los PDF ya lo están). Lee sin comprimir y con «deflate»
 * (por si alguien vuelve a empaquetar la copia a mano). No admite ZIP64.
 * ========================================================================== */
const Zip = (function () {
  const FIRMA_LOCAL = 0x04034b50, FIRMA_CENTRAL = 0x02014b50, FIRMA_FIN = 0x06054b50;
  const NOMBRES_EN_UTF8 = 0x0800;

  const tablaCrc = new Uint32Array(256).map(function (_, indice) {
    let valor = indice;
    for (let bit = 0; bit < 8; bit++) valor = valor & 1 ? 0xedb88320 ^ (valor >>> 1) : valor >>> 1;
    return valor;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let posicion = 0; posicion < bytes.length; posicion++) crc = tablaCrc[(crc ^ bytes[posicion]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  /** Cabecera binaria: cada campo es [bytes que ocupa (2 o 4), valor] */
  function cabecera(campos) {
    const vista = new DataView(new ArrayBuffer(campos.reduce(function (total, campo) { return total + campo[0]; }, 0)));
    let posicion = 0;
    campos.forEach(function (campo) {
      if (campo[0] === 2) vista.setUint16(posicion, campo[1], true); else vista.setUint32(posicion, campo[1], true);
      posicion += campo[0];
    });
    return new Uint8Array(vista.buffer);
  }

  /** @param {{nombre: string, datos: Uint8Array}[]} entradas @returns {Blob} */
  function crear(entradas) {
    const partes = [], central = [];
    let desplazamiento = 0, tamanoCentral = 0;
    entradas.forEach(function (entrada) {
      const nombre = new TextEncoder().encode(entrada.nombre);
      const comunes = [[2, 20], [2, NOMBRES_EN_UTF8], [2, 0], [2, 0], [2, 0x21],   // versión, marcas, sin comprimir, hora, fecha (1980-01-01)
        [4, crc32(entrada.datos)], [4, entrada.datos.length], [4, entrada.datos.length], [2, nombre.length], [2, 0]];
      const local = cabecera([[4, FIRMA_LOCAL]].concat(comunes));
      const registro = cabecera([[4, FIRMA_CENTRAL], [2, 20]].concat(comunes, [[2, 0], [2, 0], [2, 0], [4, 0], [4, desplazamiento]]));
      partes.push(local, nombre, entrada.datos);
      central.push(registro, nombre);
      desplazamiento += local.length + nombre.length + entrada.datos.length;
      tamanoCentral += registro.length + nombre.length;
    });
    const fin = cabecera([[4, FIRMA_FIN], [2, 0], [2, 0], [2, entradas.length], [2, entradas.length], [4, tamanoCentral], [4, desplazamiento], [2, 0]]);
    return new Blob(partes.concat(central, [fin]), { type: "application/zip" });
  }

  function esZip(bytes) { return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4; }

  async function descomprimir(bytes) {
    const flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(flujo).arrayBuffer());
  }

  /** @returns {Promise<Map<string, Uint8Array>>} lanza una excepción si el ZIP está dañado */
  async function leer(bytes) {
    const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let fin = bytes.length - 22;
    while (fin >= 0 && vista.getUint32(fin, true) !== FIRMA_FIN) fin--;
    if (fin < 0) throw new Error("ZIP");
    const total = vista.getUint16(fin + 10, true);
    let posicion = vista.getUint32(fin + 16, true);
    const archivos = new Map();
    for (let numero = 0; numero < total; numero++) {
      if (vista.getUint32(posicion, true) !== FIRMA_CENTRAL) throw new Error("ZIP");
      const metodo = vista.getUint16(posicion + 10, true);
      const crc = vista.getUint32(posicion + 16, true);
      const tamanoComprimido = vista.getUint32(posicion + 20, true);
      const largoNombre = vista.getUint16(posicion + 28, true);
      const local = vista.getUint32(posicion + 42, true);
      const nombre = new TextDecoder().decode(bytes.subarray(posicion + 46, posicion + 46 + largoNombre));
      const inicio = local + 30 + vista.getUint16(local + 26, true) + vista.getUint16(local + 28, true);
      let datos = bytes.subarray(inicio, inicio + tamanoComprimido);
      if (metodo === 8) datos = await descomprimir(datos);
      else if (metodo !== 0) throw new Error("ZIP");
      if (crc32(datos) !== crc) throw new Error("ZIP");
      archivos.set(nombre, datos);
      posicion += 46 + largoNombre + vista.getUint16(posicion + 30, true) + vista.getUint16(posicion + 32, true);
    }
    return archivos;
  }

  return { crear: crear, leer: leer, esZip: esZip };
})();

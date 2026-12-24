/* ============================================================================
 * SERVICIO DE JUEGOS (lógica de aplicación)
 *
 * Es lo que usan las páginas. Contiene las reglas (validación, normalización,
 * generación de ids, sugerencias) y delega el almacenamiento en un
 * RepositorioJuegos que recibe en el constructor (inyección de dependencias).
 * No sabe nada de HTML ni de dónde se guardan los datos.
 * ========================================================================== */
/* Identifica los archivos de copia de seguridad exportados por la app */
const FORMATO_COPIA = "mesa-juegos";
const TAMANO_MAXIMO_GUIA = 15 * 1024 * 1024;

class ServicioJuegos {
  /**
   * @param {RepositorioJuegos} repositorio
   * @param {AlmacenArchivos} archivos dónde se guardan las guías en PDF
   */
  constructor(repositorio, archivos) {
    if (!repositorio) throw new Error("ServicioJuegos necesita un repositorio");
    this.repositorio = repositorio;
    this.archivos = archivos;
  }

  /* ---------- Consultas ---------- */
  listar() { return this.repositorio.obtenerTodos(); }
  obtener(id) { return this.repositorio.obtenerPorId(id); }
  capacidades() { return this.repositorio.capacidades(); }

  /** Valores ya usados en la colección, ordenados por frecuencia: para autocompletar. */
  async sugerencias() {
    const juegos = await this.listar();
    const contar = (extraer) => {
      const m = new Map();
      juegos.forEach((j) => [].concat(extraer(j) || []).forEach((v) => { if (v) m.set(v, (m.get(v) || 0) + 1); }));
      return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || I18n.comparar(a[0], b[0])).map((p) => p[0]);
    };
    return {
      modo: contar((j) => j.modo),
      ambientacion: contar((j) => j.ambientacion),
      experiencia: contar((j) => j.experiencia),
      mecanicas: contar((j) => j.mecanicas),
      categorias: contar((j) => j.categorias),
      disenadores: contar((j) => j.disenadores),
      editoriales: contar((j) => j.editorial)
    };
  }

  /* ---------- Órdenes ---------- */
  /** Crea un juego nuevo a partir de datos del formulario. @returns {{ok, errores?, juego?}} */
  async crear(datos) {
    const juego = this.normalizar(datos, null);
    const errores = this.validar(juego);
    if (errores.length) return { ok: false, errores: errores };
    const existentes = (await this.listar()).map((j) => j.id);
    juego.id = this.generarId(juego.nombre, existentes);
    return { ok: true, juego: await this.repositorio.guardar(juego) };
  }

  /** Actualiza un juego existente. Los campos que el formulario no gestiona se conservan. */
  async actualizar(id, datos) {
    const actual = await this.obtener(id);
    if (!actual) return { ok: false, errores: [{ campo: "nombre", mensaje: tr("val.noExiste") }] };
    const juego = this.normalizar(datos, actual);
    juego.id = id;   // el id nunca cambia: el historial de partidas se guarda por id
    const errores = this.validar(juego);
    if (errores.length) return { ok: false, errores: errores };
    return { ok: true, juego: await this.repositorio.guardar(juego) };
  }

  async eliminar(id) {
    const existia = await this.repositorio.eliminar(id);
    await this.archivos.borrar(id);
    return existia;
  }

  /* ---------- Guía rápida (PDF de montaje y resumen de reglas) ---------- */
  /** @returns {Promise<string|null>} mensaje de error, o null si el archivo sirve como guía */
  async validarGuia(archivo) {
    if (archivo.size > TAMANO_MAXIMO_GUIA) return tr("guia.demasiadoGrande");
    if ((await archivo.slice(0, 5).text()) !== "%PDF-") return tr("guia.noEsPdf");
    return null;
  }

  obtenerGuia(id) { return this.archivos.leer(id); }

  async guardarGuia(id, archivo) {
    const error = await this.validarGuia(archivo);
    if (error) throw new Error(error);
    const juego = await this.obtener(id);
    if (!juego) throw new Error(tr("val.noExiste"));
    await this.archivos.escribir(id, archivo.slice(0, archivo.size, "application/pdf"));
    juego.guia = { nombre: archivo.name, tamano: archivo.size };
    return this.repositorio.guardar(juego);
  }

  async quitarGuia(id) {
    const juego = await this.obtener(id);
    if (!juego) return null;
    delete juego.guia;
    const guardado = await this.repositorio.guardar(juego);
    await this.archivos.borrar(id);
    return guardado;
  }

  /* ---------- Copia de seguridad ----------
     «Solo juegos»: un JSON con las fichas. «Todo»: además el historial (partidas y notas, que lo aporta
     quien llama) y los PDF; si hay algún PDF es un ZIP (juegos.json + guias/*.pdf), si no, el JSON. */
  /**
   * @param {{completa?: boolean, historial?: Object}} opciones
   * @returns {Promise<{nombreArchivo: string, contenido: (string|Blob), tipo: string, total: number, pdfs: number}>}
   */
  async exportarCopia(opciones) {
    const completa = !!(opciones && opciones.completa);
    const juegos = await this.listar();
    const ahora = new Date();
    const datos = { formato: FORMATO_COPIA, version: 2, exportado: ahora.toISOString(), juegos: juegos };
    const pdfs = [];
    if (completa) {
      datos.historial = (opciones && opciones.historial) || {};
      const rutas = {};
      for (const juego of juegos) {
        const archivo = juego.guia ? await this.archivos.leer(juego.id) : null;
        if (!archivo) { delete juego.guia; continue; }
        rutas[juego.id] = "guias/" + (pdfs.length + 1) + ".pdf";
        pdfs.push({ nombre: rutas[juego.id], datos: new Uint8Array(await archivo.arrayBuffer()) });
      }
      if (pdfs.length) datos.archivosGuias = rutas;
    } else {
      juegos.forEach(function (juego) { delete juego.guia; });
    }
    const json = JSON.stringify(datos, null, 2);
    const base = "juegos-mesa-" + (completa ? "completa-" : "") + ahora.toISOString().slice(0, 10);
    if (!pdfs.length) return { nombreArchivo: base + ".json", contenido: json, tipo: "application/json", total: juegos.length, pdfs: 0 };
    const zip = Zip.crear([{ nombre: "juegos.json", datos: new TextEncoder().encode(json) }].concat(pdfs));
    return { nombreArchivo: base + ".zip", contenido: zip, tipo: "application/zip", total: juegos.length, pdfs: pdfs.length };
  }

  /**
   * Lee y valida un archivo de copia (.json o .zip) sin cambiar nada.
   * @returns {Promise<{ok: boolean, errores?: string[], juegos?: Object[], historial?: Object, guias?: Map<string, Blob>, tieneExtras?: boolean}>}
   */
  async leerCopia(archivo) {
    const fallo = (mensaje) => ({ ok: false, errores: [mensaje] });
    let bytes = new Uint8Array(await archivo.arrayBuffer());
    let entradas = null;
    if (Zip.esZip(bytes)) {
      try { entradas = await Zip.leer(bytes); } catch (e) { return fallo(tr("copia.zipInvalido")); }
      bytes = entradas.get("juegos.json");
      if (!bytes) return fallo(tr("copia.zipInvalido"));
    }
    let datos;
    try { datos = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { return fallo(tr("copia.jsonInvalido")); }
    const lista = Array.isArray(datos) ? datos : (datos && Array.isArray(datos.juegos) ? datos.juegos : null);
    if (!lista) return fallo(tr("copia.sinLista"));
    if (!lista.length) return fallo(tr("copia.vacio"));
    const errores = this.validarCopia(lista);
    if (errores.length) return { ok: false, errores: errores };

    const guias = new Map();
    const rutas = datos.archivosGuias || {};
    if (entradas) {
      for (const juego of lista) {
        const contenido = Object.prototype.hasOwnProperty.call(rutas, juego.id) ? entradas.get(rutas[juego.id]) : null;
        if (!contenido) continue;
        const pdf = new Blob([contenido], { type: "application/pdf" });
        if (await this.validarGuia(pdf)) return fallo(tr("copia.zipInvalido"));
        guias.set(juego.id, pdf);
      }
    }
    const historial = datos.historial && typeof datos.historial === "object" ? datos.historial : null;
    return { ok: true, juegos: lista, historial: historial, guias: guias, tieneExtras: guias.size > 0 || !!(historial && Object.keys(historial).length) };
  }

  /**
   * Importa una copia leída con leerCopia(): añade los juegos nuevos y actualiza los que tienen el mismo id;
   * los demás no se tocan. Solo con `completa` se guardan los PDF de la copia; sin ella cada juego conserva el suyo.
   * El historial lo aplica quien llama (no es parte de la colección).
   * @returns {Promise<{anadidos: number, actualizados: number, pdfs: number}>}
   */
  async importarCopia(copia, opciones) {
    const completa = !!(opciones && opciones.completa);
    const locales = new Map((await this.listar()).map((juego) => [juego.id, juego]));
    let pdfs = 0;
    const lista = [];
    for (const original of copia.juegos) {
      const juego = Object.assign({}, original);
      const local = locales.get(juego.id);
      if (completa && copia.guias.has(juego.id)) {
        await this.archivos.escribir(juego.id, copia.guias.get(juego.id));
        if (!juego.guia) juego.guia = { nombre: juego.id + ".pdf" };
        pdfs++;
      } else if (local && local.guia) juego.guia = local.guia;
      else delete juego.guia;
      lista.push(juego);
    }
    const actualizados = lista.filter((juego) => locales.has(juego.id)).length;
    await this.repositorio.guardarVarios(lista);
    return { anadidos: lista.length - actualizados, actualizados: actualizados, pdfs: pdfs };
  }

  /** Comprueba la estructura mínima que necesita la app para pintar un juego. @returns {string[]} problemas (máx. 5) */
  validarCopia(lista) {
    const problemas = [];
    const vistos = new Set();
    const obj = (x) => x && typeof x === "object" && !Array.isArray(x);
    const CAMPOS_LISTA = ["modo", "ambientacion", "experiencia", "categorias", "mecanicas", "disenadores"];
    lista.forEach((j, i) => {
      const donde = tr("copia.juegoN", { n: i + 1 }) + (obj(j) && j.nombre ? " («" + j.nombre + "»)" : "");
      if (!obj(j)) { problemas.push(donde + tr("copia.noEsJuego")); return; }
      if (typeof j.id !== "string" || !j.id.trim()) problemas.push(donde + tr("copia.faltaId"));
      else if (vistos.has(j.id)) problemas.push(donde + tr("copia.idRepetido", { id: j.id }));
      else vistos.add(j.id);
      if (typeof j.nombre !== "string" || !j.nombre.trim()) problemas.push(donde + tr("copia.faltaNombre"));
      if (!obj(j.jugadores) || !obj(j.duracion) || !obj(j.preparacion)) problemas.push(donde + tr("copia.faltanDatos"));
      else if (CAMPOS_LISTA.some((c) => !Array.isArray(j[c])) || !Array.isArray(j.jugadores.mejorCon) || !Array.isArray(j.jugadores.recomendado)) {
        problemas.push(donde + tr("copia.faltanListas"));
      }
    });
    return problemas.slice(0, 5);
  }

  /* ---------- Reglas ---------- */
  generarId(nombre, existentes) {
    const base = String(nombre || "juego").toLowerCase()
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "juego";
    let id = base, n = 2;
    while (existentes.indexOf(id) !== -1) id = base + "-" + n++;
    return id;
  }

  /** Convierte los datos crudos del formulario (textos, números, listas) en un juego con el esquema completo. */
  normalizar(d, base) {
    const texto = (v) => (v == null ? "" : String(v).trim());
    const entero = (v) => { const n = parseInt(v, 10); return isNaN(n) ? null : n; };
    const decimal = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isNaN(n) ? null : n; };
    const lista = (v) => (Array.isArray(v) ? v : String(v == null ? "" : v).split(","))
      .map((x) => String(x).trim()).filter(Boolean)
      .filter((x, i, a) => a.indexOf(x) === i);
    const numeros = (v) => lista(v).map((x) => parseInt(x, 10)).filter((n) => !isNaN(n));

    const j = base ? JSON.parse(JSON.stringify(base)) : {};
    const pendiente = !!d.pendiente;
    Object.assign(j, {
      bggId: entero(d.bggId),
      nombre: texto(d.nombre),
      nombreOriginal: texto(d.nombreOriginal),
      anio: entero(d.anio),
      jugadores: { min: entero(d.jugadoresMin), max: entero(d.jugadoresMax), mejorCon: numeros(d.mejorCon), recomendado: numeros(d.recomendado) },
      duracion: { min: entero(d.duracionMin), max: entero(d.duracionMax), estimada: !!(base && base.duracion && base.duracion.estimada) },   // el formulario no gestiona las marcas de estimación: se conservan las existentes
      preparacion: { min: entero(d.preparacionMin), estimada: !!(base && base.preparacion && base.preparacion.estimada) },
      edadMinima: entero(d.edadMinima),
      peso: decimal(d.peso),
      valoracionBGG: decimal(d.valoracionBGG),
      rankingBGG: entero(d.rankingBGG),
      party: !!d.party,
      modo: lista(d.modo),
      ambientacion: lista(d.ambientacion),
      experiencia: lista(d.experiencia),
      categorias: lista(d.categorias),
      mecanicas: lista(d.mecanicas),
      disenadores: lista(d.disenadores),
      editorial: texto(d.editorial),
      descripcion: texto(d.descripcion),
      imagen: texto(d.imagen),
      bggUrl: texto(d.enlace),
      notas: texto(d.notas)
    });
    if (!j.notas) delete j.notas;
    if (!j.bggId) j.bggId = null;
    if (decimal(d.peso) == null) delete j.pesoEstimado;   // si hay base, conserva su marca pesoEstimado
    if (pendiente) j.pendiente = true; else delete j.pendiente;
    if (!pendiente) delete j.sinVerificar;
    return j;
  }

  /** @returns {{campo: string, mensaje: string}[]} lista vacía si todo es correcto */
  validar(j) {
    const e = [];
    const err = (campo, mensaje) => e.push({ campo: campo, mensaje: mensaje });
    const esUrl = (u) => /^(https?:\/\/|data:image\/)/i.test(u);
    if (!j.nombre) err("nombre", tr("val.nombre"));
    if (j.imagen && !esUrl(j.imagen)) err("imagen", tr("val.imagen"));
    if (j.bggUrl && !esUrl(j.bggUrl)) err("enlace", tr("val.enlace"));
    if (j.anio != null && (j.anio < 1800 || j.anio > 2100)) err("anio", tr("val.anio"));
    if (j.pendiente) return e;   // un juego pendiente solo necesita nombre

    const J = j.jugadores, D = j.duracion;
    if (J.min == null || J.min < 1) err("jugadoresMin", tr("val.jugMin"));
    if (J.max == null || J.max < 1) err("jugadoresMax", tr("val.jugMax"));
    if (J.min != null && J.max != null && J.min > J.max) err("jugadoresMax", tr("val.jugMaxMenor"));
    if (D.min == null || D.min < 1) err("duracionMin", tr("val.durMin"));
    if (D.max == null || D.max < 1) err("duracionMax", tr("val.durMax"));
    if (D.min != null && D.max != null && D.min > D.max) err("duracionMax", tr("val.durMaxMenor"));
    if (j.preparacion.min == null || j.preparacion.min < 0) err("preparacionMin", tr("val.prep"));
    if (j.peso == null || j.peso < 1 || j.peso > 5) err("peso", tr("val.peso"));
    if (j.valoracionBGG != null && (j.valoracionBGG < 0 || j.valoracionBGG > 10)) err("valoracionBGG", tr("val.valoracion"));
    if (!j.modo.length) err("modo", tr("val.modo"));
    return e;
  }
}

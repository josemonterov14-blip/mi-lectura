import * as pdfjs from "./pdfjs/pdf.min.js";
import * as almacen from "./almacen.js";
import { parrafos } from "./texto.js";

const $ = (id) => document.getElementById(id);
const ruta = (r) => new URL(r, import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = ruta("pdfjs/pdf.worker.min.js");

const abrirPdf = (datos) => pdfjs.getDocument({
  data: datos,
  cMapUrl: ruta("pdfjs/cmaps/"),
  cMapPacked: true,
  standardFontDataUrl: ruta("pdfjs/standard_fonts/"),
  wasmUrl: ruta("pdfjs/wasm/"),
  iccUrl: ruta("pdfjs/iccs/"),
});

/* ---------- Preferencias ---------- */
const prefs = { modo: "pagina", tema: "claro", letra: 19 };
try { Object.assign(prefs, JSON.parse(localStorage.getItem("prefs"))); } catch { /* valores iniciales */ }
function aplicarPrefs() {
  localStorage.setItem("prefs", JSON.stringify(prefs));
  document.documentElement.dataset.tema = prefs.tema;
  $("texto").style.fontSize = prefs.letra + "px";
}
aplicarPrefs();

/* ---------- Biblioteca ---------- */
let urls = [];
function avisar(mensaje) {
  $("estado").textContent = mensaje;
  $("estado").hidden = !mensaje;
}

async function pintarBiblioteca() {
  const libros = (await almacen.listar()).sort((a, b) => b.abierto - a.abierto);
  urls.forEach(URL.revokeObjectURL);
  urls = [];
  $("vacio").hidden = libros.length > 0;
  $("lista").replaceChildren(...libros.map((libro) => {
    const li = document.createElement("li");
    const boton = document.createElement("button");
    boton.className = "libro";
    const img = document.createElement("img");
    img.className = "portada";
    img.alt = "";
    if (libro.portada) {
      const url = URL.createObjectURL(new Blob([libro.portada], { type: "image/jpeg" }));
      urls.push(url);
      img.src = url;
    }
    const nombre = document.createElement("span");
    nombre.className = "nombre";
    nombre.textContent = libro.titulo;
    const avance = document.createElement("progress");
    avance.max = libro.paginas;
    avance.value = libro.pagina;
    avance.setAttribute("aria-label", "Avance");
    boton.append(img, avance, nombre);
    boton.onclick = () => abrirLibro(libro);

    const pie = document.createElement("div");
    pie.className = "pie";
    const pagina = document.createElement("span");
    pagina.textContent = `Pág. ${libro.pagina} de ${libro.paginas}`;
    const quitar = document.createElement("button");
    quitar.textContent = "Quitar";
    quitar.setAttribute("aria-label", `Quitar ${libro.titulo}`);
    quitar.onclick = () => pedirBorrado(libro);
    pie.append(pagina, quitar);
    li.append(boton, pie);
    return li;
  }));
}

async function crearPortada(doc) {
  const pagina = await doc.getPage(1);
  const base = pagina.getViewport({ scale: 1 });
  const viewport = pagina.getViewport({ scale: 360 / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await pagina.render({ canvas, viewport }).promise;
  const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", 0.8));
  return blob?.arrayBuffer();
}

async function importar(archivo, existentes) {
  if (existentes.some((l) => l.archivo === archivo.name && l.peso === archivo.size)) {
    throw new Error("ya está en tu biblioteca");
  }
  const datos = await archivo.arrayBuffer();
  const tarea = abrirPdf(datos.slice(0)); // pdf.js se queda con la copia
  try {
    const doc = await tarea.promise;
    const libro = {
      id: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""),
      titulo: archivo.name.replace(/\.pdf$/i, "").replace(/_/g, " "),
      archivo: archivo.name,
      peso: archivo.size,
      paginas: doc.numPages,
      pagina: 1,
      marcadores: [],
      abierto: Date.now(),
      portada: await crearPortada(doc).catch(() => undefined),
    };
    await almacen.agregar(libro, datos);
    existentes.push(libro);
  } catch (e) {
    if (e.name === "PasswordException") throw new Error("tiene contraseña; quítasela antes de agregarlo");
    if (e.name === "InvalidPDFException") throw new Error("no es un PDF válido o está dañado");
    if (e.name === "QuotaExceededError") throw new Error("no hay espacio suficiente en el teléfono");
    throw e;
  } finally {
    await tarea.destroy();
  }
}

$("agregar").onclick = () => $("archivos").click();
$("archivos").onchange = async (ev) => {
  const archivos = [...ev.target.files];
  ev.target.value = "";
  if (!archivos.length) return;
  $("agregar").disabled = true;
  const fallos = [];
  try {
    navigator.storage?.persist?.().catch(() => {}); // pide al sistema que no borre los libros
    const existentes = await almacen.listar();
    for (const [i, archivo] of archivos.entries()) {
      avisar(`Agregando ${i + 1} de ${archivos.length}: ${archivo.name}`);
      try { await importar(archivo, existentes); }
      catch (e) { console.error(e); fallos.push(`${archivo.name}: ${e.message}`); }
    }
    avisar(fallos.length ? "No se agregó:\n" + fallos.join("\n") : "");
    await pintarBiblioteca();
  } catch (e) {
    avisar("No se pudo abrir la biblioteca: " + e.message);
  } finally {
    $("agregar").disabled = false;
  }
};

function pedirBorrado(libro) {
  const d = $("borrar");
  $("borrarTexto").textContent = `«${libro.titulo}» se quitará de la app junto con tus marcadores. El archivo original de tu teléfono no se toca.`;
  d.returnValue = "no";
  d.onclose = async () => {
    if (d.returnValue !== "si") return;
    await almacen.quitar(libro.id);
    await pintarBiblioteca();
  };
  d.showModal();
}

/* ---------- Lector ---------- */
let sesion = null; // { libro, tarea, doc, zoom }
let turno = 0;     // descarta dibujos que ya no corresponden
let dibujo = null;

async function abrirLibro(libro) {
  if (sesion) return;
  const s = (sesion = { libro, zoom: 1 });
  avisar("");
  $("titulo").textContent = libro.titulo;
  $("control").max = libro.paginas;
  $("lienzo").width = $("lienzo").height = 0;
  $("texto").replaceChildren();
  $("lector").classList.remove("inmersivo");
  $("biblioteca").hidden = true;
  $("lector").hidden = false;
  history.pushState({ lector: true }, "");
  try {
    const datos = await almacen.leerArchivo(libro.id);
    if (sesion !== s) return;
    s.tarea = abrirPdf(datos);
    s.doc = await s.tarea.promise;
    if (sesion !== s) return;
    libro.abierto = Date.now();
    await irA(libro.pagina);
    $("visor").focus();
  } catch (e) {
    if (sesion !== s) return;
    console.error(e);
    avisar("No se pudo abrir el libro: " + e.message);
    history.back();
  }
}

function cerrarLibro() {
  if (!sesion) return;
  turno++;
  dibujo?.cancel();
  sesion.tarea?.destroy();
  sesion = null;
  $("panel").close();
  $("lector").hidden = true;
  $("biblioteca").hidden = false;
  pintarBiblioteca();
}
window.addEventListener("popstate", cerrarLibro);
$("volver").onclick = () => history.back();

async function irA(n) {
  if (!sesion?.doc) return;
  const { libro } = sesion;
  libro.pagina = Math.min(Math.max(1, n), libro.paginas);
  almacen.guardar(libro).catch(console.error);
  actualizarBarras();
  $("visor").scrollTo(0, 0);
  await mostrar();
}

function actualizarBarras() {
  const { pagina, paginas, marcadores } = sesion.libro;
  $("control").value = pagina;
  $("numero").textContent = `${pagina} / ${paginas}`;
  $("anterior").disabled = pagina === 1;
  $("siguiente").disabled = pagina === paginas;
  $("marcar").setAttribute("aria-pressed", marcadores.includes(pagina));
}

async function mostrar() {
  const s = sesion;
  if (!s?.doc) return;
  const mio = ++turno;
  dibujo?.cancel();
  const enTexto = prefs.modo === "texto";
  $("hoja").hidden = enTexto;
  $("texto").hidden = !enTexto;
  $("visor").classList.toggle("ampliado", !enTexto && s.zoom > 1);
  try {
    const pagina = await s.doc.getPage(s.libro.pagina);
    if (mio !== turno) return;
    if (enTexto) await mostrarTexto(pagina, mio);
    else await mostrarPagina(pagina, mio, s.zoom);
  } catch (e) {
    if (e.name === "RenderingCancelledException" || mio !== turno) return;
    console.error(e);
    const p = document.createElement("p");
    p.className = "nota";
    p.textContent = "No se pudo mostrar esta página.";
    $("hoja").hidden = true;
    $("texto").hidden = false;
    $("texto").replaceChildren(p);
  }
}

async function mostrarPagina(pagina, mio, zoom) {
  const visor = $("visor");
  const base = pagina.getViewport({ scale: 1 });
  const ajuste = Math.min(visor.clientWidth / base.width, 900 / base.width);
  const ancho = base.width * ajuste * zoom, alto = base.height * ajuste * zoom;
  // Nitidez según la pantalla, con tope para no agotar la memoria del teléfono.
  const nitidez = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(12e6 / (ancho * alto)));
  const viewport = pagina.getViewport({ scale: ajuste * zoom * nitidez });
  const nuevo = document.createElement("canvas");
  nuevo.width = Math.floor(viewport.width);
  nuevo.height = Math.floor(viewport.height);
  dibujo = pagina.render({ canvas: nuevo, viewport });
  await dibujo.promise;
  if (mio !== turno) return;
  nuevo.id = "lienzo";
  nuevo.style.width = ancho + "px";
  nuevo.style.height = alto + "px";
  const viejo = $("lienzo");
  viejo.replaceWith(nuevo);
  viejo.width = viejo.height = 0;
}

async function mostrarTexto(pagina, mio) {
  const contenido = await pagina.getTextContent();
  if (mio !== turno) return;
  const bloques = parrafos(contenido.items, pagina.pageNumber);
  const nodos = bloques.map((b) => {
    const el = document.createElement(b.titulo ? "h3" : "p");
    el.textContent = b.texto;
    return el;
  });
  if (!nodos.length) {
    const p = document.createElement("p");
    p.className = "nota";
    p.textContent = "Esta página no tiene texto; puede ser una imagen o un escaneo. Cambia a «Página original» en los ajustes para verla.";
    nodos.push(p);
  }
  $("texto").replaceChildren(...nodos);
}

const pasar = (d) => {
  if (!sesion) return;
  const n = sesion.libro.pagina + d;
  if (n >= 1 && n <= sesion.libro.paginas) irA(n);
};
$("anterior").onclick = () => pasar(-1);
$("siguiente").onclick = () => pasar(1);
$("control").oninput = (e) => { $("numero").textContent = `${e.target.value} / ${sesion.libro.paginas}`; };
$("control").onchange = (e) => irA(+e.target.value);
document.addEventListener("keydown", (e) => {
  if (!sesion || document.querySelector("dialog[open]") || e.target.matches("input")) return;
  if (e.key === "ArrowRight" || e.key === "PageDown") pasar(1);
  if (e.key === "ArrowLeft" || e.key === "PageUp") pasar(-1);
});

/* Toques: orillas pasan página, centro oculta las barras. */
$("visor").onclick = (e) => {
  if (!getSelection().isCollapsed) return;
  const x = e.clientX / window.innerWidth;
  if (x < 0.22) pasar(-1);
  else if (x > 0.78) pasar(1);
  else $("lector").classList.toggle("inmersivo");
};

/* Deslizar para pasar página y pellizcar para ampliar. */
let gesto = null;
const separacion = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
$("visor").addEventListener("touchstart", (e) => {
  if (e.touches.length === 2 && prefs.modo === "pagina") {
    gesto = { pinza: separacion(e.touches), factor: 1 };
  } else if (e.touches.length === 1) {
    gesto = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  } else gesto = null;
}, { passive: true });
$("visor").addEventListener("touchmove", (e) => {
  if (!gesto?.pinza || e.touches.length !== 2) return;
  e.preventDefault();
  const z = sesion.zoom;
  gesto.factor = limitarZoom(z * separacion(e.touches) / gesto.pinza) / z;
  $("hoja").style.transform = `scale(${gesto.factor})`;
}, { passive: false });
$("visor").addEventListener("touchend", async (e) => {
  const g = gesto;
  if (!g || !sesion) return;
  if (g.pinza) {
    gesto = null;
    await cambiarZoom(sesion.zoom * g.factor);
    return;
  }
  gesto = null;
  if (!getSelection().isCollapsed || (prefs.modo === "pagina" && sesion.zoom > 1)) return;
  const dx = e.changedTouches[0].clientX - g.x, dy = e.changedTouches[0].clientY - g.y;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) pasar(dx < 0 ? 1 : -1);
});
$("visor").addEventListener("touchcancel", () => { gesto = null; $("hoja").style.transform = ""; });

const limitarZoom = (z) => Math.min(4, Math.max(1, z));
async function cambiarZoom(z) {
  // Conserva en el centro de la pantalla el mismo punto de la hoja.
  const visor = $("visor"), hoja = $("hoja"), s = sesion;
  const cx = visor.clientWidth / 2, cy = visor.clientHeight / 2;
  const antes = hoja.getBoundingClientRect();
  const fx = (cx - antes.left) / antes.width, fy = (cy - antes.top) / antes.height;
  s.zoom = limitarZoom(z);
  await mostrar();
  if (sesion !== s) return;
  hoja.style.transform = "";
  const ahora = hoja.getBoundingClientRect();
  visor.scrollBy(ahora.left + fx * ahora.width - cx, ahora.top + fy * ahora.height - cy);
  pintarTamano();
}

/* ---------- Marcadores y ajustes ---------- */
$("marcar").onclick = () => {
  const { libro } = sesion;
  const i = libro.marcadores.indexOf(libro.pagina);
  if (i >= 0) libro.marcadores.splice(i, 1);
  else libro.marcadores.push(libro.pagina);
  libro.marcadores.sort((a, b) => a - b);
  almacen.guardar(libro).catch(console.error);
  actualizarBarras();
};

function pintarTamano() {
  const enTexto = prefs.modo === "texto";
  $("tamanoNombre").textContent = enTexto ? "Tamaño de letra" : "Zoom";
  $("tamanoValor").textContent = enTexto ? prefs.letra : Math.round(sesion.zoom * 100) + "%";
}

$("ajustes").onclick = () => {
  for (const campo of ["modo", "tema"]) {
    document.querySelector(`input[name=${campo}][value=${prefs[campo]}]`).checked = true;
  }
  pintarTamano();
  const { marcadores } = sesion.libro;
  const nodos = marcadores.map((n) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.textContent = `Página ${n}`;
    b.onclick = () => { $("panel").close(); irA(n); };
    li.append(b);
    return li;
  });
  if (!nodos.length) {
    const li = document.createElement("li");
    li.className = "nota";
    li.textContent = "Toca la cinta de arriba para marcar una página.";
    nodos.push(li);
  }
  $("marcadores").replaceChildren(...nodos);
  $("panel").showModal();
};
$("panel").onclick = (e) => { if (e.target === $("panel") && e.clientY < $("panel").getBoundingClientRect().top) $("panel").close(); };
$("panel").addEventListener("change", (e) => {
  prefs[e.target.name] = e.target.value;
  aplicarPrefs();
  if (e.target.name === "modo") { $("visor").scrollTo(0, 0); mostrar(); pintarTamano(); }
});
function ajustarTamano(d) {
  if (prefs.modo === "texto") {
    prefs.letra = Math.min(36, Math.max(13, prefs.letra + d * 2));
    aplicarPrefs();
    pintarTamano();
  } else cambiarZoom(sesion.zoom + d * 0.25);
}
$("menos").onclick = () => ajustarTamano(-1);
$("mas").onclick = () => ajustarTamano(1);

/* Redibuja al girar el teléfono. */
let espera, anchoPrevio = window.innerWidth;
window.addEventListener("resize", () => {
  if (window.innerWidth === anchoPrevio) return;
  anchoPrevio = window.innerWidth;
  clearTimeout(espera);
  espera = setTimeout(() => { if (sesion && prefs.modo === "pagina") mostrar(); }, 150);
});

/* ---------- Inicio ---------- */
if (history.state?.lector) history.replaceState(null, "");
pintarBiblioteca().catch((e) => avisar("No se pudo abrir la biblioteca: " + e.message));
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(console.error);

// Ubica los subrayados por su texto y no por su posición en pantalla. Así la misma
// marca sirve en "Página original", en "Solo texto" y con cualquier tamaño de letra.
const IGNORAR = /[\s\-\u00ad]/; // espacios y guiones cambian entre una vista y otra
const limpiar = (t) => t.replace(/[\s\-\u00ad]/g, "");

// Devuelve { texto, clave, n, pos } para lo seleccionado dentro de raiz, o null.
export function leerSeleccion(raiz) {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return null;
  const rango = sel.getRangeAt(0).cloneRange();
  if (!rango.intersectsNode(raiz)) return null;
  const todo = document.createRange();
  todo.selectNodeContents(raiz);
  if (rango.compareBoundaryPoints(Range.START_TO_START, todo) < 0) rango.setStart(todo.startContainer, todo.startOffset);
  if (rango.compareBoundaryPoints(Range.END_TO_END, todo) > 0) rango.setEnd(todo.endContainer, todo.endOffset);
  const clave = limpiar(rango.toString());
  if (!clave) return null;
  const antes = document.createRange();
  antes.selectNodeContents(raiz);
  antes.setEnd(rango.startContainer, rango.startOffset);
  const pos = limpiar(antes.toString()).length;
  const completo = limpiar(raiz.textContent);
  let n = 0;
  for (let p = completo.indexOf(clave); p >= 0 && p < pos; p = completo.indexOf(clave, p + 1)) n++;
  const texto = sel.toString()
    .replace(/(\p{L})[-\u00ad]\s*\n\s*(?=\p{Ll})/gu, "$1") // une palabras cortadas al final de línea
    .replace(/\s+/g, " ").trim();
  return { texto, clave, n, pos };
}

function indexar(raiz) {
  const mapa = [];
  let completo = "";
  const pasos = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  while (pasos.nextNode()) {
    const nodo = pasos.currentNode;
    for (let i = 0; i < nodo.data.length; i++) {
      if (IGNORAR.test(nodo.data[i])) continue;
      completo += nodo.data[i];
      mapa.push([nodo, i]);
    }
  }
  return { mapa, completo };
}

// Dibuja las marcas en capa, a partir del texto que hay en raiz.
export function dibujar(raiz, capa, lista) {
  capa.replaceChildren();
  if (!lista.length) return;
  const { mapa, completo } = indexar(raiz);
  const caja = capa.getBoundingClientRect();
  const escala = caja.width / capa.offsetWidth || 1; // mientras se pellizca, la hoja está escalada
  for (const s of lista) {
    let ini = -1;
    for (let i = 0, p = -1; i <= s.n; i++) {
      p = completo.indexOf(s.clave, p + 1);
      if (p < 0) break;
      ini = p;
    }
    if (ini < 0) continue;
    const fin = ini + s.clave.length - 1;
    for (let i = ini; i <= fin;) {
      const [nodo, desde] = mapa[i];
      let j = i;
      while (j < fin && mapa[j + 1][0] === nodo) j++;
      const r = document.createRange();
      r.setStart(nodo, desde);
      r.setEnd(nodo, mapa[j][1] + 1);
      for (const c of r.getClientRects()) {
        const marca = document.createElement("div");
        marca.className = "marca " + s.tipo;
        marca.dataset.id = s.id;
        marca.style.left = (c.left - caja.left) / escala + "px";
        marca.style.top = (c.top - caja.top) / escala + "px";
        marca.style.width = c.width / escala + "px";
        marca.style.height = c.height / escala + "px";
        capa.append(marca);
      }
      i = j + 1;
    }
  }
}

// Id del subrayado que hay bajo el dedo, si hay alguno.
export function tocado(capa, x, y) {
  for (const m of capa.children) {
    const c = m.getBoundingClientRect();
    if (x >= c.left - 2 && x <= c.right + 2 && y >= c.top - 4 && y <= c.bottom + 4) return m.dataset.id;
  }
  return null;
}

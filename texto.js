// Convierte los fragmentos de texto de una página PDF en párrafos legibles.
const mediana = (n) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];

export function parrafos(items, numero) {
  const lineas = [];
  let actual = null;
  for (const it of items) {
    if (it.str === undefined) continue;
    const x = it.transform[4], y = it.transform[5];
    const alto = Math.hypot(it.transform[2], it.transform[3]) || it.height;
    if (it.str.trim()) {
      if (actual && Math.abs(actual.y - y) > alto * 0.6) actual = null;
      if (!actual) lineas.push((actual = { texto: "", x, y, fin: x, alto }));
      const hueco = x - actual.fin > alto * 0.2;
      if (hueco && actual.texto && !/\s$/.test(actual.texto)) actual.texto += " ";
      actual.texto += it.str;
      actual.fin = x + it.width;
      actual.alto = Math.max(actual.alto, alto);
    } else if (actual && it.str) {
      actual.texto += " ";
    }
    if (it.hasEOL) actual = null;
  }
  if (!lineas.length) return [];

  const altoNormal = mediana(lineas.map((l) => l.alto));
  const derecha = Math.max(...lineas.map((l) => l.fin));
  const saltos = lineas.slice(1).map((l, i) => lineas[i].y - l.y).filter((s) => s > 0);
  const saltoNormal = saltos.length ? mediana(saltos) : altoNormal * 1.3;

  const bloques = [];
  let previa = null;
  for (const l of lineas) {
    const texto = l.texto.replace(/\s+/g, " ").trim();
    const titulo = l.alto > altoNormal * 1.2;
    const salto = previa ? previa.y - l.y : 0;
    const nuevo = !previa || titulo !== previa.titulo ||
      salto < 0 || salto > saltoNormal * 1.4 ||
      (!titulo && l.x - previa.x > altoNormal * 0.8 && /[.:!?»"”]$/.test(previa.texto)) ||
      (!titulo && previa.fin < derecha * 0.85 && /[.:!?»"”]$/.test(previa.texto)) ||
      /^[•●▪–]\s/.test(texto);
    if (nuevo) bloques.push({ titulo, texto });
    else {
      const b = bloques[bloques.length - 1];
      const partida = /\p{L}[-\u00ad]$/u.test(b.texto) && /^\p{Ll}/u.test(texto);
      b.texto = partida ? b.texto.slice(0, -1) + texto : b.texto + " " + texto;
    }
    previa = { ...l, texto, titulo };
  }
  // El número de página impreso ("- 12 -" o "12") estorba al leer solo texto.
  const esNumero = (b) => /^[-–—]\s*\d{1,4}\s*[-–—]$/.test(b.texto) || b.texto === String(numero);
  return bloques.filter((b, i) => !((i === 0 || i === bloques.length - 1) && esNumero(b)));
}

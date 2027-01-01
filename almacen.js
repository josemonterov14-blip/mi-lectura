// Guarda los libros dentro del teléfono (IndexedDB). Nada sale del dispositivo.
let conexion;

function abrir() {
  conexion ??= new Promise((ok, mal) => {
    const r = indexedDB.open("mi-lectura", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("libros", { keyPath: "id" });
      r.result.createObjectStore("archivos"); // id -> ArrayBuffer
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { conexion = undefined; mal(r.error); };
  });
  return conexion;
}

async function operar(modo, accion) {
  const db = await abrir();
  return new Promise((ok, mal) => {
    const t = db.transaction(["libros", "archivos"], modo);
    const pedido = accion(t.objectStore("libros"), t.objectStore("archivos"));
    t.oncomplete = () => ok(pedido?.result);
    t.onerror = t.onabort = () => mal(t.error);
  });
}

export const listar = () => operar("readonly", (l) => l.getAll());
export const leerArchivo = (id) => operar("readonly", (_, a) => a.get(id));
export const guardar = (libro) => operar("readwrite", (l) => l.put(libro));
export const agregar = (libro, datos) =>
  operar("readwrite", (l, a) => { a.put(datos, libro.id); return l.put(libro); });
export const quitar = (id) =>
  operar("readwrite", (l, a) => { a.delete(id); return l.delete(id); });

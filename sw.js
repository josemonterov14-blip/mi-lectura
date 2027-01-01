// Permite usar la app sin internet. Sube VERSION cada vez que cambie algún archivo.
importScripts("motor-archivos.js");
const PREFIJO = "mi-lectura-";
const VERSION = PREFIJO + "5";
const PROPIOS = [
  "./", "index.html", "estilos.css", "app.js", "almacen.js", "texto.js", "subrayados.js",
  "manifest.webmanifest", "iconos/icono-180.png", "iconos/icono-192.png", "iconos/icono-512.png",
];

self.addEventListener("install", (e) => {
  const pedidos = [...PROPIOS, ...self.MOTOR].map((u) => new Request(u, { cache: "reload" }));
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(pedidos)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIJO) && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.open(VERSION)
    .then((c) => c.match(e.request, { ignoreSearch: true }))
    .then((r) => r || fetch(e.request)));
});

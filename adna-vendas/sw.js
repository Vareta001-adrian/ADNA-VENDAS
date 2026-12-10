// sw.js — Adna Vendas (service worker do PWA)
// Guarda os arquivos do aplicativo no aparelho para ele abrir
// rápido e poder ser instalado. Os dados dos clientes NÃO ficam
// aqui: ficam no localStorage e no Supabase (ver app.js).

var VERSAO_CACHE = "adna-vendas-v2";
var ARQUIVOS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./logic.js",
  "./config.js",
  "./manifest.webmanifest",
  "./icons/icon-192.svg",
  "./icons/icon-512.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", function (evento) {
  evento.waitUntil(
    caches.open(VERSAO_CACHE).then(function (cache) {
      return cache.addAll(ARQUIVOS);
    })
  );
});

self.addEventListener("activate", function (evento) {
  evento.waitUntil(
    caches.keys().then(function (chaves) {
      return Promise.all(
        chaves
          .filter(function (chave) { return chave !== VERSAO_CACHE; })
          .map(function (chave) { return caches.delete(chave); })
      );
    })
  );
});

// Primeiro tenta a rede; se não tiver internet, usa o cache.
self.addEventListener("fetch", function (evento) {
  if (evento.request.method !== "GET") return;
  evento.respondWith(
    fetch(evento.request)
      .then(function (resposta) {
        var copia = resposta.clone();
        caches.open(VERSAO_CACHE).then(function (cache) {
          cache.put(evento.request, copia);
        });
        return resposta;
      })
      .catch(function () {
        return caches.match(evento.request);
      })
  );
});

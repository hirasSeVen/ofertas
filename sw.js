// Deixa o app abrir sem internet e instalar na tela inicial.
// A página principal vem sempre da internet quando dá (para pegar as atualizações); sem internet, usa a cópia guardada.
// Fontes, imagens e peças: usa a cópia guardada e atualiza por trás.
const CACHE = "vendas-v1";

// Cabeçalhos que deixam a página "isolada": assim a IA do fundo pode usar vários núcleos do processador (bem mais rápida).
// O GitHub Pages não manda esses cabeçalhos, então o próprio app os coloca nas respostas do site.
function isolar(r) {
  if (!r || r.type === "opaque" || r.status === 0) return r;
  const h = new Headers(r.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
const BASICO = [
  "./", "index.html", "manifest.webmanifest",
  "fonts/Anton-Regular.ttf", "fonts/Montserrat-BlackItalic.ttf",
  "assets/logo.png", "icones/icone-192.png", "icones/icone-512.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASICO)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // a IA e outros sites passam direto

  if (req.mode === "navigate" || url.pathname.endsWith("/index.html") || url.pathname.endsWith("/")) {
    e.respondWith(fetch(req).then(r => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put("index.html", copia)); }
      return r;
    }).catch(() => caches.match("index.html")).then(isolar));
    return;
  }

  e.respondWith(caches.open(CACHE).then(async c => {
    const guardada = await c.match(req, { ignoreSearch: true });
    const daRede = fetch(req).then(r => { if (r.ok && r.type === "basic") c.put(req, r.clone()); return r; }).catch(() => guardada);
    return isolar(await (guardada || daRede));
  }));
});

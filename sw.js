// Deixa o app abrir sem internet e instalar na tela inicial.
// A página principal vem sempre da internet quando dá (para pegar as atualizações); sem internet, usa a cópia guardada.
// Fontes, imagens e peças: usa a cópia guardada e atualiza por trás.
const CACHE = "vendas-v2"; // mude o número quando trocar fontes, ícones ou imagens com o mesmo nome
const CACHE_IA = "ia-v1"; // modelo de recorte e onnxruntime (dezenas de MB): guardados de vez, nunca apagados numa atualização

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
    .then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== CACHE_IA).map(k => caches.delete(k))))
    // versões antigas guardavam os arquivos da IA também aqui: tira a cópia repetida
    .then(() => caches.open(CACHE)).then(c => c.keys().then(rs => Promise.all(rs.filter(r => new URL(r.url).pathname.includes("/ia/")).map(r => c.delete(r)))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // a IA e outros sites passam direto

  const ehApp = url.pathname.endsWith("/index.html") || url.pathname.endsWith("/");
  if (ehApp) {
    // rede primeiro, mas com prazo: com sinal fraco, depois de 4 s abre a cópia guardada
    // (a versão nova continua baixando e fica para a próxima abertura)
    // o prazo conta até a página chegar inteira, não só o começo da resposta
    let gravando = Promise.resolve();
    const daRede = fetch(req).then(async r => {
      // servidor com erro (404/503): se tem a cópia guardada, abre ela no lugar da página de erro
      if (!r.ok) { const guardada = await caches.match("index.html"); if (guardada) return guardada; }
      const corpo = await r.arrayBuffer();
      const pronta = new Response(corpo, { status: r.status, statusText: r.statusText, headers: r.headers });
      if (r.ok) { const copia = pronta.clone(); gravando = caches.open(CACHE).then(c => c.put("index.html", copia)); }
      return pronta;
    });
    // o service worker só pode parar depois de guardar a versão nova (sem atrasar a tela)
    e.waitUntil(daRede.then(() => gravando).catch(() => {}));
    const prazo = new Promise(ok => setTimeout(ok, 4000)).then(() => caches.match("index.html")).then(c => c || daRede);
    e.respondWith(Promise.race([daRede, prazo]).catch(() => caches.match("index.html")).then(r => r || daRede).then(isolar));
    return;
  }
  // outras páginas (ex.: decifrar.html) não trocam a cópia guardada do app
  if (req.mode === "navigate") { e.respondWith(fetch(req).catch(async () => (await caches.match(req)) || new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sem internet</title><body style="font:20px system-ui,sans-serif;padding:28px;color:#1e2a3a;background:#f6f7fb"><p>📶 Sem internet. Conecte e abra de novo.</p><button onclick="location.reload()" style="font:700 18px system-ui;padding:14px 22px;border:0;border-radius:12px;background:#2f6fbf;color:#fff">Tentar de novo</button></body></html>', { headers: { "content-type": "text/html; charset=utf-8" } }))); return; }

  // arquivos da IA: usa a cópia guardada e só baixa se não tiver (o nome do arquivo muda quando o modelo muda)
  if (url.pathname.includes("/ia/")) {
    e.respondWith(caches.open(CACHE_IA).then(async c => {
      const guardada = await c.match(req, { ignoreSearch: true });
      if (guardada) return isolar(guardada);
      const r = await fetch(req);
      if (r.ok && r.type === "basic") c.put(req, r.clone()).catch(() => {});
      return isolar(r);
    }));
    return;
  }

  e.respondWith(caches.open(CACHE).then(async c => {
    const guardada = await c.match(req, { ignoreSearch: true });
    const daRede = fetch(req).then(r => { if (r.ok && r.type === "basic") c.put(req, r.clone()); return r; }).catch(() => guardada);
    return isolar(await (guardada || daRede));
  }));
});

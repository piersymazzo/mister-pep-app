// Service worker: l'app funziona anche senza rete (i dati restano sul dispositivo
// e si sincronizzano appena torna la connessione). Le chiamate a GitHub non passano dalla cache.
const CACHE = 'mister-pep-v1.12.0';
const FILE = [
  './', './index.html', './style.css', './app.js', './chat.js', './distinta.js', './formazione.js', './manifest.webmanifest',
  './vendor/jspdf.umd.min.js', './vendor/jspdf.plugin.autotable.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs',
  './icone/icona-192.png', './icone/icona-512.png', './icone/monogramma.png', './icone/logo-pdf.png', './icone/favicon-48.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // rete prima (per avere sempre l'ultima versione), cache se offline
  e.respondWith(
    // no-cache: chiede sempre al sito se il file è cambiato (la cache del browser di GitHub dura 10 minuti)
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      const copia = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});

/* Mister Pep – lettura della NOSTRA distinta (PDF scaricato dal portale LND).
 * Il PDF viene letto sul dispositivo con pdf.js (Mozilla) e NON viene salvato:
 * contiene date di nascita e documenti dei ragazzi. Si tengono solo numero di maglia e nome.
 */
'use strict';
const DIST = {};          // anteprime in attesa di conferma, per partita
let PDFJS = null;
async function caricaPdfJs() {
  if (PDFJS) return PDFJS;
  PDFJS = await import('./vendor/pdfjs/pdf.min.mjs');
  PDFJS.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  return PDFJS;
}
async function righePdf(buf) {
  const pdfjs = await caricaPdfJs();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const righe = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const it = tc.items.filter(x => x.str.trim()).map(x => ({ s: x.str.trim(), x: x.transform[4], y: x.transform[5] + (doc.numPages - i) * 10000 }));
    it.sort((a, b) => b.y - a.y || a.x - b.x);
    let cur = null;
    for (const t of it) { if (!cur || Math.abs(cur.y - t.y) > 2) { cur = { y: t.y, p: [] }; righe.push(cur); } cur.p.push(t); }
  }
  righe.forEach(r => r.p.sort((a, b) => a.x - b.x));
  return righe;
}
// Una riga giocatore: [progressivo] numero data-di-nascita ...; il nome sta su una riga a sé, appena sopra o sotto
function leggiDistinta(righe) {
  const RE_DATA = /^\d\d\/\d\d\/\d{4}$/, RE_ORA = /^(\d\d)\/(\d\d)\/(\d{4}) \d\d:\d\d$/;
  const numeri = [], nomi = [], date = [];
  let gara = '';
  for (const r of righe) {
    const testo = r.p.map(t => t.s).join(' ');
    if (!gara && / - /.test(testo) && /BREMBANA/i.test(testo) && !/Distinta/i.test(testo)) gara = testo;
    const m = testo.match(/(\d\d)\/(\d\d)\/(\d{4}) \d\d:\d\d/); if (m) date.push({ data: `${m[3]}-${m[2]}-${m[1]}`, dopoGara: !!gara });
    const k = r.p.findIndex(t => RE_DATA.test(t.s));
    if (k > 0 && /^\d{1,2}$/.test(r.p[k - 1].s)) {
      numeri.push({ y: r.y, n: +r.p[k - 1].s, anno: +r.p[k].s.slice(6), portiere: r.p.some(t => t.s === '(P)') });
      continue;
    }
    if (r.p.length === 1 && /^[A-ZÀ-Ý' .-]{4,}$/.test(r.p[0].s) && /\s/.test(r.p[0].s) && r.p[0].x > 60 && r.p[0].x < 280) nomi.push({ y: r.y, nome: r.p[0].s });
  }
  // abbina ogni numero al nome più vicino in verticale
  const usati = new Set(), giocatori = [];
  for (const n of numeri) {
    let best = null;
    nomi.forEach((x, i) => { if (usati.has(i)) return; const d = Math.abs(x.y - n.y); if (d < 14 && (!best || d < best.d)) best = { i, d }; });
    if (best) { usati.add(best.i); giocatori.push({ ...n, nome: nomi[best.i].nome }); }
  }
  // nel PDF ci sono la data di stampa e quella della gara: la gara non è mai prima della stampa
  const dGara = date.map(d => d.data).sort().pop();
  return { giocatori, data: dGara || null, gara };
}
function trovaInRosa(nome) {
  const t = token(nome);
  const ug = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  return S.dati.giocatori.find(g => ug(token(g.nomeLND || g.nome), t)) || S.dati.giocatori.find(g => ug(token(g.nome), t)) || S.dati.giocatori.find(g => stessoNome(g.nomeLND || g.nome, nome));
}
async function caricaDistintaAvb(input) {
  const pid = input.dataset.distintaAvb, p = S.dati.partite.find(x => x.id === pid); const f = input.files[0]; input.value = '';
  if (!p || !f) return;
  DIST[pid] = { stato: 'leggo' }; render();
  try {
    const d = leggiDistinta(await righePdf(await f.arrayBuffer()));
    if (!d.giocatori.length) throw new Error('non trovo l\'elenco dei giocatori: è la distinta PDF del portale LND?');
    d.giocatori.forEach(x => { x.g = trovaInRosa(x.nome); });
    DIST[pid] = { stato: 'pronta', ...d };
  } catch (e) { DIST[pid] = { stato: 'errore', errore: e.message }; }
  render();
}
function cardDistinta(p) {
  const d = DIST[p.id];
  const bottone = `<label class="btn piccolo" style="cursor:pointer">📎 ${Object.keys(p.giocatori || {}).length ? 'Ricarica' : 'Carica'} la nostra distinta (PDF LND)<input type="file" accept="application/pdf" hidden data-distinta-avb="${p.id}"></label>`;
  if (!d) return `<div class="card distinta"><div class="riga">${bottone}${p.distintaLetta ? `<span class="sotto">✓ Convocati presi dalla distinta il ${dataBreve(p.distintaLetta)}</span>` : ''}</div>
    <p class="sotto">Carica il PDF della distinta scaricato dal portale LND: convocati e numeri si compilano da soli (1-11 titolari, dal 12 panchina). Il file non viene salvato.</p></div>`;
  if (d.stato === 'leggo') return '<div class="card distinta"><p>📄 Leggo la distinta…</p></div>';
  if (d.stato === 'errore') return `<div class="card distinta"><div class="alert ko">Non riesco a leggere la distinta: ${esc(d.errore)}</div>${bottone}</div>`;
  const inRosa = d.giocatori.filter(x => x.g), fuori = d.giocatori.filter(x => !x.g);
  const ids = new Set(inRosa.map(x => x.g.id));
  const tolti = Object.keys(p.giocatori || {}).filter(id => !ids.has(id)).map(giocatore).filter(Boolean);
  const avvisoData = d.data && d.data !== p.data ? `<div class="alert medio">⚠️ La distinta è per il ${dataLunga(d.data)}, la partita nell'app è il ${dataLunga(p.data)}.</div>` : '';
  const riga = x => `<div class="voce"><div class="princ"><b>${x.n}. ${esc(x.g ? x.g.nome : x.nome)}${x.portiere ? ' <span class="badge">P</span>' : ''}</b>${x.g ? '' : '<span class="sotto">fuori rosa: non lo aggiungo</span>'}</div>
    <span class="dx">${x.n <= 11 ? '<span class="badge ok">titolare</span>' : '<span class="badge">panchina</span>'}</span></div>`;
  return `<div class="card distinta"><h3>Distinta letta: ${d.giocatori.length} giocatori</h3>
    ${d.gara ? `<p class="sotto">${esc(d.gara)}${d.data ? ' · ' + dataLunga(d.data) : ''}</p>` : ''}
    ${avvisoData}
    <div class="lista">${d.giocatori.sort((a, b) => a.n - b.n).map(riga).join('')}</div>
    ${fuori.length ? `<p class="sotto">${fuori.length} fuori rosa (presi da un'altra squadra): restano fuori dalle statistiche.</p>` : ''}
    <p class="sotto">Se al campo cambiate qualcosa a penna, lo correggo io quando leggo il referto.</p>
    ${tolti.length ? `<p class="sotto">Tolgo dai convocati perché non sono in distinta: ${tolti.map(g => esc(g.nome)).join(', ')}.</p>` : ''}
    <div class="riga" style="margin-top:8px"><button class="btn" data-act="applica-distinta" data-id="${p.id}">✓ Applica ai convocati</button><button class="btn sec" data-act="annulla-distinta" data-id="${p.id}">Annulla</button></div></div>`;
}
AZIONI['applica-distinta'] = b => {
  const p = S.dati.partite.find(x => x.id === b.dataset.id), d = DIST[b.dataset.id]; if (!p || !d) return;
  const vecchi = p.giocatori || {}, nuovi = {};
  for (const x of d.giocatori) if (x.g) nuovi[x.g.id] = { min: 0, gol: 0, ...(vecchi[x.g.id] || {}), n: x.n };
  // chi era convocato nell'app ma non è in distinta: lo tengo solo se ha già minuti, gol o cartellini segnati
  for (const [id, x] of Object.entries(vecchi)) if (!nuovi[id] && (x.min || x.gol || x.amm || x.esp)) nuovi[id] = x;
  p.giocatori = nuovi; p.distintaLetta = OGGI();
  const fuori = d.giocatori.filter(x => !x.g);
  if (fuori.length) p.fuoriRosa = fuori.map(x => ({ n: x.n, nome: x.nome }));   // solo numero e nome
  else delete p.fuoriRosa;
  delete DIST[p.id]; modificato(p); render(); avviso('Convocati aggiornati dalla distinta ✓');
};
AZIONI['annulla-distinta'] = b => { delete DIST[b.dataset.id]; render(); };
document.addEventListener('change', e => { if (e.target.dataset?.distintaAvb) caricaDistintaAvb(e.target); });

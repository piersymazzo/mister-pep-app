/* Mister Pep – gestione squadra
 * App statica (GitHub Pages). I dati stanno in un repository GitHub PRIVATO
 * e vengono letti/scritti con l'API di GitHub tramite una chiave personale
 * salvata solo sul dispositivo. Nessun dato e' contenuto in questo codice.
 */
'use strict';
const VERSIONE = '1.12.0';
const OGGI = () => new Date().toISOString().slice(0, 10);
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const RUOLI = ['Portiere', 'Difensore', 'Esterno', 'Centrocampista', 'Attaccante'];
const TIPI = { campionato: 'Campionato', coppa: 'Coppa', torneo: 'Torneo', amichevole: 'Amichevole' };
const TURNI_COPPA = ['Girone', 'Trentaduesimi di finale', 'Sedicesimi di finale', 'Ottavi di finale', 'Quarti di finale', 'Semifinale', 'Finale'];
const CODICI = { P: 'Presente', A: 'Assente', I: 'Infortunato', M: 'Malato' };

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => x == null ? '–' : Math.round(x * 100) + '%';
const clsPct = x => x == null ? '' : x >= 0.8 ? 'alto' : x >= 0.6 ? 'medio' : 'basso';
const dataBreve = d => d ? new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
const dataLunga = d => d ? new Date(d + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const nuovoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// ------------------------------------------------------------------ stato
const S = {
  imp: JSON.parse(localStorage.getItem('mp_impostazioni') || '{}'),
  config: null, stagione: null, dati: null, lnd: null, sha: {}, altre: {},
  sporco: false, salvando: false, ancora: false, statoSync: '',
  ui: { periodo: 'stagione', filtroTipi: 'tutte', ordina: 'rosa', tabClass: 'classifica' },
};
S.imp.owner = S.imp.owner || 'piersymazzo';
S.imp.repo = S.imp.repo || 'mister-pep-dati';
S.imp.branch = S.imp.branch || 'main';
const LOCALE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('locale');

function salvaImp() { localStorage.setItem('mp_impostazioni', JSON.stringify(S.imp)); }
function avviso(t, ms = 2600) {
  const el = $('#avviso'); el.textContent = t; el.hidden = false;
  clearTimeout(avviso.t); avviso.t = setTimeout(() => el.hidden = true, ms);
}

// ------------------------------------------------------------------ GitHub
function b64enc(str) {
  const bytes = new TextEncoder().encode(str); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64dec(b64) {
  const bin = atob(b64.replace(/\s/g, '')); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
async function api(url, opt = {}) {
  const r = await fetch(url.startsWith('http') ? url : `https://api.github.com${url}`, {
    cache: 'no-store', ...opt,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${S.imp.token}`,
      'X-GitHub-Api-Version': '2022-11-28', ...(opt.headers || {}) },
  });
  if (!r.ok) { const e = new Error(`GitHub ${r.status}`); e.status = r.status; try { e.info = await r.json(); } catch { } throw e; }
  return r.status === 204 ? null : r.json();
}
const percorso = p => `/repos/${S.imp.owner}/${S.imp.repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}`;
async function leggi(path) {
  if (LOCALE) {
    const r = await fetch(`_dati/${path}?t=${Date.now()}`); if (!r.ok) return null;
    return { json: await r.json(), sha: 'locale' };
  }
  try {
    const j = await api(`${percorso(path)}?ref=${S.imp.branch}`);
    let testo = j.content ? b64dec(j.content) : '';
    if (!testo && j.sha) testo = b64dec((await api(`/repos/${S.imp.owner}/${S.imp.repo}/git/blobs/${j.sha}`)).content);
    return { json: JSON.parse(testo), sha: j.sha };
  } catch (e) { if (e.status === 404) return null; throw e; }
}
async function scrivi(path, obj, sha, msg) {
  if (LOCALE) return 'locale';
  const corpo = { message: msg || `app: aggiorna ${path}`, content: b64enc(JSON.stringify(obj, null, 1) + '\n'), branch: S.imp.branch };
  if (sha) corpo.sha = sha;
  const j = await api(percorso(path), { method: 'PUT', body: JSON.stringify(corpo) });
  return j.content.sha;
}
async function scriviBinario(path, base64, msg) {
  let sha; try { sha = (await api(`${percorso(path)}?ref=${S.imp.branch}`)).sha; } catch { }
  const corpo = { message: msg, content: base64, branch: S.imp.branch }; if (sha) corpo.sha = sha;
  return api(percorso(path), { method: 'PUT', body: JSON.stringify(corpo) });
}

// ------------------------------------------------------------------ fusione (due dispositivi che modificano insieme)
const COLLEZIONI = ['giocatori', 'allenamenti', 'partite', 'avversari'];
function unisci(remoto, locale) {
  if (!remoto) return locale; if (!locale) return remoto;
  const out = (locale._aggMeta || 0) > (remoto._aggMeta || 0) ? { ...remoto, ...locale } : { ...locale, ...remoto };
  const tomb = new Map();
  [...(remoto._cancellati || []), ...(locale._cancellati || [])].forEach(t => tomb.set(t.id, t));
  out._cancellati = [...tomb.values()];
  for (const c of COLLEZIONI) {
    const m = new Map();
    (remoto[c] || []).forEach(x => m.set(x.id, x));
    (locale[c] || []).forEach(x => {
      const r = m.get(x.id); if (!r || (x.agg || 0) > (r.agg || 0)) m.set(x.id, x);
      if (r && c === 'partite') { const v = m.get(x.id), a = v === x ? r : x; // documenti caricati: mai persi
        for (const k of ['referti', 'distinteAvv']) if ((a[k] || []).length) v[k] = [...new Set([...(v[k] || []), ...a[k]])]; }
    });
    const ordine = (locale[c] || []).map(x => x.id);
    out[c] = [...m.values()].filter(x => !tomb.has(x.id))
      .sort((a, b) => (ordine.indexOf(a.id) + 1 || 1e9) - (ordine.indexOf(b.id) + 1 || 1e9));
  }
  return out;
}

// ------------------------------------------------------------------ caricamento e salvataggio
const pathStagione = s => `stagioni/${s}/stagione.json`;
const pathLnd = s => `stagioni/${s}/lnd.json`;
function cacheSalva() {
  localStorage.setItem('mp_cache', JSON.stringify({ config: S.config, stagione: S.stagione, dati: S.dati, lnd: S.lnd, sha: S.sha, sporco: S.sporco }));
}
function cacheCarica() {
  try { const c = JSON.parse(localStorage.getItem('mp_cache') || 'null'); if (c) Object.assign(S, c); return !!c; } catch { return false; }
}
function statoSync(s, testo) {
  S.statoSync = s; const b = $('#stato-sync');
  b.className = 'stato ' + (s === 'ok' ? '' : s === 'errore' ? 'ko' : 'attesa');
  b.textContent = testo;
}
async function sincronizza(silenzioso) {
  if (!S.imp.token && !LOCALE) return;
  statoSync('attesa', 'Sincronizzo…');
  try {
    const cfg = await leggi('config.json');
    if (!cfg) throw Object.assign(new Error('config.json non trovato'), { status: 404 });
    S.config = cfg.json; S.sha['config.json'] = cfg.sha;
    const stagione = S.imp.stagioneVista && S.config.stagioni.includes(S.imp.stagioneVista) ? S.imp.stagioneVista : S.config.stagioneCorrente;
    const cambio = stagione !== S.stagione;
    const [st, ln] = await Promise.all([leggi(pathStagione(stagione)), leggi(pathLnd(stagione))]);
    const locale = (!cambio && S.sporco) ? S.dati : null;
    S.stagione = stagione;
    S.dati = locale ? unisci(st?.json, locale) : (st?.json || nuovaStagioneVuota(stagione));
    S.sha[pathStagione(stagione)] = st?.sha;
    S.lnd = ln?.json || {};
    if (locale) { S.sporco = true; await salva(); }
    cacheSalva();
    statoSync('ok', 'Aggiornato ✓');
    if (!silenzioso || cambio) render();
  } catch (e) {
    console.error(e);
    if (e.status === 401 || e.status === 403) statoSync('errore', 'Chiave non valida');
    else if (e.status === 404) statoSync('errore', 'Archivio non trovato');
    else statoSync(S.sporco ? 'attesa' : 'errore', S.sporco ? 'Offline: modifiche in attesa' : 'Offline');
    if (!S.dati) render();
  }
}
function modificato(record) {
  if (record) record.agg = Date.now();
  S.sporco = true; cacheSalva();
  statoSync('attesa', 'Da salvare…');
  clearTimeout(modificato.t); modificato.t = setTimeout(salva, 1200);
}
function modificatoMeta() { S.dati._aggMeta = Date.now(); modificato(); }
async function salva() {
  if (!S.sporco) return;
  if (S.salvando) { S.ancora = true; return; }
  S.salvando = true; statoSync('attesa', 'Salvo…');
  const path = pathStagione(S.stagione);
  try {
    try { S.sha[path] = await scrivi(path, S.dati, S.sha[path]); }
    catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      const rem = await leggi(path);  // un altro dispositivo ha salvato: unisco
      S.dati = unisci(rem?.json, S.dati);
      S.sha[path] = await scrivi(path, S.dati, rem?.sha);
    }
    S.sporco = false; cacheSalva(); statoSync('ok', 'Salvato ✓');
  } catch (e) {
    console.error(e);
    statoSync(navigator.onLine ? 'errore' : 'attesa', navigator.onLine ? 'Errore salvataggio' : 'Offline: modifiche in attesa');
  }
  S.salvando = false;
  if (S.ancora) { S.ancora = false; salva(); }
}
function nuovaStagioneVuota(s) {
  const a = parseInt(s.slice(0, 4), 10) || new Date().getFullYear();
  return { stagione: s, squadra: 'AVB U19', categoria: 'Juniores U19', inizioRitorno: `${a + 1}-01-15`, giocatori: [], allenamenti: [], partite: [] };
}
async function salvaConfig() {
  S.sha['config.json'] = await scrivi('config.json', S.config, S.sha['config.json'], 'app: aggiorna impostazioni');
  cacheSalva();
}

// ------------------------------------------------------------------ nomi e comunicati LND
const token = s => String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
function stessoNome(a, b) {
  const x = new Set(token(a)), y = new Set(token(b));
  if (!x.size || !y.size) return false;
  const [p, g] = x.size <= y.size ? [x, y] : [y, x];
  let c = 0; p.forEach(t => g.has(t) && c++);
  return c === p.size && c >= 2;
}
const chiaveSquadra = () => S.config?.lnd?.squadra || 'A.V. BREMBANA';
const eNoi = nome => String(nome || '').includes(chiaveSquadra());
const giocatore = id => S.dati.giocatori.find(g => g.id === id);
function provvedimentiDi(g) {
  return (S.lnd.provvedimenti || []).filter(p => /calciatori/i.test(p.ruolo || '') && stessoNome(g.nomeLND || g.nome, p.nome));
}
function nostrePartiteCalendario() {
  const cal = (S.lnd.calendario || []).filter(c => eNoi(c.casa) || eNoi(c.ospite));
  if (cal.length) return cal;
  return (S.lnd.risultati || []).filter(c => eNoi(c.casa) || eNoi(c.ospite));
}
// stato disciplinare alla data indicata (squalifiche da scontare, diffida)
function disciplina(g, allaData = OGGI()) {
  const prov = provvedimentiDi(g).filter(p => (p.dataComunicato || '') < allaData || p.dataComunicato === allaData);
  const cal = nostrePartiteCalendario();
  const squalifiche = [];
  for (const p of prov.filter(p => p.tipo === 'squalifica')) {
    if (p.finoAl) { if (allaData <= p.finoAl) squalifiche.push({ p, comp: 'campionato', nota: `CU ${p.comunicato}`, testo: `fino al ${dataLunga(p.finoAl)}` }); continue; }
    if (!p.gare) continue;
    const scontate = cal.filter(c => c.data > p.dataComunicato && c.data < allaData).length;
    const rest = p.gare - scontate;
    if (rest > 0) squalifiche.push({ p, comp: 'campionato', nota: `CU ${p.comunicato}`, rimanenti: rest, testo: `${rest} ${rest === 1 ? 'giornata' : 'giornate'} di campionato da scontare` });
  }
  const diffide = prov.filter(p => p.tipo === 'diffida');
  const ultima = diffide[diffide.length - 1];
  const diffida = ultima && !prov.some(p => p.tipo === 'squalifica' && /AMMONIZIONE/.test(p.voce) && p.comunicato > ultima.comunicato) ? ultima : null;
  // coppa: regola interna (es. 2 ammonizioni = 1 giornata), calcolata dalle ammonizioni segnate nell'app
  const cp = disciplinaCoppa(g, allaData);
  if (cp.rimanenti > 0) squalifiche.push({ comp: 'coppa', nota: cp.motivo, rimanenti: cp.rimanenti, testo: `${cp.rimanenti} ${cp.rimanenti === 1 ? 'gara' : 'gare'} di coppa da scontare` });
  const diffidaCoppa = cp.ammonizioni > 0 && cp.ammonizioni === cp.soglia - 1 ? cp : null;
  return { squalifiche, diffida, diffidaCoppa, prov, coppa: cp };
}
function disciplinaCoppa(g, allaData = OGGI()) {
  const soglia = S.dati.regole?.coppa?.ammonizioniPerSqualifica || 2;
  const ps = S.dati.partite.filter(p => p.tipo === 'coppa' && p.data < allaData && p.data <= OGGI()).sort((a, b) => a.data.localeCompare(b.data));
  let amm = 0, debito = 0, motivo = '';
  for (const p of ps) {
    const x = p.giocatori?.[g.id];
    if (debito > 0) { debito--; if (!x) continue; }   // la partita sconta una giornata
    if (!x) continue;
    if (x.esp || (+x.amm || 0) >= 2) { debito++; motivo = `espulso in coppa il ${dataBreve(p.data)}`; continue; }
    amm += +x.amm || 0;
    while (amm >= soglia) { amm -= soglia; debito++; motivo = `${soglia}ª ammonizione in coppa il ${dataBreve(p.data)}`; }
  }
  return { rimanenti: debito, ammonizioni: amm, soglia, motivo };
}
function espulsoUfficiale(g, partita) {
  return provvedimentiDi(g).some(p => /espulsi/i.test(p.ruolo) && !/non/i.test(p.ruolo) && p.dataGara === partita.data);
}
function risultatoUfficiale(p) {
  if (p.tipo !== 'campionato' || !p.giornata) return null;
  const r = (S.lnd.risultati || []).find(r => r.giornata === p.giornata && r.fase === p.fase && (eNoi(r.casa) || eNoi(r.ospite)));
  if (!r) return null;
  const casa = eNoi(r.casa);
  return { gf: casa ? r.gc : r.go, gs: casa ? r.go : r.gc, comunicato: r.comunicato };
}
function risultato(p) {
  if (p.gf != null && p.gs != null && p.gf !== '' && p.gs !== '') return { gf: +p.gf, gs: +p.gs };
  return risultatoUfficiale(p);
}
const punteggio = (p, r) => !r ? '' : p.casa ? `${r.gf} - ${r.gs}` : `${r.gs} - ${r.gf}`;
const esito = r => !r ? '' : r.gf > r.gs ? 'V' : r.gf < r.gs ? 'P' : 'N';

// ------------------------------------------------------------------ periodi e statistiche
function periodi() {
  const d = S.dati, ir = d.inizioRitorno;
  const date = [...d.allenamenti.map(a => a.data), ...d.partite.map(p => p.data)].filter(Boolean).sort();
  const mesi = [...new Set(date.map(x => x.slice(0, 7)))];
  const prima = ir ? new Date(new Date(ir + 'T12:00').getTime() - 864e5).toISOString().slice(0, 10) : null;
  return [
    { id: 'stagione', nome: 'Tutta la stagione', breve: 'Stagione' },
    { id: 'andata', nome: 'Girone di andata', breve: 'Andata', al: prima },
    { id: 'ritorno', nome: 'Girone di ritorno', breve: 'Ritorno', dal: ir },
    ...mesi.map(m => ({ id: 'm' + m, nome: `${MESI[+m.slice(5) - 1]} ${m.slice(0, 4)}`, breve: MESI[+m.slice(5) - 1].slice(0, 3) + ' ' + m.slice(2, 4), dal: m + '-01', al: m + '-31', mese: true })),
    ...(S.ui.periodo === 'pers' ? [periodoPersonale()] : []),
  ];
}
function periodoPersonale() {
  const oggi = OGGI(), dal = S.ui.dal || oggi.slice(0, 8) + '01', al = S.ui.al || oggi;
  const fmt = d => new Date(d + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  return { id: 'pers', nome: `Dal ${fmt(dal)} al ${fmt(al)}`, breve: 'Personalizzato', dal, al, personale: true };
}
const inPeriodo = (data, per) => (!per.dal || data >= per.dal) && (!per.al || data <= per.al);
function filtroTipo(p, f) {
  if (f === 'campionato') return p.tipo === 'campionato';
  if (f === 'ufficiali') return p.tipo === 'campionato' || p.tipo === 'coppa';
  return true;
}
const NOMI_FILTRO = { tutte: 'tutte le partite', ufficiali: 'campionato + coppa', campionato: 'solo campionato' };
function partitePeriodo(per, f) {
  const oggi = OGGI();
  return S.dati.partite.filter(p => p.data <= oggi && inPeriodo(p.data, per) && filtroTipo(p, f)).sort((a, b) => a.data.localeCompare(b.data));
}
function statGiocatore(g, per, f, dati = S.dati) {
  const all = dati.allenamenti.filter(a => inPeriodo(a.data, per));
  const par = dati === S.dati ? partitePeriodo(per, f) : dati.partite.filter(p => inPeriodo(p.data, per) && filtroTipo(p, f) && p.data <= OGGI());
  const r = { g, P: 0, A: 0, I: 0, M: 0, sed: 0, par: 0, conv: 0, tit: 0, ris: 0, ent: 0, min: 0, gol: 0, amm: 0, esp: 0 };
  for (const a of all) { const v = a.presenze?.[g.id]; if (v) { r[v]++; r.sed++; } }
  for (const p of par) {
    const x = p.giocatori?.[g.id];
    r.par++;
    if (x && x.n > 0) {
      r.conv++; if (x.n <= 11) r.tit++; else { r.ris++; if (x.min > 0) r.ent++; }
      r.min += +x.min || 0; r.gol += +x.gol || 0; r.amm += +x.amm || 0;
    }
    if ((x && x.esp) || (dati === S.dati && espulsoUfficiale(g, p))) r.esp++;
  }
  r.pAll = r.sed ? r.P / r.sed : null;
  r.pConv = r.par ? r.conv / r.par : null;
  r.pTot = (r.sed + r.par) ? (r.P + r.conv) / (r.sed + r.par) : null;
  return r;
}
// come ha giocato un giocatore in una partita (scheda PDF e chat)
function ruoloInPartita(p, g) {
  const x = p.giocatori?.[g.id];
  if (!x || !(x.n > 0)) return { cls: 'nc', ruolo: 'Non convocato', x: null };
  if (x.n <= 11) return { cls: 'tit', ruolo: (+x.min || 0) < 90 ? 'Titolare (sostituito)' : 'Titolare', x };
  if (+x.min > 0) return { cls: 'sub', ruolo: 'Subentrato', x };
  return { cls: 'pan', ruolo: 'In panchina, non entrato', x };
}
// minuto di ingresso e di uscita: dai cambi letti dal referto (p.cambi = [{min, esce, entra}]);
// se mancano ma il referto è stato letto, si ricavano dai minuti con la regola del Mister (chi entra: 90 - ingresso + 5)
function minutiInCampo(p, g) {
  const x = p.giocatori?.[g.id]; if (!x || !(x.n > 0)) return {};
  if ((p.cambi || []).length) { const e = p.cambi.find(k => k.entra === g.id), u = p.cambi.find(k => k.esce === g.id); return { entra: e?.min, esce: u?.min ?? (x.esp && x.n <= 11 && +x.min < 90 ? +x.min : undefined) }; }
  if (!p.refertoLetto) return {};
  const min = +x.min || 0;
  if (x.n <= 11) return min > 0 && min < 90 ? { esce: min } : {};
  return min > 0 ? { entra: Math.max(1, 95 - min) } : {};
}
function testoInCampo(p, g) {
  const r = ruoloInPartita(p, g), m = minutiInCampo(p, g);
  const pos = typeof ruoloModulo === 'function' ? ruoloModulo(p, g).toLowerCase() : '';
  if (r.cls === 'tit' && pos) return `Titolare (${pos})${m.esce ? `, ${r.x.esp ? 'espulso' : 'esce'} al ${m.esce}'` : ''}`;
  if (r.cls === 'tit' && m.esce) return r.x.esp ? `Titolare, espulso al ${m.esce}'` : `Titolare, esce al ${m.esce}'`;
  if (r.cls === 'sub' && m.entra) return `Subentrato al ${m.entra}'${m.esce ? `, esce al ${m.esce}'` : ''}`;
  return r.ruolo;
}
function cardCambi(p) {
  const perMin = new Map();
  for (const [id, x] of Object.entries(p.giocatori || {})) {
    const g = giocatore(id); if (!g) continue; const m = minutiInCampo(p, g);
    const voce = min => { if (!perMin.has(min)) perMin.set(min, { esce: [], entra: [], esp: [] }); return perMin.get(min); };
    if (m.entra) voce(m.entra).entra.push(`${esc(g.nome)} (${x.n})`);
    if (m.esce) voce(m.esce)[x.esp ? 'esp' : 'esce'].push(`${esc(g.nome)} (${x.n})`);
  }
  if (!perMin.size) return '';
  const righe = [...perMin.entries()].sort((a, b) => a[0] - b[0]).map(([min, v]) => `<div class="cambio"><span class="badge">${min}'</span><span>
    ${v.esce.length ? `<span class="esce">⬇ ${v.esce.join(', ')}</span>` : ''}${v.entra.length ? `<span class="entra">⬆ ${v.entra.join(', ')}</span>` : ''}${v.esp.length ? `<span class="esce">🟥 ${v.esp.join(', ')}</span>` : ''}</span></div>`).join('');
  return `<div class="card"><h3>Cambi</h3>${righe}
    ${(p.cambi || []).length ? '' : '<p class="sotto">Minuti di ingresso e uscita ricavati dai minuti giocati (regola: chi entra = 90 - minuto di ingresso + 5).</p>'}</div>`;
}
function statRosa(per, f) {
  return S.dati.giocatori.map(g => statGiocatore(g, per, f)).filter(r => r.g.attivo !== false || r.sed + r.conv > 0);
}
function statSquadra(per, f) {
  const par = partitePeriodo(per, f);
  const s = { giocate: 0, V: 0, N: 0, P: 0, gf: 0, gs: 0, allenamenti: 0, presMedia: null };
  for (const p of par) { const r = risultato(p); if (!r) continue; s.giocate++; s[esito(r)]++; s.gf += r.gf; s.gs += r.gs; }
  const all = S.dati.allenamenti.filter(a => inPeriodo(a.data, per));
  s.allenamenti = all.length;
  let pres = 0, tot = 0;
  all.forEach(a => Object.values(a.presenze || {}).forEach(v => { tot++; if (v === 'P') pres++; }));
  s.presMedia = tot ? pres / tot : null;
  return s;
}
function ordinaRighe(righe, come) {
  const r = [...righe];
  if (come === 'presenza') r.sort((a, b) => (b.pTot ?? -1) - (a.pTot ?? -1));
  else if (come === 'minuti') r.sort((a, b) => b.min - a.min);
  else if (come === 'gol') r.sort((a, b) => b.gol - a.gol || b.min - a.min);
  else if (come === 'nome') r.sort((a, b) => a.g.nome.localeCompare(b.g.nome));
  return r;
}

// ------------------------------------------------------------------ viste
const VISTE = {};
function render() {
  const [v, id] = (location.hash.slice(1) || 'home').split('/');
  document.querySelectorAll('.menu a').forEach(a => a.classList.toggle('attivo', a.dataset.v === v || (v === 'giocatore' && a.dataset.v === 'rosa') || (v === 'partita' && a.dataset.v === 'partite') || (v === 'allenamento' && a.dataset.v === 'allenamenti')));
  $('#titolo-stagione').textContent = S.dati ? `${S.dati.squadra || 'Mister Pep'} · ${S.stagione}` : 'Mister Pep';
  const main = $('#vista');
  if (!S.imp.token && !LOCALE && v !== 'impostazioni') { main.innerHTML = VISTE.benvenuto(); return; }
  if (!S.dati && v !== 'impostazioni') { main.innerHTML = '<div class="vuoto">Carico i dati…</div>'; return; }
  main.innerHTML = (VISTE[v] || VISTE.home)(id);
  // in cima solo quando si cambia schermata: dopo un tocco nella stessa pagina si resta dove si era
  if (render.ultima !== location.hash) { render.ultima = location.hash; window.scrollTo(0, 0); }
}
window.addEventListener('hashchange', render);

VISTE.benvenuto = () => `
  <h1>Benvenuto, Mister</h1>
  <div class="card">
    <p>Per collegare questo dispositivo al tuo archivio serve la <b>chiave GitHub</b> (si crea una volta sola, vedi la guida).</p>
    <a class="btn" href="#impostazioni">Collega il dispositivo</a>
  </div>`;

VISTE.home = () => {
  const d = S.dati, oggi = OGGI();
  const cal = nostrePartiteCalendario().filter(c => c.data >= oggi).sort((a, b) => a.data.localeCompare(b.data));
  const app = d.partite.filter(p => p.data >= oggi).sort((a, b) => a.data.localeCompare(b.data));
  // prossime partite: quelle inserite nell'app + quelle del calendario ufficiale non ancora inserite
  const inApp = new Set(app.filter(p => p.giornata).map(p => p.giornata + p.fase));
  const tutteProssime = [
    ...app.map(p => ({ coppa: p.tipo === 'coppa', data: p.data, avv: p.avversario, testo: `${p.casa ? 'AVB – ' + esc(p.avversario || '?') : esc(p.avversario || '?') + ' – AVB'}`,
      sotto: [TIPI[p.tipo], p.tipo === 'coppa' ? p.turno : '', p.giornata ?`${p.giornata}ª ${p.fase === 'A' ? 'andata' : 'ritorno'}` : '', p.casa ? 'in casa' : 'in trasferta'].filter(Boolean).join(' · '), link: `#partita/${p.id}` })),
    ...cal.filter(c => !inApp.has(c.giornata + c.fase)).map(c => ({ data: c.data, avv: nomeBreve(eNoi(c.casa) ? c.ospite : c.casa),
      testo: `${esc(nomeBreve(c.casa))} – ${esc(nomeBreve(c.ospite))}`, sotto: `Campionato · ${c.giornata}ª ${c.fase === 'A' ? 'andata' : 'ritorno'} · ${eNoi(c.casa) ? 'in casa' : 'in trasferta'}`, fixture: c })),
  ].sort((x, y) => x.data.localeCompare(y.data));
  const prossime = tutteProssime.slice(0, 2);
  const coppa = tutteProssime.find(x => x.coppa);
  if (coppa && !prossime.includes(coppa)) prossime.push({ ...coppa, etichetta: 'Prossima di coppa' });
  const prossima = prossime[0];
  const ultime = d.partite.filter(p => p.data < oggi && risultato(p)).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 3);
  const cl = S.lnd.classifica?.righe || [];
  const pos = cl.findIndex(r => eNoi(r.squadra));
  const allarmi = [], diffCamp = [], diffCoppa = [];
  for (const g of d.giocatori.filter(g => g.attivo !== false)) {
    const ds = disciplina(g, prossima?.data || oggi);
    if (g.infDal) allarmi.push(`<div class="alert medio">🩹 <b>${esc(g.nome)}</b> indisponibile dal ${dataBreve(g.infDal)}${g.infNota ? ' (' + esc(g.infNota) + ')' : ''} · rientro ${g.infRientro ? 'previsto ' + dataBreve(g.infRientro) : 'da definire'}</div>`);
    ds.squalifiche.forEach(s => allarmi.push(`<div class="alert ko">🟥 <b>${esc(g.nome)}</b> squalificato: ${esc(s.testo)} <span class="sotto">(${esc(s.nota)})</span></div>`));
    if (ds.diffidaCoppa) diffCoppa.push(esc(g.nome));
    if (ds.diffida) diffCamp.push(esc(g.nome));
  }
  if (diffCamp.length) allarmi.push(`<div class="alert medio">⚠️ <b>Diffidati in campionato:</b> ${diffCamp.join(' - ')} <span class="sotto">(alla prossima ammonizione saltano una giornata)</span></div>`);
  if (diffCoppa.length) allarmi.push(`<div class="alert medio">⚠️ <b>Diffidati in coppa:</b> ${diffCoppa.join(' - ')} <span class="sotto">(alla prossima ammonizione saltano una gara di coppa)</span></div>`);
  const ultimoCU = (S.lnd.comunicati || []).slice(-1)[0];
  const sq = statSquadra(periodi()[0], 'tutte');
  return `
  <h1>Ciao Mister</h1>
  ${prossime.length ? `<h2 style="margin-top:4px">Prossime partite</h2><div class="griglia" style="grid-template-columns:repeat(auto-fit,minmax(250px,1fr));align-items:start;margin-bottom:12px">${prossime.map((x, i) => {
    const cl = posizioneAvv(x.avv);
    const giorni = x.data ? Math.round((new Date(x.data + 'T12:00') - new Date(oggi + 'T12:00')) / 864e5) : null;
    const quando = x.data ? `${dataLunga(x.data)} · ${giorni === 0 ? 'oggi' : giorni === 1 ? 'domani' : 'tra ' + giorni + ' giorni'}` : 'data da definire';
    const sotto = x.etichetta ? `${x.etichetta} · ${x.sotto.replace(/^Coppa · /, '')}` : `${i ? 'Poi' : 'Prossima'} · ${x.sotto}`;
    const k = x.link || `f${x.fixture.giornata}${x.fixture.fase}`, aperta = S.ui.prossimeAperte?.[k];
    return `<div class="card prossima${x.coppa ? ' coppa' : ''}${aperta ? ' aperta' : ''}">
      <div class="prossima-testa"><a ${x.link ? `href="${x.link}"` : `href="#" data-act="apri-fixture" data-g="${x.fixture.giornata}" data-f="${x.fixture.fase}"`}>
        <div class="sotto">${esc(sotto)}</div>
        <b style="font-size:17px">${x.testo}</b>
        <div class="sotto">${quando}${cl ? ` <span class="badge">${cl.pos}º${cl.nostro ? '' : ' gir. ' + cl.girone} · ${cl.pt} pt</span>` : ''}</div></a>
        ${x.avv ? `<button class="freccia" data-act="dettagli-prossima" data-k="${esc(k)}" aria-label="Dettagli">${aperta ? '▴' : '▾'}</button>` : ''}</div>
      ${x.avv ? `<div class="prossima-dettagli">${commentoAvversario(x.avv, x.data)}</div>` : ''}</div>`; }).join('')}</div>` : ''}
  ${allarmi.join('')}
  <div class="griglia">
    ${pos >= 0 ? `<a class="kpi" href="#classifica" style="text-decoration:none"><b>${pos + 1}º</b><span>in classifica · ${cl[pos].pt} punti</span></a>` : ''}
    <div class="kpi"><b>${pct(sq.presMedia)}</b><span>presenza media allenamenti</span></div>
  </div>
  ${tabellaRisultati()}
  <div class="riga" style="margin:14px 0">
    <button class="btn" data-act="nuovo-allenamento">+ Allenamento</button>
    <button class="btn sec" data-act="nuova-partita">+ Partita</button>
    <a class="btn sec" href="#statistiche">PDF presenze</a>
  </div>
  <h2>Ultimi risultati</h2>
  <div class="lista">${ultime.map(vocePartita).join('') || '<div class="vuoto">Nessuna partita</div>'}</div>
  <p class="sotto" style="margin-top:14px">${ultimoCU ? `Comunicati LND: ultimo letto n. ${ultimoCU.numero} del ${dataLunga(ultimoCU.data)}` : 'Comunicati LND non ancora letti'}${S.lnd.aggiornato ? ` · controllo del ${new Date(S.lnd.aggiornato).toLocaleString('it-IT')}` : ''}</p>`;
};
function tabellaRisultati() {
  const righe = [['Campionato', p => p.tipo === 'campionato'], ['Coppa', p => p.tipo === 'coppa'], ['Tornei', p => p.tipo === 'torneo'], ['Amichevoli', p => p.tipo === 'amichevole']]
    .map(([n, f]) => [n, bilancio(f)]).filter(([, b]) => b.g);
  const uff = bilancio(p => p.tipo === 'campionato' || p.tipo === 'coppa');
  const riga = (n, b, forte) => `<tr${forte ? ' style="font-weight:700;background:#f0f4f2"' : ''}><td class="sx">${n}</td><td>${b.g}</td><td style="color:var(--ok);font-weight:700">${b.V}</td><td>${b.N}</td><td style="color:var(--ko);font-weight:700">${b.P}</td><td>${b.gf}</td><td>${b.gs}</td></tr>`;
  return `<div class="scroll" style="margin-top:12px"><table class="tab"><tr><th class="sx"></th><th>Giocate</th><th>Vinte</th><th>Pareggiate</th><th>Perse</th><th>Gol fatti</th><th>Gol subiti</th></tr>
    ${righe.map(([n, b]) => riga(n, b)).join('')}${righe.filter(([n]) => n === 'Campionato' || n === 'Coppa').length > 1 ? riga('Totale ufficiali', uff, true) : ''}</table></div>`;
}
function nomeBreve(n) {
  if (eNoi(n)) return 'AVB';
  return String(n).replace(/\b(A\.?S\.?D\.?|SSDARL|S\.S\.D\.|U\.S\.D\.|POL\.|ASD)\b/g, '').replace(/\s+/g, ' ').trim()
    .toLowerCase().replace(/(^|\s|\.)\S/g, c => c.toUpperCase());
}
function vocePartita(p) {
  const r = risultato(p), e = esito(r);
  const titolo = p.casa ? `AVB – ${p.avversario || '?'}` : `${p.avversario || '?'} – AVB`;
  const sotto = [dataBreve(p.data), p.giornata ? `${p.giornata}ª ${p.fase === 'R' ? 'rit.' : 'and.'}` : ''].filter(Boolean).join(' · ');
  const tipo = TIPI[p.tipo] ? p.tipo : 'campionato';
  return `<a class="voce tipo-${tipo}" href="#partita/${p.id}"><div class="princ"><b>${tipo !== 'campionato' ? `<span class="badge tipo ${tipo}">${TIPI[tipo]}</span> ` : ''}${esc(titolo)}${(p.referti || []).length ? ` <span title="referto caricato${p.refertoLetto ? ' e letto' : ''}">${p.refertoLetto ? '📄✓' : p.letturaRichiesta ? '📄⏳' : '📄'}</span>` : ''}</b><span class="sotto">${esc(sotto)} · ${Object.keys(p.giocatori || {}).length} convocati</span></div>
    ${r ? `<span class="ris ${e}">${punteggio(p, r)}</span>` : '<span class="sotto">–</span>'}</a>`;
}

// ---- avversari: una scheda per squadra, valida per andata, ritorno e coppa
const GENERICI = new Set(['CALCIO', 'ACCADEMIA', 'ACC', 'ASD', 'AURORA', 'REAL', 'CITTA', 'DI', 'POL', 'US', 'USD', 'SSD', 'SSDARL', 'FC', 'DINAMO', 'SOPRA', 'SOTTO', 'ORATORIO', 'ASSOCIAZIONE', 'SPORTIVA', 'GS', 'AC', 'ACD', 'AS', 'POLISPORTIVA']);
const chiaviAvv = n => token(n).filter(t => t.length >= 4 && !GENERICI.has(t) && !/^\d+$/.test(t));
const stessoAvversario = (a, b) => { const x = chiaviAvv(a); return chiaviAvv(b).some(t => x.includes(t)); };
function avversario(nome, crea) {
  S.dati.avversari = S.dati.avversari || [];
  let a = S.dati.avversari.find(x => stessoAvversario(x.nome, nome));
  if (!a && crea) { a = { id: nuovoId('s'), nome, note: '' }; S.dati.avversari.push(a); }
  return a;
}
function posizioneAvv(nome) {
  if (!nome) return null;
  const gir = S.lnd.classificheGironi?.gironi || {};
  const tutte = Object.keys(gir).length ? gir : { [S.config?.lnd?.girone || '']: S.lnd.classifica?.righe || [] };
  for (const [g, righe] of Object.entries(tutte)) {
    const i = righe.findIndex(r => !eNoi(r.squadra) && stessoAvversario(r.squadra, nome));
    if (i >= 0) return { pos: i + 1, girone: g, nostro: g === (S.config?.lnd?.girone || ''), ...righe[i] };
  }
  return null;
}
function bilancio(filtro) {
  const b = { g: 0, V: 0, N: 0, P: 0, gf: 0, gs: 0 };
  S.dati.partite.filter(p => p.data <= OGGI() && filtro(p)).forEach(p => { const r = risultato(p); if (!r) return; b.g++; b[esito(r)]++; b.gf += r.gf; b.gs += r.gs; });
  return b;
}
function commentoAvversario(avv, data) {
  const prec = precedenti(avv).filter(x => x.data < data && risultato(x));
  const ult = prec[prec.length - 1];
  const sch = avversario(avv), cl = posizioneAvv(avv);
  const righe = [];
  if (ult) { const r = risultato(ult), e = esito(r);
    righe.push(`<b>Precedente:</b> ${dataBreve(ult.data)} (${TIPI[ult.tipo].toLowerCase()}) ${ult.casa ? 'AVB – ' + esc(avv) : esc(avv) + ' – AVB'} <b>${punteggio(ult, r)}</b>, ${e === 'V' ? 'vinta' : e === 'P' ? 'persa' : 'pareggiata'}`); }
  else righe.push('<b>Precedente:</b> mai affrontati in questa stagione');
  if (cl) righe.push(`<b>Il loro campionato:</b> ${cl.pos}º${cl.nostro ? '' : ' nel girone ' + cl.girone} · ${cl.pt} pt in ${cl.g} gare · ${cl.v}V ${cl.n}N ${cl.p}P · gol ${cl.gf}-${cl.gs}${cl.g ? ` (${(cl.gf / cl.g).toFixed(1)} fatti e ${(cl.gs / cl.g).toFixed(1)} subiti a partita)` : ''}`);
  const nota = (sch?.note || '').split('\n').map(x => x.replace(/^\d{2}\/\d{2} \([^)]*\):\s*/, '')).filter(Boolean).join(' · ');
  righe.push(`<b>Caratteristiche:</b> ${nota ? esc(nota.length > 160 ? nota.slice(0, 157) + '…' : nota) : '<span class="sotto">nessuna nota, aggiungile nella scheda avversario</span>'}`);
  righe.push(`<b>Capocannoniere:</b> ${sch?.capocannoniere ? esc(sch.capocannoniere) : '<span class="sotto">da inserire nella scheda avversario</span>'}`);
  const mc = marcatoriContro(avv); if (mc) righe.push(`<b>Ci hanno segnato:</b> ${mc}`);
  return `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--bordo);font-size:13px;line-height:1.55">${righe.join('<br>')}</div>`;
}
// ---- lettura dei documenti: la fa Claude su richiesta (gratis); il pulsante mette la partita in coda
function statoLettura(p) {
  const doc = (p.referti || []).length + (p.distinteAvv || []).length;
  if (!doc) return '';
  const nuovi = !p.refertoLetto || (p.docAgg || 0) > new Date(p.refertoLetto + 'T23:59').getTime();
  if (p.letturaRichiesta && nuovi) return `<div class="lettura attesa">⏳ <b>In coda per la lettura</b> dal ${dataBreve(p.letturaRichiesta)}: Claude aggiornerà gol, cartellini, sostituzioni e minuti, marcatori avversari.
    <button class="btn sec piccolo" data-act="annulla-lettura" data-id="${p.id}">Annulla</button></div>`;
  return `<div class="lettura">${p.refertoLetto && !nuovi ? `✓ Letto il ${dataLunga(p.refertoLetto)}. ` : ''}<button class="btn" data-act="chiedi-lettura" data-id="${p.id}">🔎 ${p.refertoLetto && !nuovi ? 'Rileggi' : 'Leggi'} referto e distinta</button>
    <span class="sotto">Gol, ammonizioni, espulsioni, sostituzioni e minuti, marcatori avversari.</span></div>`;
}

// ---- marcatori avversari: [{nome, gol}] per partita; i nomi dalla loro distinta (p.rosaAvv) se letta
function cardMarcatoriAvv(p) {
  const m = p.marcatoriAvv || [], r = risultato(p), tot = m.reduce((s, x) => s + (+x.gol || 0), 0);
  const lista = (p.rosaAvv || []).map(x => `<option value="${esc(x.nome)}">${x.n ? x.n + ' · ' : ''}${esc(x.nome)}</option>`).join('');
  return `<div class="card"><h3>Marcatori avversari${r ? ` <span class="badge ${r.gs && tot !== r.gs ? 'medio' : 'ok'}">${tot} su ${r.gs} gol subiti</span>` : ''}</h3>
    ${lista ? `<datalist id="rosa-${p.id}">${lista}</datalist>` : ''}
    ${m.map((x, i) => `<div class="riga marc"><input data-marc="${p.id}" data-i="${i}" data-mcampo="nome" value="${esc(x.nome || '')}" placeholder="Cognome (es. Rossi)" ${lista ? `list="rosa-${p.id}"` : ''}>
      <input type="number" inputmode="numeric" min="1" data-marc="${p.id}" data-i="${i}" data-mcampo="gol" value="${x.gol || 1}" title="gol">
      <button class="btn sec piccolo" data-act="marc-del" data-id="${p.id}" data-i="${i}">✕</button></div>`).join('')}
    <button class="btn sec piccolo" data-act="marc-add" data-id="${p.id}">+ Marcatore</button>
    ${m.length ? '' : '<p class="sotto">Chi ci ha segnato: lo ritrovi nella scheda avversario e nel commento alla prossima sfida contro di loro.</p>'}
  </div>`;
}
function marcatoriContro(avv) {
  const c = {};
  precedenti(avv).forEach(p => (p.marcatoriAvv || []).forEach(x => { const n = (x.nome || '').trim(); if (n) c[n] = (c[n] || 0) + (+x.gol || 1); }));
  return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([n, g]) => `${esc(n)} (${g})`).join(', ');
}
function precedenti(nome, escludi) {
  return S.dati.partite.filter(p => p.id !== escludi && p.avversario && stessoAvversario(p.avversario, nome)).sort((a, b) => a.data.localeCompare(b.data));
}
function schedaAvversario(p) {
  if (!p.avversario) return '';
  const a = avversario(p.avversario), prec = precedenti(p.avversario, p.id);
  const cl = (S.lnd.classifica?.righe || []).map((r, i) => ({ ...r, pos: i + 1 })).find(r => stessoAvversario(r.squadra, p.avversario));
  return `<div class="card"><h3>Avversario: ${esc(p.avversario)} ${cl ? `<span class="badge">${cl.pos}º · ${cl.pt} pt · ${cl.gf}-${cl.gs}</span>` : ''}</h3>
    <label class="campo">Caratteristiche della squadra (modulo, giocatori chiave, punti forti e deboli). Vale anche per le prossime sfide<textarea rows="4" data-avv="${esc(p.avversario)}">${esc(a?.note || '')}</textarea></label>
    <label class="campo">Capocannoniere (nome e gol)<input data-avv="${esc(p.avversario)}" data-avvcampo="capocannoniere" value="${esc(a?.capocannoniere || '')}" placeholder="es. Rossi, 14 gol"></label>
    ${marcatoriContro(p.avversario) ? `<p style="font-size:13px"><b>Ci hanno segnato in stagione:</b> ${marcatoriContro(p.avversario)}</p>` : ''}
    ${prec.length ? `<details ${prec.some(x => x.note || x.indicazioni) ? 'open' : ''}><summary>Precedenti contro di loro (${prec.length})</summary>${prec.map(x => { const r = risultato(x);
      return `<div style="margin:8px 0;padding-left:10px;border-left:3px solid var(--verde3)"><a href="#partita/${x.id}"><b>${dataBreve(x.data)} · ${TIPI[x.tipo]}</b></a> ${r ? `<span class="ris ${esito(r)}" style="font-size:12px">${punteggio(x, r)}</span>` : ''}
        ${x.indicazioni ? `<div class="sotto" style="white-space:pre-line"><b>Indicazioni:</b> ${esc(x.indicazioni)}</div>` : ''}${x.note ? `<div style="white-space:pre-line;font-size:13px">${esc(x.note)}</div>` : ''}</div>`; }).join('')}</details>` : ''}
  </div>`;
}
function vistaAvversari() {
  const squadre = (S.lnd.classifica?.righe || []).filter(r => !eNoi(r.squadra)).map(r => nomeBreve(r.squadra));
  (S.dati.avversari || []).forEach(a => { if (!squadre.some(n => stessoAvversario(n, a.nome))) squadre.push(a.nome); });
  S.dati.partite.forEach(p => { if (p.avversario && !squadre.some(n => stessoAvversario(n, p.avversario))) squadre.push(p.avversario); });
  return `<p class="sotto">Una scheda per ogni squadra incontrata o del girone: la ritrovi anche dentro ogni partita contro di loro.</p>
  ${squadre.map(n => { const a = avversario(n), prec = precedenti(n);
    return `<div class="card"><div class="riga"><b>${esc(n)}</b><span class="spazio"></span>${prec.map(x => { const r = risultato(x); return `<a href="#partita/${x.id}" class="ris ${esito(r)}" style="font-size:12px;text-decoration:none" title="${dataBreve(x.data)}">${r ? punteggio(x, r) : dataBreve(x.data)}</a>`; }).join(' ')}</div>
      <textarea rows="3" style="width:100%;margin-top:8px;padding:8px;border:1px solid var(--bordo);border-radius:9px" data-avv="${esc(n)}" placeholder="Modulo, giocatori chiave, come attaccarli…">${esc(a?.note || '')}</textarea>
      <input style="width:100%;margin-top:6px;padding:7px;border:1px solid var(--bordo);border-radius:9px" data-avv="${esc(n)}" data-avvcampo="capocannoniere" value="${esc(a?.capocannoniere || '')}" placeholder="Capocannoniere (es. Rossi, 14 gol)"></div>`; }).join('')}`;
}

// ---- rosa
VISTE.rosa = () => {
  const per = periodi()[0];
  const gs = [...S.dati.giocatori].sort((a, b) => (a.attivo === false) - (b.attivo === false) || (RUOLI.indexOf(a.ruolo) + 1 || 9) - (RUOLI.indexOf(b.ruolo) + 1 || 9) || a.nome.localeCompare(b.nome));
  return `<div class="riga"><h1>Rosa</h1><span class="spazio"></span><button class="btn" data-act="nuovo-giocatore">+ Giocatore</button></div>
  <div class="lista">${gs.map(g => {
    const s = statGiocatore(g, per, 'tutte'), ds = disciplina(g);
    return `<a class="voce" href="#giocatore/${g.id}"><div class="princ"><b>${esc(g.nome)} ${g.attivo === false ? '<span class="badge">non in rosa</span>' : ''}${g.infDal ? ' <span class="badge ko">🩹 indisponibile</span>' : ''}
      ${ds.squalifiche.map(q => `<span class="badge ko">squalificato ${q.comp}</span>`).join(' ')}${ds.diffida ? '<span class="badge medio">diffidato</span>' : ''}${ds.diffidaCoppa ? '<span class="badge medio">diffidato coppa</span>' : ''}</b>
      <span class="sotto riga-ruolo">${ultimiAll(g)}${g.anno || '—'} · ${esc(g.ruolo || 'ruolo?')}</span></div>
      <div class="dx stat-rosa">
        <div><span class="pc ${clsPct(s.pAll)}" title="Presenze agli allenamenti: ${s.P}/${s.sed}">${pct(s.pAll)}</span> all. · <b title="Convocato in ${s.conv} partite su ${s.par}">${s.conv}/${s.par}</b> conv.</div>
        <div><b class="tit" title="Titolare">${s.tit}</b> tit · ${s.ent}/${s.ris} entr. · <span title="Minuti giocati${s.par ? ': ' + pct(s.min / (s.par * 90)) + ' dei minuti disponibili' : ''}">${s.min}'</span></div>
        ${s.gol || s.amm || s.esp ? `<div>${s.gol ? `<b>${s.gol}</b> gol` : ''}${s.amm ? ` <i class="cart g" title="Ammonizioni"></i>${s.amm}` : ''}${s.esp ? ` <i class="cart r" title="Espulsioni"></i>${s.esp}` : ''}</div>` : ''}
      </div></a>`;
  }).join('') || '<div class="vuoto">Nessun giocatore</div>'}</div>
  <p class="sotto">all. = % presenze agli allenamenti · conv. = convocazioni / partite giocate · entr. = entrato dalla panchina / volte in panchina · pallini = ultimi 5 allenamenti (verde presente, rosso assente, giallo infortunato, grigio malato). Dati di tutta la stagione, partite già giocate.</p>`;
};
// ultimi 5 allenamenti segnati del giocatore, dal più vecchio al più recente
function ultimiAll(g) {
  const oggi = OGGI();
  const v = S.dati.allenamenti.filter(a => a.data <= oggi && a.presenze?.[g.id]).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 5).reverse();
  if (!v.length) return '';
  const nomi = { P: 'presente', A: 'assente', I: 'infortunato', M: 'malato' };
  return `<span class="pallini">${v.map(a => { const x = a.presenze[g.id]; return `<i class="pal ${x}" title="${dataBreve(a.data)}: ${nomi[x] || x}"></i>`; }).join('')}</span> `;
}

VISTE.giocatore = id => {
  const g = giocatore(id); if (!g) return '<div class="vuoto">Giocatore non trovato</div>';
  const pers = periodi(), f = S.ui.filtroTipi;
  const tot = statGiocatore(g, pers[0], f), ds = disciplina(g);
  const partite = S.dati.partite.filter(p => p.giocatori?.[g.id] && p.data <= OGGI()).sort((a, b) => b.data.localeCompare(a.data));
  const storico = Object.entries(S.altre).filter(([s]) => s !== S.stagione).map(([s, dati]) => {
    const gg = dati.giocatori.find(x => stessoNome(x.nome, g.nome)); if (!gg) return '';
    const r = statGiocatore(gg, { id: 'stagione' }, 'tutte', dati);
    return `<tr><td class="sx">${s}</td><td><span class="pc ${clsPct(r.pAll)}">${pct(r.pAll)}</span></td><td>${r.conv}</td><td>${r.tit}</td><td>${r.min}'</td><td>${r.gol}</td></tr>`;
  }).join('');
  return `<div class="riga"><a href="#rosa">← Rosa</a></div>
  <div class="riga"><h1>${esc(g.nome)}</h1><span class="spazio"></span>
    <button class="btn sec piccolo" data-act="pdf-giocatore" data-id="${g.id}">PDF scheda</button>
    ${navigator.canShare ? `<button class="btn sec piccolo" data-act="pdf-giocatore" data-id="${g.id}" data-condividi="1">Condividi</button>` : ''}</div>
  <p class="sotto">${g.anno || 'anno?'} · ${esc(g.ruolo || 'ruolo da indicare')}${g.piede ? ' · piede ' + esc(g.piede) : ''}</p>
  ${ds.squalifiche.map(s => `<div class="alert ko">🟥 Squalificato: ${esc(s.testo)} (${esc(s.nota)}${s.p ? `, gara del ${dataLunga(s.p.dataGara)}` : ''})</div>`).join('')}
  ${ds.diffidaCoppa ? '<div class="alert medio">⚠️ Diffidato in coppa: alla prossima ammonizione salta una gara di coppa</div>' : ''}
  ${ds.diffida ? `<div class="alert medio">⚠️ Diffidato dal CU ${ds.diffida.comunicato}: alla prossima ammonizione salta una giornata</div>` : ''}
  <details class="card" ${g.infDal ? 'open' : ''}><summary><b>🩹 Disponibilità</b> ${g.infDal ? `<span class="badge ko">indisponibile dal ${dataBreve(g.infDal)}</span>` : '<span class="badge ok">disponibile</span>'}</summary>
    <div class="due" style="margin-top:8px"><label class="campo">Indisponibile dal (vuoto = disponibile)<input type="date" data-g="${g.id}" data-campo="infDal" value="${g.infDal || ''}"></label>
    <label class="campo">Rientro previsto<input type="date" data-g="${g.id}" data-campo="infRientro" value="${g.infRientro || ''}"></label></div>
    <label class="campo">Motivo (breve)<input data-g="${g.id}" data-campo="infNota" value="${esc(g.infNota || '')}" placeholder="es. infortunio, malattia"></label>
    ${g.infDal ? `<button class="btn sec piccolo" data-act="rientrato" data-id="${g.id}">✓ Rientrato, di nuovo disponibile</button>` : ''}
  </details>
  ${filtroTipiHtml()}
  <div class="griglia">
    <div class="kpi"><b class="pc ${clsPct(tot.pAll)}">${pct(tot.pAll)}</b><span>allenamenti (${tot.P}/${tot.sed})</span><div class="barra-pct"><i style="width:${(tot.pAll || 0) * 100}%"></i></div></div>
    <div class="kpi"><b>${tot.conv}/${tot.par}</b><span>convocazioni · <b>${tot.tit}</b> da titolare · <b>${tot.ris}</b> dalla panchina (${tot.ent} entrato)</span></div>
    <div class="kpi"><b>${tot.min}'</b><span>minuti · media ${tot.conv ? Math.round(tot.min / tot.conv) : 0}' a partita</span></div>
    <div class="kpi"><b>${tot.gol}</b><span>gol</span></div>
    <div class="kpi"><b>${tot.amm} / ${tot.esp}</b><span>ammonizioni / espulsioni</span></div>
    <div class="kpi"><b class="pc ${clsPct(tot.pTot)}">${pct(tot.pTot)}</b><span>presenza totale (all. + partite)</span></div>
  </div>
  <h2>Per periodo</h2>
  <div class="scroll"><table class="tab"><tr><th class="sx">Periodo</th><th>Pres.</th><th>Ass.</th><th>Inf.</th><th>Mal.</th><th>% all.</th><th>Conv.</th><th>Tit.</th><th>Min</th><th>Gol</th><th>Amm.</th><th>Esp.</th><th>% tot.</th></tr>
  ${pers.filter(p => !p.personale).map(p => { const r = statGiocatore(g, p, f); if (!r.sed && !r.par) return '';
    return `<tr><td class="sx">${p.nome}</td><td>${r.P}</td><td>${r.A}</td><td>${r.I}</td><td>${r.M}</td><td><span class="pc ${clsPct(r.pAll)}">${pct(r.pAll)}</span></td><td>${r.conv}/${r.par}</td><td>${r.tit}</td><td>${r.min}'</td><td>${r.gol}</td><td>${r.amm}</td><td>${r.esp}</td><td><span class="pc ${clsPct(r.pTot)}">${pct(r.pTot)}</span></td></tr>`; }).join('')}
  </table></div>
  <h2>Partite</h2>
  <div class="scroll"><table class="tab"><tr><th class="sx">Data</th><th class="sx">Partita</th><th>Ris.</th><th>N.</th><th>Min</th><th>Gol</th><th>Cart.</th></tr>
  ${partite.map(p => { const x = p.giocatori[g.id], r = risultato(p); const esp = x.esp || espulsoUfficiale(g, p);
    return `<tr><td class="sx">${dataBreve(p.data)}</td><td class="sx"><a href="#partita/${p.id}">${esc(p.casa ? 'vs ' + p.avversario : '@ ' + p.avversario)}</a> <span class="sotto">${TIPI[p.tipo]}</span></td>
    <td>${r ? `<span class="ris ${esito(r)}" style="font-size:12px">${punteggio(p, r)}</span>` : '–'}</td><td>${x.n}${x.n <= 11 ? '' : ' <span class="sotto">(pan.)</span>'}</td><td>${x.min || 0}'</td><td>${x.gol || ''}</td><td>${'🟨'.repeat(+x.amm || 0)}${esp ? '🟥' : ''}</td></tr>`; }).join('') || '<tr><td colspan="7">Nessuna convocazione</td></tr>'}
  </table></div>
  ${ds.prov.length ? `<h2>Provvedimenti del Giudice Sportivo</h2><div class="lista">${ds.prov.map(p => `<div class="voce"><div class="princ"><b>${esc(p.voce)}</b><span class="sotto">CU n. ${p.comunicato} del ${dataLunga(p.dataComunicato)} · gara del ${dataLunga(p.dataGara)}</span></div></div>`).join('')}</div>` : ''}
  ${storico ? `<h2>Stagioni precedenti</h2><div class="scroll"><table class="tab"><tr><th class="sx">Stagione</th><th>% all.</th><th>Conv.</th><th>Tit.</th><th>Min</th><th>Gol</th></tr>${storico}</table></div>` : (S.config?.stagioni?.length > 1 ? `<p><button class="btn sec piccolo" data-act="carica-storico" data-id="${g.id}">Mostra le stagioni precedenti</button></p>` : '')}
  <h2>Dati</h2>
  <div class="card">
    <label class="campo">Nome e cognome<input data-g="${g.id}" data-campo="nome" value="${esc(g.nome)}"></label>
    <div class="due"><label class="campo">Anno di nascita<input type="number" inputmode="numeric" data-g="${g.id}" data-campo="anno" value="${esc(g.anno)}"></label>
    <label class="campo">Ruolo<select data-g="${g.id}" data-campo="ruolo"><option value=""></option>${RUOLI.map(r => `<option ${g.ruolo === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div>
    <div class="due"><label class="campo">Piede<select data-g="${g.id}" data-campo="piede"><option value=""></option>${['destro', 'sinistro', 'ambidestro'].map(r => `<option ${g.piede === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
    <label class="campo">Nome nei comunicati (se diverso)<input data-g="${g.id}" data-campo="nomeLND" value="${esc(g.nomeLND || '')}" placeholder="es. ROSSI MARIO"></label></div>
    <label class="campo"><input type="checkbox" style="display:inline;width:auto" data-g="${g.id}" data-campo="attivo" ${g.attivo !== false ? 'checked' : ''}> In rosa (togli la spunta se lascia la squadra: le statistiche restano)</label>
    <button class="btn ko piccolo" data-act="elimina-giocatore" data-id="${g.id}">Elimina giocatore</button>
  </div>`;
};

// ---- allenamenti
VISTE.allenamenti = () => {
  const al = [...S.dati.allenamenti].sort((a, b) => b.data.localeCompare(a.data));
  return `<div class="riga"><h1>Allenamenti</h1><span class="spazio"></span><button class="btn" data-act="nuovo-allenamento">+ Allenamento</button></div>
  <div class="lista">${al.map(a => {
    const v = Object.values(a.presenze || {}); const p = v.filter(x => x === 'P').length;
    return `<a class="voce" href="#allenamento/${a.id}"><div class="princ"><b>${dataLunga(a.data)}</b><span class="sotto">${esc(a.note || '')}</span></div>
      <div class="dx"><span class="pc ${clsPct(v.length ? p / v.length : null)}">${p}/${v.length}</span> presenti</div></a>`;
  }).join('') || '<div class="vuoto">Nessun allenamento</div>'}</div>`;
};
VISTE.allenamento = id => {
  const a = S.dati.allenamenti.find(x => x.id === id); if (!a) return '<div class="vuoto">Allenamento non trovato</div>';
  const conta = { P: 0, A: 0, I: 0, M: 0 }; Object.values(a.presenze).forEach(v => conta[v]++);
  const gs = S.dati.giocatori.filter(g => g.attivo !== false || a.presenze[g.id]);
  return `<div class="riga"><a href="#allenamenti">← Allenamenti</a></div>
  <h1>Allenamento</h1>
  <div class="due"><label class="campo">Data<input type="date" data-all="${a.id}" data-campo="data" value="${a.data}"></label>
  <label class="campo">Note (tema, durata…)<input data-all="${a.id}" data-campo="note" value="${esc(a.note || '')}"></label></div>
  <div class="riga"><b>${conta.P} presenti</b><span class="sotto">· ${conta.A} assenti · ${conta.I} infortunati · ${conta.M} malati</span><span class="spazio"></span>
    <button class="btn sec piccolo" data-act="tutti-presenti" data-id="${a.id}">Tutti presenti</button></div>
  <div class="legenda">Tocca un nome per cambiare: ${Object.entries(CODICI).map(([k, v]) => `<span><b>${k}</b> ${v}</span>`).join('')} · vuoto = non segnato</div>
  <div class="presenze">${gs.map(g => { const v = a.presenze[g.id] || '';
    return `<button class="pres ${v}" data-act="cambia-presenza" data-a="${a.id}" data-g="${g.id}"><span>${esc(g.nome)}</span><span class="cod">${v || '·'}</span></button>`; }).join('')}</div>
  <p style="margin-top:20px"><button class="btn ko piccolo" data-act="elimina-allenamento" data-id="${a.id}">Elimina allenamento</button></p>`;
};

// ---- partite
VISTE.partite = () => {
  const ps = [...S.dati.partite].sort((a, b) => b.data.localeCompare(a.data));
  const fut = ps.filter(p => p.data >= OGGI()).reverse(), pas = ps.filter(p => p.data < OGGI());
  return `<div class="riga"><h1>Partite</h1><span class="spazio"></span><button class="btn" data-act="nuova-partita">+ Partita</button></div>
  ${fut.length ? `<h2>In programma</h2><div class="lista">${fut.map(vocePartita).join('')}</div>` : ''}
  <h2>Giocate</h2><div class="lista">${pas.map(vocePartita).join('') || '<div class="vuoto">Nessuna partita</div>'}</div>`;
};
VISTE.partita = id => {
  const p = S.dati.partite.find(x => x.id === id); if (!p) return '<div class="vuoto">Partita non trovata</div>';
  const uff = risultatoUfficiale(p);
  const conv = Object.entries(p.giocatori || {}).map(([gid, x]) => ({ g: giocatore(gid), x })).filter(c => c.g).sort((a, b) => a.x.n - b.x.n);
  const non = S.dati.giocatori.filter(g => g.attivo !== false && !p.giocatori?.[g.id]);
  const fix = nostrePartiteCalendario().filter(c => c.data).sort((a, b) => a.data.localeCompare(b.data));
  const comp = p.tipo === 'coppa' ? 'coppa' : p.tipo === 'campionato' ? 'campionato' : null;
  const squal = S.dati.giocatori.map(g => { const d = disciplina(g, p.data); return { g, sq: d.squalifiche.filter(q => q.comp === comp), diff: comp === 'coppa' ? d.diffidaCoppa : comp === 'campionato' ? d.diffida : null }; }).filter(x => x.sq.length || x.diff);
  return `<div class="riga"><a href="#partite">← Partite</a></div>
  <h1 class="titolo-partita">${esc(p.casa ? 'AVB – ' + (p.avversario || '?') : (p.avversario || '?') + ' – AVB')}
    ${S.ui.modRis === p.id ? `<span class="ris-mod"><input type="number" inputmode="numeric" min="0" data-par="${p.id}" data-campo="${p.casa ? 'gf' : 'gs'}" value="${p[p.casa ? 'gf' : 'gs'] ?? ''}" placeholder="${uff ? uff[p.casa ? 'gf' : 'gs'] : ''}"> –
      <input type="number" inputmode="numeric" min="0" data-par="${p.id}" data-campo="${p.casa ? 'gs' : 'gf'}" value="${p[p.casa ? 'gs' : 'gf'] ?? ''}" placeholder="${uff ? uff[p.casa ? 'gs' : 'gf'] : ''}">
      <button class="btn piccolo" data-act="modifica-ris" data-id="">OK</button></span>`
    : `<button class="ris${risultato(p) ? ' ' + esito(risultato(p)) : ''}" data-act="modifica-ris" data-id="${p.id}" title="Tocca per correggere">${risultato(p) ? punteggio(p, risultato(p)).replace(/ /g, '') : '– : –'}</button>`}</h1>
  ${squal.map(x => x.sq.length ? `<div class="alert ko">🟥 ${esc(x.g.nome)}: squalificato per questa gara (${esc(x.sq[0].testo)} · ${esc(x.sq[0].nota)})</div>` : `<div class="alert medio">⚠️ ${esc(x.g.nome)} è diffidato${comp === 'coppa' ? ' in coppa' : ''}</div>`).join('')}
  <div class="card">
    <div class="due"><label class="campo">Data<input type="date" data-par="${p.id}" data-campo="data" value="${p.data}"></label>
    <label class="campo">Tipo<select data-par="${p.id}" data-campo="tipo">${Object.entries(TIPI).map(([k, v]) => `<option value="${k}" ${p.tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <div class="due"><label class="campo">Avversario<input data-par="${p.id}" data-campo="avversario" value="${esc(p.avversario || '')}"></label>
    <label class="campo">Campo<select data-par="${p.id}" data-campo="casa"><option value="1" ${p.casa ? 'selected' : ''}>In casa</option><option value="0" ${!p.casa ? 'selected' : ''}>In trasferta</option></select></label></div>
    ${p.tipo === 'campionato' ? `<label class="campo">Giornata del calendario ufficiale<select data-par="${p.id}" data-campo="giornataFase"><option value="">—</option>
      ${fix.map(c => `<option value="${c.giornata}${c.fase}" ${p.giornata === c.giornata && p.fase === c.fase ? 'selected' : ''}>${c.giornata}ª ${c.fase === 'A' ? 'andata' : 'ritorno'} · ${dataBreve(c.data)} · ${esc(nomeBreve(c.casa))} – ${esc(nomeBreve(c.ospite))}</option>`).join('')}</select></label>` : ''}
    ${p.tipo === 'coppa' ? `<label class="campo">Turno di coppa<select data-par="${p.id}" data-campo="turno"><option value="">—</option>
      ${TURNI_COPPA.map(t => `<option ${p.turno === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
  </div>
  ${schedaAvversario(p)}
  ${cardMarcatoriAvv(p)}
  <div class="card"><h3>Note della partita</h3>
    <div class="campo-voce"><span>Indicazioni pre-partita (cosa dire ai ragazzi, tattica, palle inattive)</span>${bottoneDetta(p, 'indicazioni')}</div>
    <label class="campo"><textarea rows="4" data-par="${p.id}" data-campo="indicazioni">${esc(p.indicazioni || '')}</textarea></label>
    <div class="campo-voce"><span>Com'è andata (gol, episodi, giudizi)</span>${bottoneDetta(p, 'note')}</div>
    <label class="campo"><textarea rows="6" data-par="${p.id}" data-campo="note">${esc(p.note || '')}</textarea></label>
    <p class="sotto">🎤 Detta: parla, poi premi ⏹ (o fermati). Ogni dettatura si aggiunge in fondo con l'ora, non cancella niente.</p>
  </div>
  ${typeof cardFormazione === 'function' ? cardFormazione(p) : ''}
  ${cardCambi(p)}
  <div class="riga"><h2>Convocati (${conv.length})</h2><span class="spazio"></span><button class="btn sec piccolo" data-act="minuti-titolari" data-id="${p.id}">90' ai titolari</button></div>
  <p class="sotto">Numero 1-11 = titolare, dal 12 = panchina. 🟨 tocca per aggiungere ammonizioni, 🟥 espulsione.</p>
  <div class="intest"><span>Giocatore</span><span>N.</span><span>Min</span><span>Gol</span><span>🟨</span><span>🟥</span><span></span></div>
  <div class="convocati">${conv.map(({ g, x }) => `<div class="conv ${x.n <= 11 ? 'tit' : ''}">
    <span class="n">${esc(g.nome)}</span>
    <input type="number" inputmode="numeric" min="1" data-par="${p.id}" data-pg="${g.id}" data-campo="n" value="${x.n}">
    <input type="number" inputmode="numeric" min="0" max="130" data-par="${p.id}" data-pg="${g.id}" data-campo="min" value="${x.min || 0}">
    <input type="number" inputmode="numeric" min="0" data-par="${p.id}" data-pg="${g.id}" data-campo="gol" value="${x.gol || 0}">
    <button class="cart g ${x.amm ? 'on' : ''}" data-act="ammonizione" data-par="${p.id}" data-pg="${g.id}">${x.amm || ''}</button>
    <button class="cart r ${x.esp || espulsoUfficiale(g, p) ? 'on' : ''}" data-act="espulsione" data-par="${p.id}" data-pg="${g.id}" title="${espulsoUfficiale(g, p) ? 'espulsione dal comunicato' : ''}">${x.esp || espulsoUfficiale(g, p) ? '✕' : ''}</button>
    <button class="x" data-act="sconvoca" data-par="${p.id}" data-pg="${g.id}" title="Togli">×</button></div>`).join('')}</div>
  <h3>Non convocati</h3>
  <div>${non.map(g => `<span class="chip" data-act="convoca" data-par="${p.id}" data-pg="${g.id}">+ ${esc(g.nome)}</span>`).join('') || '<span class="sotto">Tutta la rosa è convocata</span>'}</div>
  <h2 style="margin-top:20px">Documenti</h2>
  ${typeof cardDistinta === 'function' ? cardDistinta(p) : ''}
  <div class="card"><h3>Referto dell'arbitro ${(p.referti || []).length ? `<span class="badge ok">✓ ${p.referti.length} foto caricat${p.referti.length > 1 ? 'e' : 'a'}</span>` : '<span class="badge">non caricato</span>'}</h3>
    <p class="sotto">Fotografa il referto (anche più pagine): resta archiviato con la partita e serve per aggiornare ammonizioni ed espulsioni.</p>
    <div class="riga">${(p.referti || []).map((r, i) => `<button class="btn sec piccolo" data-act="apri-referto" data-path="${esc(r)}">📄 Foto ${i + 1}</button>`).join('')}
      <label class="btn piccolo" style="cursor:pointer">📷 Aggiungi foto<input type="file" accept="image/*" capture="environment" multiple hidden data-referto="${p.id}" data-doc="referti"></label></div>
    ${p.refertoLetto ? `<p class="sotto">✓ Cartellini aggiornati dal referto il ${dataLunga(p.refertoLetto)}</p>` : ''}
    <h3 style="margin-top:14px">Distinta degli avversari ${(p.distinteAvv || []).length ? `<span class="badge ok">✓ caricata</span>` : '<span class="badge">non caricata</span>'}</h3>
    <p class="sotto">Foto o PDF della loro distinta: serve per i nomi dei marcatori avversari.</p>
    <div class="riga">${(p.distinteAvv || []).map((r, i) => `<button class="btn sec piccolo" data-act="apri-referto" data-path="${esc(r)}">📄 Distinta ${i + 1}</button>`).join('')}
      <label class="btn piccolo" style="cursor:pointer">📎 Carica distinta<input type="file" accept="image/*,application/pdf" multiple hidden data-referto="${p.id}" data-doc="distinteAvv"></label></div>
    ${statoLettura(p)}
  </div>
  <p style="margin-top:20px"><button class="btn ko piccolo" data-act="elimina-partita" data-id="${p.id}">Elimina partita</button></p>`;
};

// ---- statistiche
function filtroTipiHtml() {
  return `<div class="tabs">${Object.entries(NOMI_FILTRO).map(([k, v]) => `<button class="${S.ui.filtroTipi === k ? 'on' : ''}" data-act="filtro-tipi" data-v="${k}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>`;
}
VISTE.statistiche = () => {
  const pers = periodi(); const per = pers.find(p => p.id === S.ui.periodo) || pers[0];
  const f = S.ui.filtroTipi;
  const righe = ordinaRighe(statRosa(per, f), S.ui.ordina);
  const sq = statSquadra(per, f);
  const top = (k, n = 3) => [...righe].filter(r => r[k] > 0).sort((a, b) => b[k] - a[k]).slice(0, n).map(r => `${esc(r.g.nome)} (${r[k]}${k === 'min' ? "'" : ''})`).join(', ') || '—';
  return `<h1>Statistiche</h1>
  <div class="card scelta-periodo"><div class="due">
    <label class="campo">Periodo<select data-act-change="periodo">
      ${pers.filter(p => !p.mese && !p.personale).map(p => `<option value="${p.id}" ${p.id === per.id ? 'selected' : ''}>${p.nome}</option>`).join('')}
      <optgroup label="Un mese">${pers.filter(p => p.mese).map(p => `<option value="${p.id}" ${p.id === per.id ? 'selected' : ''}>${p.nome}</option>`).join('')}</optgroup>
      <option value="pers" ${per.id === 'pers' ? 'selected' : ''}>Scegli le date…</option>
    </select></label>
    ${per.personale ? `<div class="due"><label class="campo">Dal<input type="date" data-act-change="dal" value="${per.dal}"></label><label class="campo">Al<input type="date" data-act-change="al" value="${per.al}"></label></div>` : ''}
  </div></div>
  ${filtroTipiHtml()}
  <div class="card">
    <div class="riga"><b>Scarica il PDF da mandare alla squadra</b></div>
    <div class="riga" style="margin-top:8px">
      <button class="btn" data-act="pdf-periodo">PDF ${esc(per.nome)}</button>
      <button class="btn sec" data-act="pdf-completo">PDF stagione + andata + ritorno</button>
      ${navigator.canShare ? '<button class="btn sec" data-act="pdf-periodo" data-condividi="1">Condividi su WhatsApp…</button>' : ''}
      <button class="btn sec" data-act="scarica-excel">Scarica Excel</button>
    </div>
  </div>
  <div class="griglia">
    <div class="kpi"><b>${sq.allenamenti}</b><span>allenamenti · presenza media ${pct(sq.presMedia)}</span></div>
    <div class="kpi"><b>${sq.V}-${sq.N}-${sq.P}</b><span>vinte-pari-perse (${sq.giocate} con risultato)</span></div>
    <div class="kpi"><b>${sq.gf}:${sq.gs}</b><span>gol fatti : subiti</span></div>
  </div>
  <p class="sotto" style="margin:10px 0">Marcatori: ${top('gol')} · Più minuti: ${top('min')}</p>
  <div class="riga" style="margin-bottom:8px"><span class="sotto">Ordina per</span>
    ${[['rosa', 'rosa'], ['nome', 'nome'], ['presenza', '% presenza'], ['minuti', 'minuti'], ['gol', 'gol']].map(([k, v]) => `<button class="btn piccolo ${S.ui.ordina === k ? '' : 'sec'}" data-act="ordina" data-v="${k}">${v}</button>`).join('')}</div>
  <div class="scroll"><table class="tab">
    <tr><th class="sx">Giocatore</th><th>Anno</th><th>Pres.</th><th>Ass.</th><th>Inf.</th><th>Mal.</th><th>% all.</th><th>Conv.</th><th>Tit.</th><th>Pan.</th><th>Min</th><th>Gol</th><th>🟨</th><th>🟥</th><th>% tot.</th></tr>
    ${righe.map(r => `<tr><td class="nome"><a href="#giocatore/${r.g.id}">${esc(r.g.nome)}</a></td><td>${r.g.anno || ''}</td><td>${r.P}</td><td>${r.A}</td><td>${r.I}</td><td>${r.M}</td>
      <td><span class="pc ${clsPct(r.pAll)}">${pct(r.pAll)}</span></td><td>${r.conv}/${r.par}</td><td>${r.tit}</td><td>${r.ris}</td><td>${r.min}'</td><td>${r.gol}</td><td>${r.amm}</td><td>${r.esp}</td>
      <td><span class="pc ${clsPct(r.pTot)}">${pct(r.pTot)}</span></td></tr>`).join('')}
  </table></div>
  <p class="sotto">% all. = presenze / allenamenti segnati · % tot. = (presenze + convocazioni) / (allenamenti + partite). Contano le partite già giocate (${NOMI_FILTRO[f]}).</p>`;
};

// ---- classifica e comunicati
VISTE.classifica = () => {
  const cl = S.lnd.classifica; const t = S.ui.tabClass;
  const ris = S.lnd.risultati || [];
  const giornate = [...new Set(ris.map(r => r.fase + String(r.giornata).padStart(2, '0')))].sort();
  const gSel = S.ui.giornata && giornate.includes(S.ui.giornata) ? S.ui.giornata : giornate[giornate.length - 1];
  const nostre = nostrePartiteCalendario().sort((a, b) => a.data.localeCompare(b.data));
  const nostriProv = (S.lnd.provvedimenti || []).slice().reverse();
  return `<h1>Classifica e comunicati</h1>
  <div class="tabs">${[['classifica', 'Classifica'], ['risultati', 'Risultati'], ['calendario', 'Il nostro calendario'], ['provvedimenti', 'Giudice sportivo'], ['avversari', 'Avversari']].map(([k, v]) => `<button class="${t === k ? 'on' : ''}" data-act="tab-class" data-v="${k}">${v}</button>`).join('')}</div>
  ${t === 'classifica' ? (cl ? `<p class="sotto">Dal comunicato n. ${cl.comunicato} del ${dataLunga(cl.data)}</p>
    <div class="scroll"><table class="tab"><tr><th>#</th><th class="sx">Squadra</th><th>Pt</th><th>G</th><th>V</th><th>N</th><th>P</th><th>GF</th><th>GS</th><th>DR</th></tr>
    ${cl.righe.map((r, i) => `<tr class="${eNoi(r.squadra) ? 'noi' : ''}"><td>${i + 1}</td><td class="sx">${esc(nomeBreve(r.squadra))}</td><td><b>${r.pt}</b></td><td>${r.g}</td><td>${r.v}</td><td>${r.n}</td><td>${r.p}</td><td>${r.gf}</td><td>${r.gs}</td><td>${r.dr}</td></tr>`).join('')}</table></div>`
    : '<div class="vuoto">Classifica non ancora disponibile</div>') : ''}
  ${t === 'risultati' ? `<div class="tabs">${giornate.map(k => `<button class="${k === gSel ? 'on' : ''}" data-act="giornata" data-v="${k}">${+k.slice(1)}ª ${k[0] === 'A' ? 'and.' : 'rit.'}</button>`).join('')}</div>
    <div class="lista">${ris.filter(r => r.fase + String(r.giornata).padStart(2, '0') === gSel).map(r => `<div class="voce" ${eNoi(r.casa) || eNoi(r.ospite) ? 'style="background:#fff7dc"' : ''}><div class="princ"><b>${esc(nomeBreve(r.casa))} – ${esc(nomeBreve(r.ospite))}</b><span class="sotto">${r.data ? dataBreve(r.data) : ''} · CU ${r.comunicato}</span></div><span class="ris N">${r.gc} - ${r.go}</span></div>`).join('') || '<div class="vuoto">Nessun risultato</div>'}</div>` : ''}
  ${t === 'calendario' ? `<div class="lista">${nostre.map(c => { const r = ris.find(x => x.giornata === c.giornata && x.fase === c.fase && (eNoi(x.casa) || eNoi(x.ospite)));
      const e = r ? esito({ gf: eNoi(r.casa) ? r.gc : r.go, gs: eNoi(r.casa) ? r.go : r.gc }) : '';
      return `<div class="voce"><div class="princ"><b>${esc(nomeBreve(c.casa))} – ${esc(nomeBreve(c.ospite))}</b><span class="sotto">${c.giornata}ª ${c.fase === 'A' ? 'andata' : 'ritorno'} · ${dataBreve(c.data)}</span></div>${r ? `<span class="ris ${e}">${r.gc} - ${r.go}</span>` : '<span class="sotto">da giocare</span>'}</div>`; }).join('') || '<div class="vuoto">Calendario non caricato (Impostazioni → Calendario)</div>'}</div>` : ''}
  ${t === 'avversari' ? vistaAvversari() : ''}
  ${t === 'provvedimenti' ? `<p class="sotto">Provvedimenti a carico della nostra squadra letti dai comunicati ufficiali.</p>
    <div class="lista">${nostriProv.map(p => `<div class="voce"><div class="princ"><b>${esc(p.nome)}</b><span class="sotto">${esc(p.ruolo)} · ${esc(p.voce)}${p.gare ? '' : ''}</span></div><div class="dx">CU ${p.comunicato}<br>${dataBreve(p.dataComunicato)}</div></div>`).join('') || '<div class="vuoto">Nessun provvedimento</div>'}</div>` : ''}
  <p class="sotto" style="margin-top:14px">L'aggiornamento automatico gira ogni giovedì sera e venerdì mattina. ${S.lnd.aggiornato ? 'Ultimo controllo: ' + new Date(S.lnd.aggiornato).toLocaleString('it-IT') : ''}
  <button class="btn sec piccolo" data-act="aggiorna-lnd">Controlla adesso</button></p>`;
};

// ---- impostazioni
VISTE.impostazioni = () => {
  const c = S.config || {}, l = c.lnd || {};
  return `<h1>Impostazioni</h1>
  <div class="card"><h3>Collegamento all'archivio (GitHub)</h3>
    <p class="sotto">La chiave resta solo su questo dispositivo. Serve una chiave "fine-grained" limitata al repository dei dati, con permesso <b>Contents: Read and write</b> (e <b>Actions: Read and write</b> per il pulsante "Controlla adesso").</p>
    <label class="campo">Chiave GitHub<input type="password" id="imp-token" value="${esc(S.imp.token || '')}" placeholder="github_pat_…" autocomplete="off"></label>
    <div class="due"><label class="campo">Utente<input id="imp-owner" value="${esc(S.imp.owner)}"></label><label class="campo">Repository dati<input id="imp-repo" value="${esc(S.imp.repo)}"></label></div>
    <div class="riga"><button class="btn" data-act="salva-collegamento">Salva e collega</button>${S.imp.token ? '<button class="btn ko piccolo" data-act="scollega">Scollega questo dispositivo</button>' : ''}</div>
  </div>
  ${S.dati ? `
  <div class="card"><h3>Stagione</h3>
    <label class="campo">Stagione da visualizzare<select data-act-change="stagione-vista">${(c.stagioni || []).map(s => `<option ${s === S.stagione ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <div class="due"><label class="campo">Nome squadra<input data-meta="squadra" value="${esc(S.dati.squadra || '')}"></label>
    <label class="campo">Inizio girone di ritorno<input type="date" data-meta="inizioRitorno" value="${esc(S.dati.inizioRitorno || '')}"></label></div>
    <p class="sotto">La data di inizio ritorno divide le statistiche "andata" e "ritorno".</p>
  </div>
  <div class="card"><h3>Comunicati LND (aggiornamento automatico)</h3>
    <div class="due"><label class="campo">Categoria (come nel comunicato)<input data-lnd="categoria" value="${esc(l.categoria || '')}"></label>
    <label class="campo">Girone<input data-lnd="girone" value="${esc(l.girone || '')}"></label></div>
    <div class="due"><label class="campo">Nome squadra nel comunicato (parte)<input data-lnd="squadra" value="${esc(l.squadra || '')}"></label>
    <label class="campo">Delegazione e stagione nel nome del file<input data-lnd="filtro" value="${esc((l.delegazione || '') + ' ' + (l.codiceStagione || ''))}" placeholder="BG 2627"></label></div>
    <button class="btn sec piccolo" data-act="salva-lnd">Salva impostazioni comunicati</button>
    <h3 style="margin-top:16px">Calendario del girone</h3>
    <p class="sotto">Carica il PDF del calendario pubblicato dalla Delegazione: viene letto in automatico (andata, ritorno, date).</p>
    <input type="file" id="file-calendario" accept="application/pdf"> <button class="btn sec piccolo" data-act="carica-calendario">Carica calendario</button>
  </div>
  <div class="card"><h3>Nuova stagione</h3>
    <p class="sotto">Crea la stagione successiva: porti con te i giocatori che restano (con anno e ruolo), allenamenti e partite ripartono da zero. Lo storico resta consultabile.</p>
    <label class="campo">Nome nuova stagione<input id="nuova-stagione" value="${esc(prossimaStagione(S.stagione))}"></label>
    <details><summary>Giocatori da portare (${S.dati.giocatori.filter(g => g.attivo !== false).length} in rosa)</summary>
      <div style="margin-top:8px">${S.dati.giocatori.map(g => `<label style="display:block"><input type="checkbox" class="porta" value="${g.id}" ${g.attivo !== false ? 'checked' : ''}> ${esc(g.nome)} (${g.anno || '?'})</label>`).join('')}</div></details>
    <p><button class="btn" data-act="crea-stagione">Crea stagione</button></p>
  </div>
  <div class="card"><h3>Backup</h3>
    <p class="sotto">Tutto è già salvato su GitHub con lo storico di ogni modifica. Se vuoi anche una copia sul dispositivo:</p>
    <button class="btn sec piccolo" data-act="scarica-excel">Scarica Excel della stagione</button>
    <button class="btn sec piccolo" data-act="backup">Scarica backup della stagione (JSON)</button>
    <p class="sotto">L'Excel si rigenera da solo su GitHub circa 2 minuti dopo ogni modifica.</p>
  </div>` : ''}
  <p class="sotto">Mister Pep v${VERSIONE}</p>`;
};
function prossimaStagione(s) { const a = parseInt(String(s).slice(0, 4), 10); return a ? `${a + 1}-${String(a + 2).slice(2)}` : ''; }

// ------------------------------------------------------------------ azioni
// ---- dettatura vocale (Web Speech API, Chrome): aggiunge sempre in fondo, con l'ora
let DETTATURA = null;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function bottoneDetta(p, campo) {
  const attivo = DETTATURA && DETTATURA.par === p.id && DETTATURA.campo === campo;
  return `<button class="btn piccolo mic ${attivo ? 'rec' : ''}" data-act="detta" data-par="${p.id}" data-campo="${campo}">${attivo ? '⏹ Stop' : '🎤 Detta'}</button>`;
}
function detta(b) {
  if (!SR) { avviso('Dettatura non disponibile qui: apri l\'app con Chrome (oppure usa il microfono della tastiera).', 4500); return; }
  const par = b.dataset.par, campo = b.dataset.campo;
  if (DETTATURA) { const stessa = DETTATURA.par === par && DETTATURA.campo === campo; DETTATURA.rec.stop(); if (stessa) return; }
  const p = S.dati.partite.find(x => x.id === par); if (!p) return;
  const area = () => document.querySelector(`textarea[data-par="${par}"][data-campo="${campo}"]`);
  const ta = area(); if (ta && ta.value !== (p[campo] || '')) { p[campo] = ta.value; modificato(p); }
  const base = (p[campo] || '').replace(/\s+$/, '');
  const testa = (base ? base + '\n' : '') + `[${new Date().toTimeString().slice(0, 5)}] `;
  let finale = '';
  const testo = (extra = '') => { let t = (finale + (extra ? ' ' + extra : '')).trim(); return t ? t[0].toUpperCase() + t.slice(1) : ''; };
  const rec = new SR(); rec.lang = 'it-IT'; rec.continuous = true; rec.interimResults = true;
  rec.onresult = e => {
    let prov = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript.trim();
      if (e.results[i].isFinal) finale = (finale ? finale + ' ' : '') + t; else prov += (prov ? ' ' : '') + t;
    }
    const a = area(); if (a) { a.value = testa + testo(prov); a.scrollTop = a.scrollHeight; }
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') avviso('Consenti l\'uso del microfono a Chrome per questa app.', 4500);
    else if (e.error === 'network') avviso('La dettatura richiede la connessione internet.', 4500);
    else if (e.error !== 'no-speech' && e.error !== 'aborted') avviso('Dettatura interrotta: ' + e.error);
  };
  rec.onend = () => {
    DETTATURA = null;
    const q = S.dati.partite.find(x => x.id === par) || p;
    if (finale.trim()) { q[campo] = testa + testo(); modificato(q); avviso('Appunti aggiunti ✓'); }
    const a = area(); if (a) a.value = q[campo] || '';
    document.querySelectorAll('[data-act="detta"]').forEach(x => { x.classList.remove('rec'); x.textContent = '🎤 Detta'; });
  };
  DETTATURA = { rec, par, campo };
  try { rec.start(); } catch (err) { DETTATURA = null; avviso('Impossibile avviare la dettatura'); return; }
  b.classList.add('rec'); b.textContent = '⏹ Stop';
}

const AZIONI = {
  detta: b => detta(b),
  rientrato: b => { const g = giocatore(b.dataset.id); delete g.infDal; delete g.infRientro; delete g.infNota; modificato(g); render(); },
  'chiedi-lettura': b => { const p = S.dati.partite.find(x => x.id === b.dataset.id); p.letturaRichiesta = OGGI(); modificato(p); render();
    avviso('In coda ✓ Scrivi a Claude "leggi i referti" e aggiorna tutte le partite in coda.', 5000); },
  'annulla-lettura': b => { const p = S.dati.partite.find(x => x.id === b.dataset.id); delete p.letturaRichiesta; modificato(p); render(); },
  'marc-add': b => { const p = S.dati.partite.find(x => x.id === b.dataset.id); (p.marcatoriAvv = p.marcatoriAvv || []).push({ nome: '', gol: 1 }); modificato(p); render(); setTimeout(() => { const i = document.querySelectorAll(`[data-marc="${p.id}"][data-mcampo="nome"]`); i[i.length - 1]?.focus(); }, 30); },
  'marc-del': b => { const p = S.dati.partite.find(x => x.id === b.dataset.id); p.marcatoriAvv.splice(+b.dataset.i, 1); if (!p.marcatoriAvv.length) delete p.marcatoriAvv; modificato(p); render(); },
  sincronizza: () => sincronizza(),
  'nuovo-allenamento': () => {
    const pres = {}; S.dati.giocatori.filter(g => g.attivo !== false).forEach(g => pres[g.id] = 'P');
    const a = { id: nuovoId('a'), data: OGGI(), presenze: pres };
    S.dati.allenamenti.push(a); modificato(a); location.hash = `allenamento/${a.id}`;
  },
  'cambia-presenza': b => {
    const a = S.dati.allenamenti.find(x => x.id === b.dataset.a); const ord = ['P', 'A', 'I', 'M', ''];
    const nuovo = ord[(ord.indexOf(a.presenze[b.dataset.g] || '') + 1) % ord.length];
    if (nuovo) a.presenze[b.dataset.g] = nuovo; else delete a.presenze[b.dataset.g];
    modificato(a);
    b.className = 'pres ' + nuovo; b.querySelector('.cod').textContent = nuovo || '·';
  },
  'tutti-presenti': b => {
    const a = S.dati.allenamenti.find(x => x.id === b.dataset.id);
    S.dati.giocatori.filter(g => g.attivo !== false).forEach(g => a.presenze[g.id] = 'P'); modificato(a); render();
  },
  'elimina-allenamento': b => elimina('allenamenti', b.dataset.id, 'allenamenti'),
  'nuova-partita': () => {
    const oggi = OGGI();
    const fatte = new Set(S.dati.partite.filter(p => p.giornata).map(p => p.giornata + p.fase));
    const c = nostrePartiteCalendario().filter(c => c.data >= oggi && !fatte.has(c.giornata + c.fase)).sort((a, b) => a.data.localeCompare(b.data))[0];
    const p = { id: nuovoId('p'), data: c?.data || oggi, tipo: 'campionato', avversario: '', casa: true, gf: null, gs: null, giocatori: {} };
    if (c) Object.assign(p, { giornata: c.giornata, fase: c.fase, casa: eNoi(c.casa), avversario: nomeBreve(eNoi(c.casa) ? c.ospite : c.casa) });
    S.dati.partite.push(p); modificato(p); location.hash = `partita/${p.id}`;
  },
  'apri-referto': async b => {
    try {
      const r = await fetch(`https://api.github.com${percorso(b.dataset.path)}?ref=${S.imp.branch}`, { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw', Authorization: `Bearer ${S.imp.token}` } });
      if (!r.ok) throw new Error('GitHub ' + r.status);
      const pdf = /\.pdf$/i.test(b.dataset.path);
      window.open(URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: pdf ? 'application/pdf' : 'image/jpeg' })), '_blank');
    } catch (e) { avviso('Non riesco ad aprire la foto: ' + e.message); }
  },
  'dettagli-prossima': b => {
    const k = b.dataset.k, m = S.ui.prossimeAperte = S.ui.prossimeAperte || {}; m[k] = !m[k];
    b.closest('.prossima').classList.toggle('aperta', m[k]); b.textContent = m[k] ? '▴' : '▾';
  },
  'modifica-ris': b => { S.ui.modRis = b.dataset.id || null; render(); if (S.ui.modRis) setTimeout(() => document.querySelector('.ris-mod input')?.focus(), 30); },
  'apri-fixture': b => {
    const c = nostrePartiteCalendario().find(f => f.giornata === +b.dataset.g && f.fase === b.dataset.f); if (!c) return;
    const p = { id: nuovoId('p'), data: c.data, tipo: 'campionato', giornata: c.giornata, fase: c.fase, casa: eNoi(c.casa),
      avversario: nomeBreve(eNoi(c.casa) ? c.ospite : c.casa), gf: null, gs: null, giocatori: {} };
    S.dati.partite.push(p); modificato(p); location.hash = `partita/${p.id}`;
  },
  convoca: b => {
    const p = S.dati.partite.find(x => x.id === b.dataset.par);
    const usati = new Set(Object.values(p.giocatori).map(x => x.n)); let n = 1; while (usati.has(n)) n++;
    p.giocatori[b.dataset.pg] = { n, min: 0, gol: 0 }; modificato(p); render();
  },
  sconvoca: b => { const p = S.dati.partite.find(x => x.id === b.dataset.par); delete p.giocatori[b.dataset.pg]; modificato(p); render(); },
  ammonizione: b => {
    const p = S.dati.partite.find(x => x.id === b.dataset.par), x = p.giocatori[b.dataset.pg];
    x.amm = ((+x.amm || 0) + 1) % 3; modificato(p); b.textContent = x.amm || ''; b.classList.toggle('on', !!x.amm);
  },
  espulsione: b => {
    const p = S.dati.partite.find(x => x.id === b.dataset.par), x = p.giocatori[b.dataset.pg];
    x.esp = !x.esp; modificato(p); render();
  },
  'minuti-titolari': b => {
    const p = S.dati.partite.find(x => x.id === b.dataset.id);
    Object.values(p.giocatori).forEach(x => { if (x.n <= 11 && !x.min) x.min = 90; }); modificato(p); render();
  },
  'elimina-partita': b => elimina('partite', b.dataset.id, 'partite'),
  'nuovo-giocatore': () => {
    const nome = prompt('Nome e cognome del giocatore'); if (!nome) return;
    const anno = parseInt(prompt('Anno di nascita (es. 2008)') || '', 10) || null;
    const g = { id: nuovoId('g'), nome: nome.trim(), anno, ruolo: '', attivo: true };
    S.dati.giocatori.push(g); modificato(g); location.hash = `giocatore/${g.id}`;
  },
  'elimina-giocatore': b => {
    const n = [...S.dati.allenamenti, ...S.dati.partite].filter(x => x.presenze?.[b.dataset.id] || x.giocatori?.[b.dataset.id]).length;
    if (n && !confirm(`Ha ${n} tra allenamenti e partite. Meglio togliere la spunta "In rosa" per tenerne lo storico. Eliminare comunque?`)) return;
    elimina('giocatori', b.dataset.id, 'rosa');
  },
  'carica-storico': async () => {
    avviso('Carico le stagioni precedenti…');
    for (const s of S.config.stagioni.filter(s => s !== S.stagione)) {
      try { const r = await leggi(pathStagione(s)); if (r) S.altre[s] = r.json; } catch (e) { console.error(e); }
    }
    render();
  },
  periodo: b => { S.ui.periodo = b.dataset.v; render(); },
  'filtro-tipi': b => { S.ui.filtroTipi = b.dataset.v; render(); },
  ordina: b => { S.ui.ordina = b.dataset.v; render(); },
  'tab-class': b => { S.ui.tabClass = b.dataset.v; render(); },
  giornata: b => { S.ui.giornata = b.dataset.v; render(); },
  'pdf-periodo': b => { const per = periodi().find(p => p.id === S.ui.periodo) || periodi()[0]; consegna(pdfRiepilogo([per]), `Presenze ${S.dati.squadra} ${per.nome}.pdf`, b.dataset.condividi); },
  'pdf-completo': () => consegna(pdfRiepilogo(periodi().filter(p => !p.mese && !p.personale)), `Presenze ${S.dati.squadra} ${S.stagione} stagione andata ritorno.pdf`),
  'pdf-giocatore': b => { const g = giocatore(b.dataset.id); consegna(pdfGiocatore(g), `${g.nome} - scheda ${S.stagione}.pdf`, b.dataset.condividi); },
  'salva-collegamento': async () => {
    S.imp.token = $('#imp-token').value.trim(); S.imp.owner = $('#imp-owner').value.trim(); S.imp.repo = $('#imp-repo').value.trim();
    salvaImp(); localStorage.removeItem('mp_cache'); Object.assign(S, { dati: null, stagione: null, sporco: false });
    await sincronizza(true);
    if (S.dati) { avviso('Collegato ✓'); location.hash = 'home'; render(); } else avviso('Non riesco a collegarmi: controlla chiave e nome del repository', 5000);
  },
  scollega: () => {
    if (S.sporco && !confirm('Ci sono modifiche non ancora salvate su GitHub. Scollegare comunque?')) return;
    localStorage.removeItem('mp_cache'); delete S.imp.token; salvaImp(); location.reload();
  },
  'salva-lnd': async () => {
    const l = S.config.lnd;
    document.querySelectorAll('[data-lnd]').forEach(i => {
      if (i.dataset.lnd === 'filtro') { const [d, c] = i.value.trim().split(/\s+/); l.delegazione = d; l.codiceStagione = c; }
      else l[i.dataset.lnd] = i.value.trim();
    });
    try { await salvaConfig(); avviso('Salvato ✓'); } catch (e) { avviso('Errore nel salvataggio: ' + e.message); }
  },
  'carica-calendario': async () => {
    const f = $('#file-calendario').files[0]; if (!f) return avviso('Scegli prima il PDF del calendario');
    const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(f); });
    try { await scriviBinario(`stagioni/${S.stagione}/calendario.pdf`, b64, 'app: calendario del girone'); avviso('Calendario caricato: sarà letto in un paio di minuti', 4000); }
    catch (e) { avviso('Errore: ' + e.message); }
  },
  'aggiorna-lnd': async () => {
    try {
      await api(`/repos/${S.imp.owner}/${S.imp.repo}/actions/workflows/lnd.yml/dispatches`, { method: 'POST', body: JSON.stringify({ ref: S.imp.branch }) });
      avviso('Controllo avviato: tra 2-3 minuti tocca "Aggiornato" in alto per ricaricare', 5000);
    } catch (e) { avviso(e.status === 403 ? 'La chiave non ha il permesso "Actions"' : 'Errore: ' + e.message, 5000); }
  },
  'crea-stagione': async () => {
    const nome = $('#nuova-stagione').value.trim();
    if (!/^\d{4}-\d{2}$/.test(nome)) return avviso('Usa il formato 2027-28');
    if (S.config.stagioni.includes(nome)) return avviso('Questa stagione esiste già');
    const porta = new Set([...document.querySelectorAll('.porta:checked')].map(i => i.value));
    if (!confirm(`Creo la stagione ${nome} con ${porta.size} giocatori e la imposto come corrente?`)) return;
    const nuova = nuovaStagioneVuota(nome);
    nuova.squadra = S.dati.squadra; nuova.categoria = S.dati.categoria;
    nuova.giocatori = S.dati.giocatori.filter(g => porta.has(g.id)).map(g => ({ id: g.id, nome: g.nome, anno: g.anno, ruolo: g.ruolo, piede: g.piede, nomeLND: g.nomeLND, attivo: true }));
    try {
      await scrivi(pathStagione(nome), nuova, null, `app: nuova stagione ${nome}`);
      const a = parseInt(nome.slice(0, 4), 10);
      S.config.stagioni.push(nome); S.config.stagioneCorrente = nome;
      S.config.lnd.codiceStagione = `${String(a).slice(2)}${String(a + 1).slice(2)}`;
      S.config.lnd.idPartenza = S.lnd?.stato?.ultimoId || S.config.lnd.idPartenza;
      await salvaConfig();
      delete S.imp.stagioneVista; salvaImp();
      avviso(`Stagione ${nome} creata ✓ Ricordati di caricare il calendario e controllare girone e categoria`, 6000);
      await sincronizza(true); location.hash = 'impostazioni'; render();
    } catch (e) { avviso('Errore: ' + e.message, 5000); }
  },
  'scarica-excel': async () => {
    const nome = `Presenze ${S.dati.squadra} ${S.stagione}.xlsx`;
    avviso('Scarico l\'Excel…');
    try {
      const r = await fetch(`https://api.github.com${percorso('excel/' + nome)}?ref=${S.imp.branch}`, {
        cache: 'no-store', headers: { Accept: 'application/vnd.github.raw', Authorization: `Bearer ${S.imp.token}` } });
      if (!r.ok) throw new Error(r.status === 404 ? 'non ancora generato, riprova tra un paio di minuti' : 'GitHub ' + r.status);
      const blob = await r.blob();
      const file = new File([blob], nome, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = nome; a.click();
      if (S.sporco) avviso('Attenzione: le ultime modifiche non sono ancora nell\'Excel (si aggiorna tra 2 minuti)', 5000);
    } catch (e) { avviso('Excel ' + e.message, 5000); }
  },
  backup: () => {
    const blob = new Blob([JSON.stringify({ stagione: S.dati, lnd: S.lnd }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `backup ${S.stagione} ${OGGI()}.json`; a.click();
  },
};
function elimina(coll, id, ritorno) {
  if (!confirm('Eliminare definitivamente?')) return;
  S.dati[coll] = S.dati[coll].filter(x => x.id !== id);
  (S.dati._cancellati = S.dati._cancellati || []).push({ id, quando: Date.now() });
  if (coll === 'giocatori') {
    S.dati.allenamenti.forEach(a => { if (a.presenze?.[id]) { delete a.presenze[id]; a.agg = Date.now(); } });
    S.dati.partite.forEach(p => { if (p.giocatori?.[id]) { delete p.giocatori[id]; p.agg = Date.now(); } });
  }
  modificato(); location.hash = ritorno;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT') return;
  const f = AZIONI[b.dataset.act]; if (f) { e.preventDefault(); f(b, e); }
});
async function caricaReferti(input) {
  const pid = input.dataset.referto, trova = () => S.dati.partite.find(x => x.id === pid);
  let p = trova(); if (!p || !input.files.length) return;
  const tipo = input.dataset.doc === 'distinteAvv' ? 'distinteAvv' : 'referti';
  const cartella = tipo === 'referti' ? 'referti' : 'distinte-avversari', etichetta = tipo === 'referti' ? 'referto' : 'distinta';
  p[tipo] = p[tipo] || [];
  for (const f of input.files) {
    avviso(`Carico ${etichetta} ${p[tipo].length + 1}…`, 8000);
    let b64, ext = 'jpg';
    if (f.type === 'application/pdf') {
      const u8 = new Uint8Array(await f.arrayBuffer()); let bin = '';
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      b64 = btoa(bin); ext = 'pdf';
    } else {
      const img = await createImageBitmap(f);
      const k = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      b64 = c.toDataURL('image/jpeg', 0.82).split(',')[1];
    }
    const nome = `${cartella}/${S.stagione}/${p.data} ${(p.avversario || 'partita').replace(/[^\w\- ]/g, '')} ${p[tipo].length + 1}.${ext}`;
    try {
      await scriviBinario(nome, b64, `app: ${etichetta} ${p.data}`);
      p = trova() || p; // durante il caricamento la sincronizzazione può aver sostituito l'oggetto
      p[tipo] = [...new Set([...(p[tipo] || []), nome])]; p.docAgg = Date.now(); modificato(p);
    }
    catch (e) { avviso('Errore nel caricamento: ' + e.message, 5000); return; }
  }
  avviso(tipo === 'referti' ? 'Referto salvato ✓' : 'Distinta salvata ✓'); render();
}
document.addEventListener('change', e => {
  const i = e.target;
  if (i.dataset.referto) { caricaReferti(i); return; }
  if (i.dataset.marc) {
    const p = S.dati.partite.find(x => x.id === i.dataset.marc), x = p.marcatoriAvv?.[+i.dataset.i]; if (!x) return;
    if (i.dataset.mcampo === 'gol') x.gol = Math.max(1, parseInt(i.value, 10) || 1); else x.nome = i.value.trim();
    modificato(p); render(); return;
  }
  if (i.dataset.actChange === 'periodo') { S.ui.periodo = i.value; render(); return; }
  if (i.dataset.actChange === 'dal' || i.dataset.actChange === 'al') { if (i.value) S.ui[i.dataset.actChange] = i.value; if (S.ui.dal && S.ui.al && S.ui.dal > S.ui.al) [S.ui.dal, S.ui.al] = [S.ui.al, S.ui.dal]; render(); return; }
  if (i.dataset.actChange === 'stagione-vista') { S.imp.stagioneVista = i.value; salvaImp(); S.altre = {}; sincronizza(); return; }
  const val = i.type === 'checkbox' ? i.checked : i.value;
  if (i.dataset.g) {
    const g = giocatore(i.dataset.g); let v = val;
    if (i.dataset.campo === 'anno') v = parseInt(val, 10) || null;
    if (i.dataset.campo === 'nomeLND' && !val) { delete g.nomeLND; modificato(g); return; }
    g[i.dataset.campo] = typeof v === 'string' ? v.trim() : v; modificato(g);
    if (i.dataset.campo === 'nome') $('h1').textContent = g.nome;
  } else if (i.dataset.all) {
    const a = S.dati.allenamenti.find(x => x.id === i.dataset.all); a[i.dataset.campo] = val; modificato(a);
  } else if (i.dataset.par && i.dataset.pg) {
    const p = S.dati.partite.find(x => x.id === i.dataset.par), x = p.giocatori[i.dataset.pg];
    x[i.dataset.campo] = Math.max(0, parseInt(val, 10) || 0); modificato(p);
    if (i.dataset.campo === 'n') render();
  } else if (i.dataset.par) {
    const p = S.dati.partite.find(x => x.id === i.dataset.par), c = i.dataset.campo;
    if (c === 'casa') p.casa = val === '1';
    else if (c === 'gf' || c === 'gs') p[c] = val === '' ? null : Math.max(0, parseInt(val, 10) || 0);
    else if (c === 'giornataFase') {
      if (!val) { delete p.giornata; delete p.fase; }
      else {
        p.giornata = parseInt(val, 10); p.fase = val.slice(-1);
        const fx = nostrePartiteCalendario().find(f => f.giornata === p.giornata && f.fase === p.fase);
        if (fx) { p.data = fx.data; p.casa = eNoi(fx.casa); p.avversario = nomeBreve(p.casa ? fx.ospite : fx.casa); }
      }
    } else p[c] = val;
    modificato(p);
    if (['tipo', 'giornataFase', 'casa', 'data'].includes(c)) render();
  } else if (i.dataset.avv) {
    const a = avversario(i.dataset.avv, true); a[i.dataset.avvcampo || 'note'] = val; modificato(a);
  } else if (i.dataset.meta) {
    S.dati[i.dataset.meta] = val; modificatoMeta();
    $('#titolo-stagione').textContent = `${S.dati.squadra} · ${S.stagione}`;
  }
});

// ------------------------------------------------------------------ PDF
const VERDE = [15, 61, 46];
let LOGO_PDF = null;   // logo Mister Pep (dataURL), caricato all'avvio
fetch('icone/logo-pdf.png').then(r => r.blob()).then(b => new Promise(ok => {
  const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(b);
})).then(d => { LOGO_PDF = d; }).catch(() => {});
function nuovoPdf(orient = 'landscape') {
  const { jsPDF } = window.jspdf; return new jsPDF({ orientation: orient, unit: 'mm', format: 'a4' });
}
function intestazionePdf(doc, titolo, sotto) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...VERDE); doc.rect(0, 0, w, 20, 'F');
  doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(titolo, 12, 10);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.text(sotto, 12, 16);
  const dx = LOGO_PDF ? 32 : 12;
  if (LOGO_PDF) {
    doc.setFillColor(255); doc.circle(w - 21, 10, 8.6, 'F');
    doc.addImage(LOGO_PDF, 'PNG', w - 29.5, 1.5, 17, 17);
  }
  doc.setFontSize(8); doc.text(`Aggiornato al ${dataLunga(OGGI())}`, w - dx, 16, { align: 'right' });
  doc.setTextColor(30);
}
function coloraPct(data) {
  if (data.section !== 'body' || !data.cell.raw || !String(data.cell.raw).endsWith('%')) return;
  const v = parseInt(data.cell.raw, 10) / 100;
  data.cell.styles.textColor = v >= 0.8 ? [31, 138, 76] : v >= 0.6 ? [170, 110, 0] : [192, 57, 43];
  data.cell.styles.fontStyle = 'bold';
}
function piePdf(doc) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(120);
    const w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight();
    doc.text(`${S.dati.squadra} · stagione ${S.stagione}`, 12, h - 6);
    doc.text(`pag. ${i}/${n}`, w - 12, h - 6, { align: 'right' });
  }
}
function pdfRiepilogo(pers) {
  const doc = nuovoPdf('landscape'); const f = S.ui.filtroTipi;
  const pieni = pers.filter(per => S.dati.allenamenti.some(a => inPeriodo(a.data, per)) || partitePeriodo(per, f).length);
  (pieni.length ? pieni : pers.slice(0, 1)).forEach((per, k) => {
    if (k) doc.addPage();
    const righe = ordinaRighe(statRosa(per, f), S.ui.ordina === 'rosa' ? 'rosa' : S.ui.ordina);
    const sq = statSquadra(per, f);
    intestazionePdf(doc, `${S.dati.squadra} · Riepilogo presenze`, `${per.nome} · allenamenti e partite (${NOMI_FILTRO[f]})`);
    doc.setFontSize(10);
    doc.text(`Allenamenti: ${sq.allenamenti}  ·  presenza media ${pct(sq.presMedia)}     Partite: ${sq.giocate}  (V ${sq.V} · N ${sq.N} · P ${sq.P})     Gol fatti ${sq.gf} · subiti ${sq.gs}`, 12, 27);
    doc.autoTable({
      startY: 31, margin: { left: 10, right: 10 }, theme: 'grid',
      styles: { fontSize: 8.2, cellPadding: { top: 1.05, bottom: 1.05, left: 1.4, right: 1.4 }, halign: 'center', lineColor: [215, 222, 218] },
      headStyles: { fillColor: [227, 239, 233], textColor: [15, 61, 46], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [235, 242, 238] },
      columnStyles: { 1: { halign: 'left', fontStyle: 'bold' } },
      head: [
        [{ content: '', colSpan: 3 }, { content: 'ALLENAMENTI', colSpan: 5 }, { content: 'PARTITE', colSpan: 7 }, { content: 'TOTALE', colSpan: 1 }],
        ['#', 'Giocatore', 'Anno', 'Pres.', 'Ass.', 'Inf.', 'Mal.', '% pres.', 'Conv.', 'Tit.', 'Pan.', 'Minuti', 'Gol', 'Amm.', 'Esp.', '% pres.'],
      ],
      body: righe.map((r, i) => [i + 1, r.g.nome, r.g.anno || '', r.P, r.A, r.I, r.M, pct(r.pAll), `${r.conv}/${r.par}`, r.tit, r.ris, r.min, r.gol, r.amm, r.esp, pct(r.pTot)]),
      didParseCell: coloraPct,
    });
    const y = doc.lastAutoTable.finalY + 5;
    doc.setFontSize(7.5); doc.setTextColor(110);
    doc.text('% pres. allenamenti = presenze / allenamenti segnati · % pres. totale = (presenze + convocazioni) / (allenamenti + partite) · Pan. = in panchina (numero dal 12)', 12, Math.min(y, doc.internal.pageSize.getHeight() - 10));
    doc.setTextColor(30);
  });
  piePdf(doc); return doc;
}
function pdfGiocatore(g) {
  const doc = nuovoPdf('portrait'); const f = S.ui.filtroTipi; const pers = periodi();
  const tot = statGiocatore(g, pers[0], f); const ds = disciplina(g);
  intestazionePdf(doc, g.nome, `${g.anno || ''} · ${g.ruolo || ''} · ${S.dati.squadra} stagione ${S.stagione}`);
  doc.setFontSize(10.5);
  const kpi = [[`${pct(tot.pAll)}`, `allenamenti (${tot.P}/${tot.sed})`], [`${tot.conv}/${tot.par}`, `convocazioni (${tot.tit} tit.)`], [`${tot.min}'`, 'minuti giocati'], [`${tot.gol}`, 'gol'], [`${tot.amm}/${tot.esp}`, 'amm. / esp.']];
  kpi.forEach(([v, t], i) => {
    const x = 12 + i * 38; doc.setDrawColor(215); doc.roundedRect(x, 25, 35, 17, 2, 2);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...VERDE); doc.text(v, x + 17.5, 33, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100); doc.text(t, x + 17.5, 38.5, { align: 'center' });
  });
  doc.setTextColor(30);
  let y = 48;
  if (ds.squalifiche.length || ds.diffida || ds.diffidaCoppa) {
    doc.setFontSize(9.5); doc.setTextColor(170, 40, 30);
    ds.squalifiche.forEach(s => { doc.text(`Squalifica: ${s.testo} (${s.nota})`, 12, y); y += 5; });
    if (ds.diffida) { doc.text(`Diffidato dal CU ${ds.diffida.comunicato}`, 12, y); y += 5; }
    if (ds.diffidaCoppa) { doc.text('Diffidato in coppa (alla prossima ammonizione salta una gara di coppa)', 12, y); y += 5; }
    doc.setTextColor(30); y += 1;
  }
  doc.autoTable({
    startY: y, margin: { left: 12, right: 12 }, theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 1.5, halign: 'center' }, headStyles: { fillColor: [227, 239, 233], textColor: [15, 61, 46] }, alternateRowStyles: { fillColor: [235, 242, 238] },
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
    head: [['Periodo', 'Pres.', 'Ass.', 'Inf.', 'Mal.', '% all.', 'Conv.', 'Tit.', 'Min', 'Gol', 'Amm.', 'Esp.', '% tot.']],
    body: pers.map(p => { const r = statGiocatore(g, p, f); return (r.sed || r.par) ? [p.nome, r.P, r.A, r.I, r.M, pct(r.pAll), `${r.conv}/${r.par}`, r.tit, r.min, r.gol, r.amm, r.esp, pct(r.pTot)] : null; }).filter(Boolean),
    didParseCell: coloraPct,
  });
  // Dettaglio partita per partita: tutte le partite con la distinta inserita, anche quelle senza convocazione
  const partite = S.dati.partite.filter(p => p.data <= OGGI() && filtroTipo(p, f) && Object.keys(p.giocatori || {}).length).sort((a, b) => a.data.localeCompare(b.data));
  const conta = { tit: 0, sub: 0, pan: 0, nc: 0 }; let minTot = 0;
  const righe = partite.map(p => {
    const { x, cls } = ruoloInPartita(p, g), r = risultato(p), conv = !!x, ruolo = testoInCampo(p, g);
    const esp = (x && x.esp) || espulsoUfficiale(g, p);
    conta[cls]++; if (conv) minTot += +x.min || 0;
    return { cls, riga: [dataBreve(p.data), p.casa ? `AVB - ${p.avversario}` : `${p.avversario} - AVB`, TIPI[p.tipo], r ? `${punteggio(p, r)} ${esito(r)}` : '',
      conv ? x.n : '', ruolo, conv ? `${x.min || 0}'` : '', conv && x.gol ? x.gol : '', [conv && x.amm ? `${x.amm} amm.` : '', esp ? 'esp.' : ''].filter(Boolean).join(' ')] };
  });
  let y2 = doc.lastAutoTable.finalY + 7;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...VERDE); doc.text('Dettaglio partite', 12, y2);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(60);
  const minDisp = partite.length * 90;
  doc.text(`Titolare ${conta.tit} · subentrato ${conta.sub} · in panchina senza entrare ${conta.pan} · non convocato ${conta.nc}  ·  minuti ${minTot} su ${minDisp} (${minDisp ? Math.round(minTot / minDisp * 100) : 0}%)`, 12, y2 + 5);
  doc.setTextColor(30);
  const COL = { tit: [31, 138, 76], sub: [15, 61, 46], pan: [170, 110, 0], nc: [140, 140, 140] };
  doc.autoTable({
    startY: y2 + 8, margin: { left: 12, right: 12 }, theme: 'striped',
    styles: { fontSize: 8, cellPadding: 1.3, valign: 'middle' }, headStyles: { fillColor: VERDE },
    columnStyles: { 3: { halign: 'center' }, 4: { halign: 'center' }, 6: { halign: 'center' }, 7: { halign: 'center' } },
    head: [['Data', 'Partita', 'Tipo', 'Ris.', 'Maglia', 'In campo', 'Min', 'Gol', 'Cart.']],
    body: righe.map(r => r.riga),
    didParseCell: d => {
      if (d.section !== 'body') return; const c = righe[d.row.index].cls;
      if (c === 'nc') { d.cell.styles.textColor = COL.nc; d.cell.styles.fontStyle = 'italic'; }
      else if (d.column.index === 5) { d.cell.styles.textColor = COL[c]; d.cell.styles.fontStyle = 'bold'; }
    },
  });
  doc.setFontSize(7.5); doc.setTextColor(110);
  doc.text('Maglia 1-11 = titolare, dal 12 = panchina · minuti secondo la regola del Mister (chi subentra: 90 - minuto di ingresso + 5 di recupero; il minuto di ingresso si ricava da qui)', 12, Math.min(doc.lastAutoTable.finalY + 5, doc.internal.pageSize.getHeight() - 10));
  doc.setTextColor(30);
  if (ds.prov.length) {
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 10, margin: { left: 12, right: 12 }, theme: 'plain', styles: { fontSize: 8 },
      head: [['Giudice Sportivo (comunicati ufficiali)', 'CU', 'Data']], headStyles: { textColor: [170, 40, 30] },
      body: ds.prov.map(p => [p.voce, p.comunicato, dataBreve(p.dataComunicato)]),
    });
  }
  piePdf(doc); return doc;
}
async function consegna(doc, nome, condividi) {
  nome = nome.replace(/[\\/:*?"<>|]/g, '-');
  if (condividi && navigator.canShare) {
    const file = new File([doc.output('blob')], nome, { type: 'application/pdf' });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nome }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  doc.save(nome);
}

// ------------------------------------------------------------------ avvio
window.addEventListener('online', () => { if (S.sporco) salva(); else sincronizza(true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !S.sporco && S.dati) sincronizza(true); });
window.addEventListener('beforeunload', e => { if (S.sporco && navigator.onLine) { salva(); } });
if ('serviceWorker' in navigator && !LOCALE) navigator.serviceWorker.register('sw.js').catch(() => { });
(function avvio() {
  if (!location.hash) location.hash = 'home';
  if (cacheCarica() && S.dati) statoSync(S.sporco ? 'attesa' : 'ok', S.sporco ? 'Modifiche in attesa' : 'Dati in memoria');
  render();
  if (S.imp.token || LOCALE) sincronizza(!!S.dati).then(() => render());
  else statoSync('errore', 'Non collegato');
})();

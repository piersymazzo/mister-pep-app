/* Mister Pep – "Chiedi": chat che risponde sulle statistiche della squadra.
 * Funziona tutta sul dispositivo: legge le domande (scritte o dettate) con regole semplici,
 * nessun servizio esterno, nessun dato dei ragazzi esce dal telefono.
 */
'use strict';
const CHAT = { msg: [], ultimo: null, rec: null };

// ------------------------------------------------------------------ testo
const normChat = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9' ]/g, ' ').replace(/'/g, "' ").replace(/\s+/g, ' ').trim();
const VUOTE = new Set(('il lo la i gli le l un uno una di del dello della dei degli delle d a al allo alla ai agli alle da dal dallo dalla dai dagli dalle ' +
  'in nel nello nella nei negli nelle con su sul sulla per tra fra e ed o che chi cosa come quanto quanti quante quale quali ha hanno ho ' +
  'fammi fai mostrami mostra dimmi vedere vedi voglio sapere tutte tutti tutto statistiche statistica dati partite partita giocato giocate ' +
  'ragazzo giocatore questo questa quello suo sua sue suoi lui stato stata sono e\' mese mesi girone fino oggi ancora invece mi ci si ne non piu meno ' +
  'mister pep stagione volte quando dove perche anche solo sempre mai').split(' '));
const NUMERI = { una: 1, uno: 1, un: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10 };
function distanza(a, b) {   // Levenshtein, per perdonare gli errori della dettatura (Danyel/Daniel)
  if (Math.abs(a.length - b.length) > 1) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const simile = (w, t) => w === t || (t.length >= 5 && w.length >= 5 && distanza(w, t) <= 1);

// ------------------------------------------------------------------ chi, quando, quali partite
function trovaGiocatori(parole) {
  const util = parole.filter(w => w.length >= 3 && !VUOTE.has(w));
  const c = S.dati.giocatori.map(g => {
    const pz = [...new Set([...token(g.nome), ...token(g.nomeLND || '')].map(t => t.toLowerCase()))].filter(t => t.length >= 3);
    return { g, punti: pz.filter(t => util.some(w => simile(w, t))).length };
  }).filter(x => x.punti);
  if (!c.length) return [];
  const max = Math.max(...c.map(x => x.punti));
  let best = c.filter(x => x.punti === max).map(x => x.g);
  if (best.length > 1) { const att = best.filter(g => g.attivo !== false); if (att.length) best = att; }
  return best;
}
function trovaAvversario(parole) {
  const nomi = [...new Set([...S.dati.partite.map(p => p.avversario), ...(S.dati.avversari || []).map(a => a.nome)].filter(Boolean))];
  for (const n of nomi) if (chiaviAvv(n).some(t => parole.some(w => simile(w, t.toLowerCase())))) return n;
  return null;
}
function periodoChat(q) {
  const pers = periodi(), a0 = parseInt(S.stagione, 10) || new Date().getFullYear();
  const mese = (i, y) => { const mm = String(i + 1).padStart(2, '0'); return { id: 'c' + y + mm, nome: `${MESI[i]} ${y}`, dal: `${y}-${mm}-01`, al: `${y}-${mm}-31` }; };
  const annoDi = i => i >= 6 ? a0 : a0 + 1;
  const idx = m => MESI.findIndex(x => x.toLowerCase() === m);
  const nm = MESI.map(m => m.toLowerCase()).join('|');
  let m = q.match(new RegExp(`\\bdal (\\d{1,2})(?: (${nm}))? al (\\d{1,2}) (${nm})\\b`));
  if (m) {
    const i2 = idx(m[4]), i1 = m[2] ? idx(m[2]) : i2, f = (g, i) => `${annoDi(i)}-${String(i + 1).padStart(2, '0')}-${String(g).padStart(2, '0')}`;
    const dal = f(m[1], i1), al = f(m[3], i2);
    return { id: 'c-int', nome: `dal ${dataLunga(dal)} al ${dataLunga(al)}`, dal, al };
  }
  if (/\bquesto mese\b/.test(q)) { const d = new Date(); return mese(d.getMonth(), d.getFullYear()); }
  if (/\bmese scorso\b|\bultimo mese\b/.test(q)) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return mese(d.getMonth(), d.getFullYear()); }
  m = q.match(/\bultim[ie] (\d+|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|quindici|trenta) giorni\b|\bultima settimana\b/);
  if (m) {
    const n = m[1] ? (NUMERI[m[1]] || { quindici: 15, trenta: 30 }[m[1]] || +m[1]) : 7;
    const dal = new Date(Date.now() - (n - 1) * 864e5).toISOString().slice(0, 10);
    return { id: 'c-gg', nome: m[1] ? `ultimi ${n} giorni` : 'ultima settimana', dal, al: OGGI() };
  }
  for (let i = 0; i < 12; i++) if (new RegExp(`\\b${MESI[i].toLowerCase()}\\b`).test(q)) return mese(i, annoDi(i));
  if (/\bgirone d' ?andata\b|\bgirone di andata\b|\b(nell|dell|all|l)' ?andata\b|\bin andata\b|\bprima parte\b/.test(q)) return pers.find(p => p.id === 'andata');
  if (/\britorno\b|\bseconda parte\b/.test(q)) return pers.find(p => p.id === 'ritorno');
  return pers[0];
}
function tipoChat(q) {
  if (/\bcoppa\b/.test(q)) return 'coppa';
  if (/\bcampionato\b/.test(q)) return 'campionato';
  if (/\bamichevol/.test(q)) return 'amichevole';
  if (/\btorne[oi]\b/.test(q)) return 'torneo';
  if (/\bufficial/.test(q)) return 'ufficiali';
  return null;
}
const NOMI_TIPO_CHAT = { coppa: 'solo coppa', campionato: 'solo campionato', amichevole: 'solo amichevoli', torneo: 'solo tornei', ufficiali: 'campionato + coppa' };
const passaTipo = (p, t) => !t || (t === 'ufficiali' ? (p.tipo === 'campionato' || p.tipo === 'coppa') : p.tipo === t);
function ultimeN(q) {
  if (/\bultima partita\b/.test(q)) return 1;
  const m = q.match(/\bultim[ei] (\d+|due|tre|quattro|cinque|sei|sette|otto|nove|dieci) partite\b/);
  return m ? (NUMERI[m[1]] || +m[1]) : 0;
}
// partite già giocate nel periodo, del tipo chiesto, con la distinta inserita
function partiteChat(per, tipo, n, avv) {
  let ps = S.dati.partite.filter(p => p.data <= OGGI() && passaTipo(p, tipo) && Object.keys(p.giocatori || {}).length && (!avv || stessoAvversario(p.avversario, avv)));
  if (!n) ps = ps.filter(p => inPeriodo(p.data, per));
  ps.sort((a, b) => a.data.localeCompare(b.data));
  return n ? ps.slice(-n) : ps;
}
function statChat(g, ps, per) {
  const r = { P: 0, A: 0, I: 0, M: 0, sed: 0, par: ps.length, conv: 0, tit: 0, sub: 0, pan: 0, nc: 0, min: 0, gol: 0, amm: 0, esp: 0, assenze: [] };
  for (const a of S.dati.allenamenti.filter(a => inPeriodo(a.data, per) && a.data <= OGGI())) {
    const v = a.presenze?.[g.id]; if (!v) continue; r[v]++; r.sed++; if (v !== 'P') r.assenze.push({ data: a.data, v });
  }
  for (const p of ps) {
    const { x, cls } = ruoloInPartita(p, g); r[cls]++;
    if (x) { r.conv++; r.min += +x.min || 0; r.gol += +x.gol || 0; r.amm += +x.amm || 0; }
    if ((x && x.esp) || espulsoUfficiale(g, p)) r.esp++;
  }
  r.pAll = r.sed ? r.P / r.sed : null;
  return r;
}

// ------------------------------------------------------------------ risposte
const titoloPartita = p => p.casa ? `AVB - ${p.avversario}` : `${p.avversario} - AVB`;
const risPartita = p => { const r = risultato(p); return r ? `<span class="ris ${esito(r)}">${punteggio(p, r)}</span>` : '–'; };
function tabellaPartiteGiocatore(g, ps) {
  if (!ps.length) return '<p class="sotto">Nessuna partita.</p>';
  return `<div class="scroll"><table class="tab chat-tab">
    <tr><th class="sx">Data</th><th class="sx">Partita</th><th>Ris.</th><th>Maglia</th><th class="sx">In campo</th><th>Min</th><th>Gol</th><th>Cart.</th></tr>
    ${ps.map(p => { const { x, cls } = ruoloInPartita(p, g), ruolo = testoInCampo(p, g); const esp = (x && x.esp) || espulsoUfficiale(g, p);
      return `<tr class="r-${cls}"><td class="sx">${dataBreve(p.data)}</td><td class="sx"><a href="#partita/${p.id}">${esc(titoloPartita(p))}</a>${p.tipo !== 'campionato' ? ` <span class="badge tipo ${p.tipo}">${TIPI[p.tipo]}</span>` : ''}</td>
        <td>${risPartita(p)}</td><td>${x ? x.n : ''}</td><td class="sx ruolo">${ruolo}</td><td>${x ? (x.min || 0) + "'" : ''}</td><td>${x && x.gol ? x.gol : ''}</td>
        <td>${[x && x.amm ? '🟨'.repeat(Math.min(2, x.amm)) : '', esp ? '🟥' : ''].join('')}</td></tr>`; }).join('')}
  </table></div>`;
}
function contesto(per, tipo, n, avv) {
  return [n ? (n === 1 ? 'ultima partita' : `ultime ${n} partite`) : per.nome, tipo ? NOMI_TIPO_CHAT[tipo] : '', avv ? `contro ${nomeBreve(avv)}` : ''].filter(Boolean).join(' · ');
}
function rispostaGiocatore(g, q, per, tipo, n, avv) {
  const ps = partiteChat(per, tipo, n, avv);
  const perAll = n && ps.length ? { dal: ps[0].data, al: OGGI() } : per;
  const r = statChat(g, ps, perAll);
  const ds = disciplina(g);
  let scelta = ps, titolo = 'Partite', extra = '';
  if (/\btitolar/.test(q)) { scelta = ps.filter(p => ruoloInPartita(p, g).cls === 'tit'); titolo = `Da titolare: ${scelta.length} su ${ps.length}`; }
  else if (/non (e' )?(stato )?convocat|\besclus/.test(q)) { scelta = ps.filter(p => ruoloInPartita(p, g).cls === 'nc'); titolo = `Non convocato: ${scelta.length} su ${ps.length}`; }
  else if (/subentr|entrato|\bentra|dalla panchina/.test(q)) { scelta = ps.filter(p => ruoloInPartita(p, g).cls === 'sub'); titolo = `Subentrato: ${scelta.length} su ${ps.length}`; }
  else if (/panchin/.test(q)) { scelta = ps.filter(p => ['sub', 'pan'].includes(ruoloInPartita(p, g).cls)); titolo = `Partito dalla panchina: ${scelta.length} su ${ps.length}`; }
  else if (/\bgol\b|segnat|\breti\b|\bsegna/.test(q)) { scelta = ps.filter(p => +(p.giocatori[g.id]?.gol) > 0); titolo = `Partite con gol: ${scelta.length} (${r.gol} gol)`; }
  else if (/ammoni|cartellin|espuls|diffid|squalific|\bgiall|\bross[oi]\b/.test(q)) {
    scelta = ps.filter(p => +(p.giocatori[g.id]?.amm) > 0 || p.giocatori[g.id]?.esp || espulsoUfficiale(g, p)); titolo = `Partite con cartellini: ${scelta.length}`;
    extra = [...ds.squalifiche.map(s => `<div class="alert ko">🟥 Squalificato: ${esc(s.testo)} <span class="sotto">(${esc(s.nota)})</span></div>`),
      ds.diffida ? `<div class="alert medio">⚠️ Diffidato in campionato (CU ${esc(ds.diffida.comunicato)})</div>` : '',
      ds.diffidaCoppa ? '<div class="alert medio">⚠️ Diffidato in coppa</div>' : '',
      !ds.squalifiche.length && !ds.diffida && !ds.diffidaCoppa ? '<p class="sotto">Nessuna squalifica o diffida in corso.</p>' : ''].join('');
  } else if (/allenament|assenz|assente|present|sedut|malat|infortun/.test(q)) {
    titolo = ''; extra = `<p><b>Allenamenti:</b> ${r.P} presenze su ${r.sed} (${pct(r.pAll)}) · assente ${r.A} · infortunato ${r.I} · malato ${r.M}</p>` +
      (r.assenze.length ? `<div class="lista">${r.assenze.map(x => `<div class="voce"><div class="princ">${dataBreve(x.data)}</div><span class="badge ${x.v === 'A' ? 'ko' : 'medio'}">${CODICI[x.v]}</span></div>`).join('')}</div>` : '<p class="sotto">Sempre presente 👏</p>') +
      (g.infDal ? `<div class="alert medio">🩹 Indisponibile dal ${dataBreve(g.infDal)}${g.infRientro ? ' · rientro previsto ' + dataBreve(g.infRientro) : ''}</div>` : '');
  } else if (/minut/.test(q)) { titolo = `Minuti: ${r.min}' su ${ps.length * 90}' disponibili (${ps.length ? Math.round(r.min / (ps.length * 90) * 100) : 0}%)`; }
  return `<div class="chat-card">
    <div class="riga" style="justify-content:space-between"><b><a href="#giocatore/${g.id}">${esc(g.nome)}</a></b><span class="sotto">${esc(contesto(per, tipo, n, avv))}</span></div>
    <div class="chat-kpi">
      <span><b>${pct(r.pAll)}</b>allenamenti ${r.P}/${r.sed}</span>
      <span><b>${r.conv}/${r.par}</b>convocato</span>
      <span><b>${r.tit}</b>titolare</span>
      <span><b>${r.sub}</b>subentrato</span>
      <span><b>${r.pan}</b>panchina senza entrare</span>
      <span><b>${r.min}'</b>minuti</span>
      <span><b>${r.gol}</b>gol</span>
      <span><b>${r.amm}/${r.esp}</b>amm./esp.</span>
    </div>
    ${extra}
    ${titolo ? `<h3>${esc(titolo)}</h3>${tabellaPartiteGiocatore(g, scelta)}` : ''}
    <div class="riga" style="margin-top:8px"><a class="btn piccolo sec" href="#giocatore/${g.id}">Apri la scheda</a><button class="btn piccolo sec" data-act="pdf-giocatore" data-id="${g.id}">PDF scheda (stagione)</button></div>
  </div>`;
}
function classificaRosa(q, per, tipo, n) {
  const ps = partiteChat(per, tipo, n);
  const perAll = n && ps.length ? { dal: ps[0].data, al: OGGI() } : per;
  const righe = S.dati.giocatori.filter(g => g.attivo !== false).map(g => ({ g, r: statChat(g, ps, perAll) }));
  const crescente = /\bmeno\b|\bpochi|\bpeggio|\bmai\b|\bzero\b|nessun/.test(q);
  let k, nome, fmt = v => v;
  if (/\bgol\b|marcator|capocannon|segnat|\breti\b/.test(q)) { k = 'gol'; nome = 'Gol'; }
  else if (/titolar/.test(q)) { k = 'tit'; nome = 'Partite da titolare'; }
  else if (/minut/.test(q)) { k = 'min'; nome = 'Minuti'; fmt = v => v + "'"; }
  else if (/convoca/.test(q)) { k = 'conv'; nome = 'Convocazioni'; }
  else if (/assenz|assente|saltat|mancat/.test(q)) { k = 'A'; nome = 'Assenze agli allenamenti'; }
  else if (/ammoni|cartellin|giall/.test(q)) { k = 'amm'; nome = 'Ammonizioni'; }
  else if (/allenament|present/.test(q)) { k = 'pAll'; nome = 'Presenza agli allenamenti'; fmt = v => pct(v); }
  else return null;
  let lista = righe.filter(x => x.r[k] != null);
  lista.sort((a, b) => crescente ? (a.r[k] - b.r[k]) : (b.r[k] - a.r[k]) || a.g.nome.localeCompare(b.g.nome));
  if (!crescente && ['gol', 'amm', 'A'].includes(k)) lista = lista.filter(x => x.r[k] > 0);
  if (crescente && /\bmai\b|\bzero\b|nessun/.test(q)) lista = lista.filter(x => !x.r[k]);
  else lista = lista.slice(0, 10);
  return `<div class="chat-card"><div class="riga" style="justify-content:space-between"><b>${nome}${crescente ? ' (dal più basso)' : ''}</b><span class="sotto">${esc(contesto(per, tipo, n))}</span></div>
    ${lista.length ? `<div class="lista">${lista.map((x, i) => `<a class="voce" href="#giocatore/${x.g.id}"><div class="princ"><b>${i + 1}. ${esc(x.g.nome)}</b></div><span class="dx"><b>${fmt(x.r[k])}</b></span></a>`).join('')}</div>` : '<p class="sotto">Nessuno.</p>'}</div>`;
}
function rispostaRisultati(per, tipo, n, avv) {
  const ps = S.dati.partite.filter(p => p.data <= OGGI() && passaTipo(p, tipo) && (!avv || stessoAvversario(p.avversario, avv)) && (n || avv || inPeriodo(p.data, per)))
    .sort((a, b) => a.data.localeCompare(b.data));
  const sel = n ? ps.slice(-n) : ps;
  const b = { V: 0, N: 0, P: 0, gf: 0, gs: 0 };
  sel.forEach(p => { const r = risultato(p); if (!r) return; b[esito(r)]++; b.gf += r.gf; b.gs += r.gs; });
  const marcatori = p => Object.entries(p.giocatori || {}).filter(([, x]) => +x.gol > 0).map(([id, x]) => `${esc(giocatore(id)?.nome || id)}${x.gol > 1 ? ' ×' + x.gol : ''}`).join(', ');
  return `<div class="chat-card"><div class="riga" style="justify-content:space-between"><b>Risultati</b><span class="sotto">${esc(contesto(per, tipo, n, avv))}</span></div>
    <p>${b.V} vinte · ${b.N} pari · ${b.P} perse · gol ${b.gf} - ${b.gs}</p>
    ${sel.length ? `<div class="lista">${sel.map(p => { const m = marcatori(p); return `<a class="voce tipo-${p.tipo}" href="#partita/${p.id}"><div class="princ"><b>${esc(titoloPartita(p))}</b><span class="sotto">${dataBreve(p.data)} · ${TIPI[p.tipo]}${p.modulo ? ' · ' + p.modulo : ''}${m ? ' · ⚽ ' + m : ''}${p.autogol ? ' · autogol' : ''}</span></div>${risPartita(p)}</a>`; }).join('')}</div>` : '<p class="sotto">Nessuna partita.</p>'}
    ${avv ? `<p class="sotto" style="margin-top:6px">${commentoAvversario(avv, OGGI()) || ''}</p>` : ''}</div>`;
}
function rispostaModuli(per, tipo, n, avv) {
  let ps = S.dati.partite.filter(p => p.data <= OGGI() && p.modulo && passaTipo(p, tipo) && (!avv || stessoAvversario(p.avversario, avv)) && (n || avv || inPeriodo(p.data, per))).sort((a, b) => a.data.localeCompare(b.data));
  if (n) ps = ps.slice(-n);
  if (!ps.length) return '<p>Non ci sono ancora partite con il modulo salvato. Lo salvi nella partita, nella sezione Formazione.</p>';
  const m = new Map();
  ps.forEach(p => { const r = risultato(p); const b = m.get(p.modulo) || { V: 0, N: 0, P: 0, gf: 0, gs: 0, n: 0 }; b.n++; if (r) { b[esito(r)]++; b.gf += r.gf; b.gs += r.gs; } m.set(p.modulo, b); });
  return `<div class="chat-card"><div class="riga" style="justify-content:space-between"><b>Moduli usati</b><span class="sotto">${esc(contesto(per, tipo, n, avv))}</span></div>
    <div class="lista">${[...m.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, b]) => `<div class="voce"><div class="princ"><b>${k}</b><span class="sotto">${b.n} partite · ${b.V}V ${b.N}N ${b.P}P · gol ${b.gf}-${b.gs}</span></div></div>`).join('')}</div>
    <div class="lista" style="margin-top:8px">${ps.map(p => `<a class="voce tipo-${p.tipo}" href="#partita/${p.id}"><div class="princ"><b>${esc(titoloPartita(p))}</b><span class="sotto">${dataBreve(p.data)} · ${p.modulo}</span></div>${risPartita(p)}</a>`).join('')}</div></div>`;
}
function rispostaDisciplina() {
  const righe = [];
  for (const g of S.dati.giocatori.filter(g => g.attivo !== false)) {
    const ds = disciplina(g);
    ds.squalifiche.forEach(s => righe.push(`<div class="alert ko">🟥 <b>${esc(g.nome)}</b>: ${esc(s.testo)} <span class="sotto">(${esc(s.nota)})</span></div>`));
    if (ds.diffida) righe.push(`<div class="alert medio">⚠️ <b>${esc(g.nome)}</b> diffidato in campionato</div>`);
    if (ds.diffidaCoppa) righe.push(`<div class="alert medio">⚠️ <b>${esc(g.nome)}</b> diffidato in coppa</div>`);
  }
  return `<div class="chat-card"><b>Squalifiche e diffide in corso</b>${righe.join('') || '<p class="sotto">Nessuno squalificato o diffidato.</p>'}</div>`;
}
function rispostaIndisponibili() {
  const gs = S.dati.giocatori.filter(g => g.attivo !== false && g.infDal);
  return `<div class="chat-card"><b>Indisponibili</b>${gs.map(g => `<div class="alert medio">🩹 <b><a href="#giocatore/${g.id}">${esc(g.nome)}</a></b> dal ${dataBreve(g.infDal)}${g.infNota ? ' (' + esc(g.infNota) + ')' : ''} · rientro ${g.infRientro ? 'previsto ' + dataBreve(g.infRientro) : 'da definire'}</div>`).join('') || '<p class="sotto">Tutti disponibili.</p>'}</div>`;
}
function rispostaClassifica() {
  const cl = S.lnd?.classifica?.righe || [];
  if (!cl.length) return '<p>La classifica non è ancora stata letta dai comunicati.</p>';
  return `<div class="chat-card"><b>Classifica</b><div class="lista">${cl.slice(0, 6).map((r, i) => `<div class="voce" ${eNoi(r.squadra) ? 'style="background:var(--verde3)"' : ''}><div class="princ"><b>${i + 1}. ${esc(nomeBreve(r.squadra).replace(/^[.\s]+/, ''))}</b></div><span class="dx"><b>${r.pt}</b> pt</span></div>`).join('')}</div>
    <a class="btn piccolo sec" href="#classifica" style="margin-top:8px">Classifica completa</a></div>`;
}
function rispostaProssima() {
  const oggi = OGGI();
  const app = S.dati.partite.filter(p => p.data >= oggi).sort((a, b) => a.data.localeCompare(b.data))[0];
  const cal = nostrePartiteCalendario().filter(c => c.data >= oggi).sort((a, b) => a.data.localeCompare(b.data))[0];
  if (app && (!cal || app.data <= cal.data)) return `<div class="chat-card"><b>Prossima partita</b><div class="lista">${vocePartita(app)}</div>${commentoAvversario(app.avversario, app.data)}</div>`;
  if (cal) return `<div class="chat-card"><b>Prossima partita</b><p>${esc(nomeBreve(cal.casa))} - ${esc(nomeBreve(cal.ospite))} · ${dataLunga(cal.data)} (${cal.giornata}ª ${cal.fase === 'A' ? 'andata' : 'ritorno'})</p></div>`;
  return '<p>Non vedo partite in programma.</p>';
}
const ESEMPI = ['Statistiche di novembre di Regazzoni Daniel', 'Partite da titolare di Arizzi Marco', 'Chi ha fatto più gol in coppa?', 'Chi ha più minuti nel girone di andata?',
  'Chi ha saltato più allenamenti a dicembre?', 'Com\'è andata con la Zognese?', 'Ultime 5 partite', 'Chi è diffidato?', 'Con che modulo abbiamo giocato?'];
function aiuto(pre) {
  return `${pre ? `<p>${pre}</p>` : ''}<p>Puoi chiedermi, per esempio:</p><div class="chips">${ESEMPI.map(e => `<button class="chip" data-act="chat-chiedi" data-q="${esc(e)}">${esc(e)}</button>`).join('')}</div>
    <p class="sotto">Capisco nomi dei giocatori e degli avversari, mesi ("a novembre", "dal 1 al 15 dicembre"), girone di andata/ritorno, "ultime 3 partite", coppa/campionato/amichevoli, titolare, panchina, minuti, gol, allenamenti, cartellini.</p>`;
}
function rispondi(domanda) {
  if (!S.dati) return '<p>Sto ancora caricando i dati, riprova tra un attimo.</p>';
  const q = normChat(domanda), parole = q.split(' ');
  const per = periodoChat(q), tipo = tipoChat(q), n = ultimeN(q);
  let gs = trovaGiocatori(parole);
  const avv = trovaAvversario(parole);
  if (gs.length > 1) {
    return `<p>Quale intendi?</p><div class="chips">${gs.map(g => `<button class="chip" data-act="chat-chiedi" data-q="${esc(domanda + ' · ' + g.nome)}">${esc(g.nome)}</button>`).join('')}</div>`;
  }
  const squadra = /\bchi\b|classific|marcator|capocannon|\bsquadra\b|\brosa\b|\btutti\b|risultat|bilancio|\bvint|\bpers[eo]\b|prossima|diffidat|squalificat|indisponib|infortunat|com' e andata|come e andata|come siamo|andamento/.test(q);
  const riferimento = /questo ragazzo|questo giocatore|\blui\b|\bsuo\b|\bsua\b|\bsuoi\b|\bsue\b|\bstesso\b|\binvece\b|^e /.test(q);
  const daGiocatore = /titolar|panchin|subentr|minut|convocat|allenament|assenz|statistic|cartellin|ammoni/.test(q);
  if (!gs.length && CHAT.ultimo && (riferimento || (!squadra && !avv && daGiocatore))) { const g = giocatore(CHAT.ultimo); if (g) gs = [g]; }
  if (gs.length === 1) { CHAT.ultimo = gs[0].id; return rispostaGiocatore(gs[0], q, per, tipo, n, avv); }
  if (/classific|posizione|in testa|primi in/.test(q) && !/\bchi ha\b/.test(q)) return rispostaClassifica();
  if (/prossima|prossimo impegno|quando giochiamo/.test(q)) return rispostaProssima();
  if (/diffidat|squalificat|squalific|chi salta/.test(q)) return rispostaDisciplina();
  if (/indisponib|infortunat|rientr|chi manca/.test(q)) return rispostaIndisponibili();
  if (/\bmodul/.test(q)) return rispostaModuli(per, tipo, n, avv);
  const cl = classificaRosa(q, per, tipo, n); if (cl) return cl;
  if (avv || n || /risultat|bilancio|\bvint|\bpers[eo]\b|com' e andata|come e andata|andamento|partite/.test(q)) return rispostaRisultati(per, tipo, n, avv);
  return aiuto('Non ho capito bene la domanda.');
}

// ------------------------------------------------------------------ vista e azioni
function chiedi(testo) {
  testo = String(testo || '').trim(); if (!testo) return;
  let html; try { html = rispondi(testo); } catch (e) { html = `<p>Qualcosa non ha funzionato: ${esc(e.message)}</p>`; }
  CHAT.msg.push({ io: true, testo }, { io: false, html });
  if (location.hash.slice(1).split('/')[0] !== 'chiedi') location.hash = 'chiedi'; else disegnaChat();
}
function htmlMessaggi() {
  const intro = `<div class="msg mp">${aiuto('Ciao Mister! Chiedimi quello che vuoi sapere su presenze, partite e statistiche.')}</div>`;
  return intro + CHAT.msg.map(m => m.io ? `<div class="msg io">${esc(m.testo)}</div>` : `<div class="msg mp">${m.html}</div>`).join('');
}
function disegnaChat() {
  const log = $('#chat-log'); if (!log) return;
  log.innerHTML = htmlMessaggi();
  const ult = log.querySelectorAll('.msg.io'); const el = ult[ult.length - 1];
  setTimeout(() => (el || log.lastElementChild)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 30);
}
VISTE.chiedi = () => {
  setTimeout(disegnaChat, 0);
  const g = CHAT.ultimo && giocatore(CHAT.ultimo);
  return `<div class="riga" style="justify-content:space-between"><h1>Chiedi</h1>${CHAT.msg.length ? '<button class="btn piccolo sec" data-act="chat-pulisci">Nuova chat</button>' : ''}</div>
  <div id="chat-log" class="chat"></div>
  <form id="chat-form" class="chat-in" autocomplete="off">
    <input id="chat-q" type="text" enterkeyhint="send" placeholder="${g ? `Chiedi di ${esc(g.nome)} o di chiunque…` : 'Scrivi o detta una domanda…'}">
    <button type="button" class="btn sec mic" data-act="chat-detta" title="Detta">🎤</button>
    <button type="submit" class="btn">Invia</button>
  </form>`;
};
AZIONI['chat-chiedi'] = b => chiedi(b.dataset.q);
AZIONI['chat-pulisci'] = () => { CHAT.msg = []; render(); };
AZIONI['chat-detta'] = b => {
  if (!SR) { avviso('Dettatura non disponibile qui: apri l\'app con Chrome (oppure usa il microfono della tastiera).', 4500); return; }
  if (CHAT.rec) { CHAT.rec.stop(); return; }
  const inp = $('#chat-q'); let finale = '';
  const rec = new SR(); rec.lang = 'it-IT'; rec.continuous = false; rec.interimResults = true;
  rec.onresult = e => {
    let prov = ''; finale = '';
    for (let i = 0; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) finale += t; else prov += t; }
    if (inp) inp.value = (finale + prov).trim();
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') avviso('Consenti l\'uso del microfono a Chrome per questa app.', 4500);
    else if (e.error === 'network') avviso('La dettatura richiede la connessione internet.', 4500);
  };
  rec.onend = () => {
    CHAT.rec = null; b.classList.remove('rec'); b.textContent = '🎤';
    const t = (finale || inp?.value || '').trim(); if (t) { if (inp) inp.value = ''; chiedi(t); }
  };
  CHAT.rec = rec; b.classList.add('rec'); b.textContent = '⏹'; rec.start();
};
document.addEventListener('submit', e => {
  if (e.target.id !== 'chat-form') return;
  e.preventDefault(); const inp = $('#chat-q'); const t = inp.value; inp.value = ''; chiedi(t);
});
// il giocatore che stai guardando diventa "questo ragazzo" nella chat; il pulsante 💬 sparisce nella chat
function aggiornaFab() {
  const [v, id] = (location.hash.slice(1) || 'home').split('/');
  if (v === 'giocatore' && id) CHAT.ultimo = id;
  const f = $('#fab-chiedi'); if (f) f.hidden = v === 'chiedi' || v === 'impostazioni' || v === 'benvenuto';
}
window.addEventListener('hashchange', aggiornaFab);
aggiornaFab();
if (location.hash.slice(1).split('/')[0] === 'chiedi') render();

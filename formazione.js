/* Mister Pep – formazione sul campo.
 * Per ogni partita si salvano il modulo di partenza (p.modulo) e il posto di ogni titolare (p.slot = {id giocatore: indice}).
 * Se una partita non ha ancora il modulo, si propone quello dell'ultima partita, con gli stessi posti per chi gioca ancora.
 * Indice del posto = numero di maglia classico - 1 (1 portiere, 2 terzino dx, 3 terzino sx, ... 9 punta).
 */
'use strict';
const MODULI = {
  '4-3-3': [[50, 91, 'Portiere'], [85, 70, 'Terzino dx'], [15, 70, 'Terzino sx'], [62, 76, 'Centrale dx'], [38, 76, 'Centrale sx'], [50, 56, 'Mediano'], [82, 21, 'Ala dx'], [74, 41, 'Mezzala dx'], [50, 13, 'Punta'], [26, 41, 'Mezzala sx'], [18, 21, 'Ala sx']],
  '4-4-2': [[50, 91, 'Portiere'], [85, 70, 'Terzino dx'], [15, 70, 'Terzino sx'], [62, 76, 'Centrale dx'], [38, 76, 'Centrale sx'], [62, 50, 'Centrocampista dx'], [86, 42, 'Esterno dx'], [38, 50, 'Centrocampista sx'], [62, 16, 'Punta dx'], [38, 16, 'Punta sx'], [14, 42, 'Esterno sx']],
  '4-2-3-1': [[50, 91, 'Portiere'], [85, 70, 'Terzino dx'], [15, 70, 'Terzino sx'], [62, 76, 'Centrale dx'], [38, 76, 'Centrale sx'], [38, 57, 'Mediano sx'], [82, 33, 'Esterno dx'], [62, 57, 'Mediano dx'], [50, 12, 'Punta'], [50, 35, 'Trequartista'], [18, 33, 'Esterno sx']],
  '4-3-1-2': [[50, 91, 'Portiere'], [85, 70, 'Terzino dx'], [15, 70, 'Terzino sx'], [62, 76, 'Centrale dx'], [38, 76, 'Centrale sx'], [50, 57, 'Mediano'], [74, 49, 'Mezzala dx'], [26, 49, 'Mezzala sx'], [62, 14, 'Punta dx'], [50, 32, 'Trequartista'], [38, 14, 'Punta sx']],
  '4-1-4-1': [[50, 91, 'Portiere'], [85, 70, 'Terzino dx'], [15, 70, 'Terzino sx'], [62, 76, 'Centrale dx'], [38, 76, 'Centrale sx'], [50, 59, 'Mediano'], [86, 36, 'Esterno dx'], [64, 42, 'Mezzala dx'], [50, 13, 'Punta'], [36, 42, 'Mezzala sx'], [14, 36, 'Esterno sx']],
  '3-5-2': [[50, 91, 'Portiere'], [88, 46, 'Esterno dx'], [12, 46, 'Esterno sx'], [72, 75, 'Centrale dx'], [50, 78, 'Centrale'], [28, 75, 'Centrale sx'], [50, 57, 'Regista'], [70, 44, 'Mezzala dx'], [62, 15, 'Punta dx'], [30, 44, 'Mezzala sx'], [38, 15, 'Punta sx']],
  '3-4-3': [[50, 91, 'Portiere'], [86, 48, 'Esterno dx'], [14, 48, 'Esterno sx'], [72, 75, 'Centrale dx'], [50, 78, 'Centrale'], [28, 75, 'Centrale sx'], [62, 52, 'Centrocampista dx'], [82, 21, 'Ala dx'], [50, 13, 'Punta'], [38, 52, 'Centrocampista sx'], [18, 21, 'Ala sx']],
};
function formazione(p) {
  const conv = Object.entries(p.giocatori || {}).map(([id, x]) => ({ id, x, g: giocatore(id) })).filter(t => t.g && t.x.n > 0);
  const tit = conv.filter(t => t.x.n <= 11).sort((a, b) => a.x.n - b.x.n);
  const prec = p.modulo ? null : S.dati.partite.filter(q => q.modulo && q.id !== p.id && q.data <= p.data).sort((a, b) => b.data.localeCompare(a.data))[0];
  const modulo = MODULI[p.modulo] ? p.modulo : MODULI[prec?.modulo] ? prec.modulo : '4-3-3';
  const slot = p.modulo ? (p.slot || {}) : (prec?.slot || {});
  const posti = MODULI[modulo].map(([x, y, ruolo], i) => ({ i, x, y, ruolo, t: null }));
  const resto = [];
  for (const t of tit) { const k = slot[t.id]; if (k != null && posti[k] && !posti[k].t) posti[k].t = t; else resto.push(t); }
  for (const t of resto) { const k = posti[t.x.n - 1] && !posti[t.x.n - 1].t ? t.x.n - 1 : posti.findIndex(q => !q.t); if (k >= 0) posti[k].t = t; }
  return { modulo, salvato: !!p.modulo, prec, posti, panchina: conv.filter(t => t.x.n > 11).sort((a, b) => a.x.n - b.x.n) };
}
function salvaFormazione(p, f, modulo) {
  p.modulo = modulo || f.modulo;
  p.slot = {}; f.posti.forEach(q => { if (q.t) p.slot[q.t.id] = q.i; });
  modificato(p);
}
// ruolo nel modulo salvato (per scheda PDF e chat)
function ruoloModulo(p, g) {
  const k = p.modulo && p.slot ? p.slot[g.id] : null;
  return k != null && MODULI[p.modulo]?.[k] ? MODULI[p.modulo][k][2] : '';
}
function segniGiocatore(g, p) {
  const comp = p.tipo === 'coppa' ? 'coppa' : p.tipo === 'campionato' ? 'campionato' : null; const d = disciplina(g, p.data);
  const s = [];
  if (d.squalifiche.some(q => q.comp === comp)) s.push({ i: '🟥', t: 'squalificato' });
  else if ((comp === 'coppa' && d.diffidaCoppa) || (comp === 'campionato' && d.diffida)) s.push({ i: '⚠️', t: 'diffidato' });
  if (g.infDal && g.infDal <= p.data && (!g.infRientro || g.infRientro > p.data)) s.push({ i: '🩹', t: 'indisponibile' });
  return s;
}
function cardFormazione(p) {
  const f = formazione(p);
  if (!f.posti.some(q => q.t)) return '';
  const sel = S.ui.formSel?.par === p.id ? S.ui.formSel.pg : null;
  const maglia = (t, cls = '') => { const s = segniGiocatore(t.g, p);
    return `<div class="maglia ${cls} ${sel === t.id ? 'sel' : ''}" data-act="form-tocca" data-par="${p.id}" data-pg="${t.id}">${t.x.n}${s.length ? `<span class="segno">${s[0].i}</span>` : ''}</div>`; };
  const avvisi = [];
  for (const t of [...f.posti.map(q => q.t).filter(Boolean), ...f.panchina]) segniGiocatore(t.g, p).forEach(s => avvisi.push(`${s.i} ${esc(t.g.nome)} ${s.t}`));
  (p.fuoriRosa || []).forEach(x => avvisi.push(`${x.n}. ${esc(x.nome)} fuori rosa`));
  return `<div class="card formazione"><div class="riga" style="justify-content:space-between"><h3>Formazione</h3>
      ${f.salvato ? `<span class="badge ok">modulo salvato</span>` : `<span class="badge medio">da confermare${f.prec ? ' · come ' + dataBreve(f.prec.data) : ''}</span>`}</div>
    <div class="moduli">${Object.keys(MODULI).map(m => `<button class="chip ${m === f.modulo ? 'on' : ''}" data-act="form-modulo" data-par="${p.id}" data-v="${m}">${m}</button>`).join('')}</div>
    ${f.salvato ? '' : `<p class="sotto">Tocca il modulo con cui partite per salvarlo con la partita.</p>`}
    <div class="campo-calcio">
      <div class="linea area"></div><div class="linea meta-campo"></div><div class="linea cerchio"></div><div class="linea area bassa"></div>
      ${f.posti.map(q => q.t ? `<div class="gioc ${q.i === 0 ? 'portiere' : ''}" style="left:${q.x}%;top:${q.y}%">${maglia(q.t)}<div class="nome">${esc(q.t.g.nome)}</div></div>`
        : `<div class="gioc vuoto" style="left:${q.x}%;top:${q.y}%"><div class="maglia">?</div><div class="nome">${esc(q.ruolo)}</div></div>`).join('')}
    </div>
    ${avvisi.length ? `<div class="alert medio" style="margin-top:10px">${avvisi.join(' · ')}</div>` : ''}
    ${f.panchina.length ? `<h3>Panchina</h3><div class="panchina-f">${f.panchina.map(t => `<div class="${sel === t.id ? 'sel' : ''}" data-act="form-tocca" data-par="${p.id}" data-pg="${t.id}"><b>${t.x.n}</b>${esc(t.g.nome)}${segniGiocatore(t.g, p).map(s => ' ' + s.i).join('')}</div>`).join('')}</div>` : ''}
    <p class="sotto">${sel ? '👉 Ora tocca il giocatore con cui scambiarlo (in campo o in panchina).' : 'Tocca un giocatore e poi un altro per scambiarli di posto. Se scambi con uno della panchina, si scambiano anche i numeri.'}</p>
    <div class="riga" style="margin-top:6px"><button class="btn piccolo" data-act="form-pdf" data-id="${p.id}">PDF formazione</button>
      ${navigator.canShare ? `<button class="btn sec piccolo" data-act="form-pdf" data-id="${p.id}" data-condividi="1">Condividi su WhatsApp…</button>` : ''}</div>
  </div>`;
}
AZIONI['form-modulo'] = b => { const p = S.dati.partite.find(x => x.id === b.dataset.par); salvaFormazione(p, formazione(p), b.dataset.v); render(); };
AZIONI['form-tocca'] = b => {
  const p = S.dati.partite.find(x => x.id === b.dataset.par), id = b.dataset.pg;
  const s = S.ui.formSel;
  if (!s || s.par !== p.id) { S.ui.formSel = { par: p.id, pg: id }; render(); return; }
  S.ui.formSel = null;
  if (s.pg === id) { render(); return; }
  const f = formazione(p), a = p.giocatori[s.pg], c = p.giocatori[id];
  const qa = f.posti.find(q => q.t?.id === s.pg), qc = f.posti.find(q => q.t?.id === id);
  if (qa && qc) { const t = qa.t; qa.t = qc.t; qc.t = t; }
  else if ((qa || qc) && Object.values(p.giocatori).some(x => +x.min > 0)) {
    avviso('Partita già giocata con i minuti segnati: per cambiare chi era titolare modifica i numeri nei convocati.', 5000); render(); return;
  }
  else if (qa || qc) {          // uno in campo e uno in panchina: si scambiano posto e numero
    const q = qa || qc, entra = qa ? id : s.pg, esce = qa ? s.pg : id;
    const nE = p.giocatori[entra].n; p.giocatori[entra].n = p.giocatori[esce].n; p.giocatori[esce].n = nE;
    q.t = { id: entra, x: p.giocatori[entra], g: giocatore(entra) };
  } else { const n = a.n; a.n = c.n; c.n = n; }     // due in panchina: si scambiano i numeri
  salvaFormazione(p, f); render();
};
AZIONI['form-pdf'] = b => {
  const p = S.dati.partite.find(x => x.id === b.dataset.id);
  consegna(pdfFormazione(p), `Formazione ${p.casa ? 'AVB - ' + p.avversario : p.avversario + ' - AVB'} ${p.data}.pdf`, b.dataset.condividi);
};
function pdfFormazione(p) {
  const f = formazione(p), doc = nuovoPdf('portrait');
  const titolo = p.casa ? `AVB - ${p.avversario}` : `${p.avversario} - AVB`;
  intestazionePdf(doc, `Formazione · ${titolo}`, `${dataLunga(p.data)} · ${TIPI[p.tipo] || ''} · modulo ${f.modulo}`);
  const X = 35, Y = 27, W = 140, H = 178, px = v => X + v / 100 * W, py = v => Y + v / 100 * H;
  for (let i = 0; i < 8; i++) { doc.setFillColor(...(i % 2 ? [42, 127, 80] : [46, 139, 87])); doc.rect(X, Y + i * H / 8, W, H / 8, 'F'); }
  doc.setDrawColor(255); doc.setLineWidth(0.6); doc.rect(X, Y, W, H);
  doc.line(X, Y + H / 2, X + W, Y + H / 2); doc.circle(X + W / 2, Y + H / 2, 15);
  doc.rect(X + W * 0.29, Y, W * 0.42, H * 0.14); doc.rect(X + W * 0.29, Y + H * 0.86, W * 0.42, H * 0.14);
  for (const q of f.posti) {
    if (!q.t) continue;
    const cx = px(q.x), cy = py(q.y);
    doc.setFillColor(...(q.i === 0 ? [245, 197, 66] : [255, 255, 255])); doc.setDrawColor(...(q.i === 0 ? [255, 255, 255] : [245, 197, 66])); doc.setLineWidth(0.9);
    doc.circle(cx, cy, 5.2, 'FD');
    doc.setTextColor(...VERDE); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(String(q.t.x.n), cx, cy + 1.4, { align: 'center' });
    doc.setTextColor(255); doc.setFontSize(7.6);
    doc.text(doc.splitTextToSize(q.t.g.nome, 34), cx, cy + 9, { align: 'center' });
  }
  let y = Y + H + 9;
  doc.setTextColor(...VERDE); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Panchina', 12, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(30);
  const pan = f.panchina.map(t => `${t.x.n}  ${t.g.nome}`);
  pan.forEach((t, i) => doc.text(t, 12 + (i % 3) * 64, y + 6 + Math.floor(i / 3) * 5.5));
  y += 6 + Math.ceil(pan.length / 3) * 5.5 + 3;
  const avvisi = [];
  for (const t of [...f.posti.map(q => q.t).filter(Boolean), ...f.panchina]) segniGiocatore(t.g, p).forEach(s => avvisi.push(`${t.g.nome} ${s.t}`));
  if (avvisi.length && y < 285) { doc.setFontSize(8.5); doc.setTextColor(170, 40, 30); doc.text(doc.splitTextToSize('Attenzione: ' + avvisi.join(' · '), 186), 12, y); }
  piePdf(doc); return doc;
}

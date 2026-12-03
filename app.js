/* Mein Ausbildungsplatz – alles bleibt auf dem Gerät (localStorage + IndexedDB). */
'use strict';

const BERUFE = [
  'Kaufmann/-frau für Büromanagement',
  'Verwaltungsfachangestellte/r',
  'Industriekaufmann/-frau',
  'Kaufmann/-frau für Groß- und Außenhandelsmanagement',
  'Steuerfachangestellte/r',
  'Rechtsanwaltsfachangestellte/r',
  'Notarfachangestellte/r',
  'Kaufmann/-frau im Gesundheitswesen',
  'Immobilienkaufmann/-frau',
  'Personaldienstleistungskaufmann/-frau',
  'Sozialversicherungsfachangestellte/r',
  'Bankkaufmann/-frau',
  'Kaufmann/-frau für Versicherungen und Finanzanlagen',
  'Kaufmann/-frau für Dialogmarketing',
  'Speditionskaufmann/-frau',
  'Automobilkaufmann/-frau',
  'Justizfachangestellte/r',
  'Kaufmann/-frau für IT-System-Management',
];

const STATUS = {
  gemerkt:  { label: 'Gemerkt',        cls: 'st-gemerkt' },
  beworben: { label: 'Beworben, warte', cls: 'st-beworben' },
  gespraech:{ label: 'Einladung!',     cls: 'st-gespraech' },
  zusage:   { label: 'Zusage 🎉',      cls: 'st-zusage' },
  absage:   { label: 'Absage',         cls: 'st-absage' },
};

/* ---------- Speicher ---------- */
const LS_KEY = 'af-state-v1';
const state = Object.assign({
  rated: {},        // jobId -> 'plus' | 'minus'
  apps: {},         // jobId -> { status, date, note, letter, job }
  manual: [],       // selbst eingetragene Stellen
  settings: { name: '', ort: 'Korschenbroich', umkreis: 25, geminiKey: '' },
  letterTemplate: '',
  filter: 'alle',
}, JSON.parse(localStorage.getItem(LS_KEY) || '{}'));
const save = () => localStorage.setItem(LS_KEY, JSON.stringify(state));

let jobs = [];        // aus jobs.json
let meta = {};

/* IndexedDB für Dateien */
const DB = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('af-docs', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('docs', mode);
      const out = fn(t.objectStore('docs'));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    all: () => tx('readonly', s => s.getAll()),
    put: doc => tx('readwrite', s => s.put(doc)),
    del: id => tx('readwrite', s => s.delete(id)),
  };
})();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- Helfer ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (typeof u === 'string' && /^https:\/\//.test(u)) ? u : '';
const fmtDate = d => d ? new Date(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const today = () => new Date().toISOString().slice(0, 10);
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
function daysAgo(iso) {
  if (!iso) return '';
  const d = Math.floor((Date.now() - new Date(iso)) / 864e5);
  return d <= 0 ? 'heute' : d === 1 ? 'gestern' : `vor ${d} Tagen`;
}
function avatar(name) {
  const n = String(name || '?').replace(/^(die|der|das)\s+/i, '').trim();
  let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `<div class="avatar" style="--h:${h}">${esc(n.charAt(0).toUpperCase() || '?')}</div>`;
}
const allJobs = () => [...jobs, ...state.manual];
const findJob = id => allJobs().find(j => j.id === id) || state.apps[id]?.job;

/* ---------- Stellen laden ---------- */
async function loadJobs() {
  let data = null;
  try {
    const r = await fetch('jobs.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    data = await r.json();
    // Kopie für offline in den großen Speicher (localStorage ist auf dem iPhone zu klein)
    try { const c = await caches.open('af-jobs'); await c.put('jobs-last', new Response(JSON.stringify(data))); } catch {}
    try { localStorage.removeItem('af-jobs-cache'); } catch {}
  } catch (e) {
    try { const c = await caches.open('af-jobs'); const m = await c.match('jobs-last'); if (m) data = await m.json(); } catch {}
    if (!data) { try { data = JSON.parse(localStorage.getItem('af-jobs-cache') || 'null'); } catch {} }
    if (data) toast('Kein Netz: zeige die zuletzt geladenen Stellen', 3500);
    else toast('Stellen konnten nicht geladen werden. Tippe oben auf das Rad zum Neu laden.', 5000);
  }
  data = data || {};
  jobs = (data.jobs || []).map(j => ({ source: 'Arbeitsagentur', ...j }));
  meta = data;
  const when = meta.updatedAt ? `Gesucht am ${fmtDate(meta.updatedAt)}, ${new Date(meta.updatedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : 'Noch keine Morgensuche gelaufen';
  $('#updated').textContent = when + (meta.ort ? ` · rund um ${state.settings.ort || meta.ort}, ${Math.min(+state.settings.umkreis || 25, meta.umkreis || 50)} km` : '');
  renderAll();
}

/* ---------- Ansicht: Neu ---------- */
function renderNeu() {
  const q = $('#search').value.trim().toLowerCase();
  const nf = state.neuFilter || 'alle';
  const km = +state.settings.umkreis || 25;
  const J = jobs.filter(j => j.entfernung == null || j.entfernung <= km);
  const newestDay = meta.updatedAt ? meta.updatedAt.slice(0, 10) : '';
  const isNewJob = j => j.firstSeen && newestDay && j.firstSeen >= newestDay;
  const unrated = J.filter(j => !state.rated[j.id]);
  const gone = J.filter(j => state.rated[j.id] === 'minus');
  const merk = Object.keys(state.apps).length;
  $('#neu-filter').innerHTML = [
    ['alle', `Alle<span class="cnt">${unrated.length}</span>`],
    ['neu', `<span class="dotn"></span>Neu<span class="cnt">${unrated.filter(isNewJob).length}</span>`],
    ['merken', `Gemerkt<span class="cnt">${merk}</span>`],
    ['weg', `Weggeklickt<span class="cnt">${gone.length}</span>`],
  ].map(([k, l]) => `<button class="chip ${nf === k ? 'active' : ''}" data-nf="${k}">${l}</button>`).join('');
  const base = nf === 'weg' ? gone : nf === 'neu' ? unrated.filter(isNewJob) : unrated;
  const open = base
    .filter(j => !q || [j.titel, j.beruf, j.arbeitgeber, j.ort].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.firstSeen || '').localeCompare(a.firstSeen || '') || (a.entfernung ?? 999) - (b.entfernung ?? 999));
  const newest = meta.updatedAt ? meta.updatedAt.slice(0, 10) : '';
  const badge = $('#badge-neu');
  const cnt = J.filter(j => !state.rated[j.id]).length;
  badge.hidden = !cnt; badge.textContent = cnt > 99 ? '99+' : cnt;
  const newCnt = J.filter(j => !state.rated[j.id] && j.firstSeen && newest && j.firstSeen >= newest).length;
  $('#hero-num').textContent = newCnt || cnt;
  $('#hero-label').textContent = newCnt ? (newCnt === 1 ? 'neue Stelle heute' : 'neue Stellen heute') : (cnt === 1 ? 'Stelle wartet auf dich' : 'Stellen warten auf dich');

  const box = $('#list-neu');
  if (!open.length && nf === 'weg') { box.innerHTML = `<div class="empty"><span class="big">🗂️</span><b>Nichts weggeklickt</b>Hier landen Stellen, bei denen du auf − tippst. Du kannst sie jederzeit zurückholen.</div>`; return; }
  if (!open.length && nf === 'neu') { box.innerHTML = `<div class="empty"><span class="big">✨</span><b>Heute nichts Neues</b>Die Suche läuft dreimal am Tag. Schau später noch mal rein.</div>`; return; }
  if (!open.length) {
    box.innerHTML = jobs.length
      ? `<div class="empty"><span class="big">🎉</span><b>Alles angeschaut!</b>Morgen früh kommen neue Stellen. Deine gemerkten findest du unter „Meine“.</div>`
      : `<div class="empty"><span class="big">☕️</span><b>Gleich geht’s los</b>Die erste Suche läuft gerade. Danach kommen jeden Morgen frische Stellen.</div>`;
    return;
  }
  box.innerHTML = open.map(j => {
    const isNew = j.firstSeen && newest && j.firstSeen >= newest;
    return `<article class="job ${isNew ? 'is-new' : ''}" data-id="${esc(j.id)}">
      <div class="job-head">${avatar(j.arbeitgeber)}<div class="job-text">
      ${isNew ? '<span class="new-tag">NEU</span>' : ''}
      <p class="job-title">${esc(j.titel)}</p>
      <p class="job-firm">${esc(j.arbeitgeber)}</p>
      </div></div>
      <p class="job-meta">
        <span>📍 ${esc(j.ort || '')}${j.entfernung != null ? ` (${esc(j.entfernung)} km)` : ''}</span>
        ${j.eintritt ? `<span>Start ${esc(fmtDate(j.eintritt))}</span>` : ''}
        ${j.veroeffentlicht && Date.now() - new Date(j.veroeffentlicht) < 60 * 864e5 ? `<span>online ${esc(daysAgo(j.veroeffentlicht))}</span>` : ''}
        ${j.source ? `<span>via ${esc(j.source)}</span>` : ''}
      </p>
      ${nf === 'weg' ? `<div class="job-actions restore-bar">
        <button class="btn light" data-act="details">Ansehen</button>
        <button class="btn tinted" data-act="restore">↩︎ Zurückholen</button>
      </div>` : `<div class="job-actions">
        <button class="round minus" data-act="minus" aria-label="Passt nicht">−</button>
        <button class="btn light" data-act="details">Ansehen</button>
        <span class="spacer"></span>
        <button class="round plus" data-act="plus" aria-label="Gefällt mir">+</button>
      </div>`}
    </article>`;
  }).join('');
}

function unmerk(id) {
  const a = state.apps[id];
  if (a && a.status !== 'gemerkt' && !confirm('Diese Bewerbung wirklich aus „Meine“ nehmen?')) return;
  delete state.apps[id]; delete state.rated[id]; save(); renderAll();
  toast('Nicht mehr gemerkt. Die Stelle ist wieder unter „Stellen“.', 3000);
}
function telLink(t) { return 'tel:' + String(t).replace(/[^\d+]/g, ''); }
function contactHtml(j) {
  if (!j.kontakt && !j.telefon) return '';
  return `<p class="contact-line">👤 ${j.kontakt ? esc(j.kontakt) : 'Ansprechpartner'}${j.telefon ? ` · <a href="${esc(telLink(j.telefon))}">📞 ${esc(j.telefon)}</a>` : ''}</p>`;
}
function rate(id, val, el) {
  state.rated[id] = val;
  if (val === 'plus' && !state.apps[id]) {
    state.apps[id] = { status: 'gemerkt', date: today(), note: '', letter: '', job: findJob(id) };
  }
  save();
  if (el) {
    el.classList.add(val === 'plus' ? 'leaving-plus' : 'leaving-minus');
    setTimeout(renderAll, 220);
  } else renderAll();
  toast(val === 'plus' ? 'Gemerkt! Du findest sie unter „Meine“.' : 'Weggeklickt. Unter „Weggeklickt“ kannst du sie zurückholen.', 3000);
}

/* ---------- Ansicht: Meine ---------- */
function renderMeine() {
  const entries = Object.entries(state.apps).map(([id, a]) => ({ id, ...a, job: findJob(id) || a.job || {} }));
  const count = s => entries.filter(e => e.status === s).length;
  $('#stats').innerHTML = [
    ['gemerkt', 'Gemerkt'], ['beworben', 'Warte'], ['gespraech', 'Einladung'], ['zusage', 'Zusage'],
  ].map(([k, l]) => `<div class="stat"><b>${count(k)}</b><span>${l}</span></div>`).join('');

  const filters = [['alle', 'Alle'], ...Object.entries(STATUS).map(([k, v]) => [k, v.label])];
  $('#status-filter').innerHTML = filters.map(([k, l]) =>
    `<button class="chip ${state.filter === k ? 'active' : ''}" data-filter="${k}">${esc(l)}</button>`).join('');

  const order = { gespraech: 0, zusage: 1, beworben: 2, gemerkt: 3, absage: 4 };
  const list = entries.filter(e => state.filter === 'alle' || e.status === state.filter)
    .sort((a, b) => order[a.status] - order[b.status] || (b.date || '').localeCompare(a.date || ''));
  const box = $('#list-meine');
  if (!list.length) {
    box.innerHTML = `<div class="empty"><span class="big">💚</span><b>Noch nichts gemerkt</b>Tippe bei „Stellen“ auf das grüne +. Dann landet die Stelle hier und du kannst dich mit einem Tipp bewerben.</div>`;
    return;
  }
  box.innerHTML = list.map(e => {
    const st = STATUS[e.status] || STATUS.gemerkt;
    const waitDays = e.status === 'beworben' && e.date ? Math.floor((Date.now() - new Date(e.date)) / 864e5) : 0;
    return `<article class="job" data-id="${esc(e.id)}">
      <div class="job-head">${avatar(e.job.arbeitgeber)}<div class="job-text">
      <span class="status-pill ${st.cls}">${esc(st.label)}</span>
      <p class="job-title" style="margin-top:6px">${esc(e.job.titel)}</p>
      <p class="job-firm">${esc(e.job.arbeitgeber)}</p>
      </div></div>
      <p class="job-meta"><span>📍 ${esc(e.job.ort || '')}</span>
        ${e.status === 'beworben' ? `<span>beworben am ${esc(fmtDate(e.date))}</span>` : ''}
        ${waitDays >= 14 ? `<span style="color:var(--orange)">⏰ seit ${waitDays} Tagen keine Antwort, mal nachfragen?</span>` : ''}
      </p>
      <div class="job-actions">
        ${e.status === 'gemerkt'
          ? `<button class="btn accent" data-act="apply">Bewerbung fertig machen</button>
             <button class="btn light" data-act="unmerk" aria-label="Nicht mehr merken">☆ Entmerken</button>`
          : `<button class="btn ghost" data-act="status">Status ändern</button>`}
        ${waitDays >= 14 ? `<button class="btn tinted" data-act="followup">Nachfragen</button>` : ''}
        ${e.status === 'gespraech' ? `<button class="btn tinted" data-act="practice">🎤 Üben</button>` : ''}
        <span class="spacer"></span>
        <button class="btn light" data-act="details">Ansehen</button>
      </div>
    </article>`;
  }).join('');
}

/* ---------- Sheet (Details, Status, Bewerbung) ---------- */
function openSheet(html) {
  $('#sheet-body').innerHTML = html;
  $('#sheet').style.transform = ''; $('#sheet').scrollTop = 0;
  $('#sheet').hidden = false; $('#sheet-backdrop').hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeSheet() {
  $('#sheet').style.transform = '';
  $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true;
  document.body.style.overflow = '';
}
$('#sheet-backdrop').addEventListener('click', closeSheet);
$('#sheet-close').addEventListener('click', closeSheet);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
(() => {
  // Runterwischen zum Schließen: am Griff immer, sonst nur ganz oben im Fenster
  const sh = $('#sheet'); let y0 = null, dy = 0;
  sh.addEventListener('touchstart', e => {
    const onTop = e.target.closest('#sheet-top');
    if (!onTop && (sh.scrollTop > 0 || e.target.closest('textarea, input, select'))) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  sh.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0 && (sh.scrollTop <= 0 || e.target.closest('#sheet-top'))) {
      e.preventDefault(); sh.classList.add('dragging'); sh.style.transform = `translateY(${dy}px)`;
    } else if (dy < 0) { y0 = null; sh.classList.remove('dragging'); sh.style.transform = ''; }
  }, { passive: false });
  sh.addEventListener('touchend', () => {
    if (y0 == null) return;
    sh.classList.remove('dragging');
    if (dy > 90) { sh.style.transform = 'translateY(100%)'; setTimeout(closeSheet, 200); }
    else sh.style.transform = '';
    y0 = null; dy = 0;
  });
})();
// Kein Reinzoomen mit zwei Fingern (iPhone ignoriert sonst die Einstellung)
['gesturestart', 'gesturechange'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
let lastTap = 0;
document.addEventListener('touchend', e => {
  const now = Date.now();
  if (now - lastTap < 300 && !e.target.closest('input, textarea, select')) e.preventDefault();
  lastTap = now;
}, { passive: false });

function showDetails(id) {
  const j = findJob(id); if (!j) return;
  const app = state.apps[id];
  const link = safeUrl(j.link);
  openSheet(`
    <h2>${esc(j.titel)}</h2>
    <p class="job-firm" style="margin-top:6px"><b>${esc(j.arbeitgeber)}</b></p>
    <p class="job-meta">
      <span>📍 ${esc([j.plz, j.ort].filter(Boolean).join(' '))}${j.entfernung != null ? ` · ${esc(j.entfernung)} km entfernt` : ''}</span>
      ${j.beruf ? `<span>🎓 ${esc(j.beruf)}</span>` : ''}
      ${j.eintritt ? `<span>Start ${esc(fmtDate(j.eintritt))}</span>` : ''}
      ${j.source ? `<span>Quelle: ${esc(j.source)}</span>` : ''}
    </p>
    ${j.beschreibung ? `<p style="white-space:pre-line">${esc(j.beschreibung)}</p>` : ''}
    ${j.email ? `<p>✉️ Bewerbung an: <b>${esc(j.email)}</b></p>` : ''}
    ${contactHtml(j)}
    <div class="row">
      ${link ? `<a class="btn ghost" href="${esc(link)}" target="_blank" rel="noopener">Anzeige öffnen ↗</a>` : ''}
    </div>
    <p class="muted small">In der Anzeige steht, wie sich die Firma die Bewerbung wünscht (E-Mail oder Online-Formular) und an wen sie geht.</p>
    <div class="row">
      ${app ? `<button class="btn accent" data-sheet="apply" data-id="${esc(id)}">${app.status === 'gemerkt' ? 'Bewerbung fertig machen' : 'Bewerbung ansehen'}</button>
               <button class="btn ghost" data-sheet="status" data-id="${esc(id)}">Status</button>`
            : `<button class="btn light" data-sheet="minus" data-id="${esc(id)}">− Passt nicht</button>
               <button class="btn" data-sheet="plus" data-id="${esc(id)}">+ Merken</button>`}
    </div>
    ${app ? (app.status === 'gemerkt'
      ? `<button class="btn light wide" data-sheet="unmerk" data-id="${esc(id)}">☆ Nicht mehr merken</button>`
      : `<button class="btn light wide" data-sheet="remove" data-id="${esc(id)}">Aus „Meine“ entfernen</button>`) : ''}
  `);
}

function showStatus(id) {
  const a = state.apps[id]; const j = findJob(id) || a.job;
  openSheet(`
    <h2>Wie ist der Stand?</h2>
    <p class="muted">${esc(j.titel)} · ${esc(j.arbeitgeber)}</p>
    <div class="status-grid">
      ${Object.entries(STATUS).map(([k, v]) =>
        `<button class="${v.cls} ${a.status === k ? 'active' : ''}" data-sheet="set-status" data-status="${k}" data-id="${esc(id)}">${esc(v.label)}</button>`).join('')}
    </div>
    ${a.status === 'gespraech' || a.termin ? `
    <div class="group pad">
      <h3>📅 Termin fürs Gespräch</h3>
      <label class="field">Datum<input id="t-datum" type="date" value="${esc(a.termin?.datum || '')}"></label>
      <label class="field">Uhrzeit<input id="t-zeit" type="time" value="${esc(a.termin?.zeit || '')}"></label>
      <label class="field">Ort<input id="t-ort" value="${esc(a.termin?.ort || [j.plz, j.ort].filter(Boolean).join(' '))}"></label>
      <button class="btn green wide" data-sheet="calendar" data-id="${esc(id)}">In meinen Kalender eintragen</button>
    </div>` : ''}
    <div class="group pad">
      <h3>✉️ Antwort bekommen?</h3>
      <p class="footnote" style="margin:4px 0 8px">Kopier die Antwort-Mail hier rein oder lade einen Screenshot hoch. Die KI stellt den Stand um und trägt einen Termin ein.</p>
      <textarea id="answer-text" rows="4" placeholder="Antwort der Firma hier einfügen …"></textarea>
      <div class="row">
        <label class="btn light">📷 Screenshot<input type="file" id="answer-img" accept="image/*" hidden></label>
        <button class="btn tinted" data-sheet="answer" data-id="${esc(id)}">✨ Auswerten</button>
      </div>
    </div>
    <label class="field">Notiz (z. B. Ansprechpartner)
      <textarea id="app-note" rows="3">${esc(a.note || '')}</textarea>
    </label>
    <button class="btn wide" data-sheet="save-note" data-id="${esc(id)}">Speichern</button>
  `);
  $('#answer-img').addEventListener('change', e => { const f = e.target.files[0]; if (f) readAnswer(id, null, f); });
}

/* Antwort der Firma von der KI lesen lassen */
async function readAnswer(id, text, img) {
  const a = state.apps[id]; const j = findJob(id) || a.job;
  if (!state.settings.geminiKey) return noAiSheet();
  if (!text && !img) return toast('Bitte erst die Antwort einfügen');
  toast('Die KI liest die Antwort …');
  try {
    const parts = [];
    if (img) parts.push({ inline_data: { mime_type: img.type || 'image/png', data: await blobToBase64(img) } });
    parts.push({ text: `Das ist die Antwort einer Firma (${j.arbeitgeber}) auf eine Bewerbung um einen Ausbildungsplatz. ${text ? 'Text: «' + text.slice(0, 4000) + '»' : 'Siehe Bild.'}
Heute ist ${today()}. Antworte als JSON:
{"status": "gespraech" (Einladung zu Gespräch, Test oder Probearbeiten) | "zusage" | "absage" | "beworben" (nur Eingangsbestätigung oder Rückfrage),
 "datum": "JJJJ-MM-TT oder leer", "zeit": "HH:MM oder leer", "ort": "Adresse oder leer",
 "kurz": "ein freundlicher Satz auf Deutsch, was in der Mail steht und was sie jetzt tun sollte"}` });
    const r = await gemini(parts, { json: true, temperature: 0 });
    if (STATUS[r.status]) a.status = r.status;
    if (r.datum) a.termin = { datum: r.datum, zeit: r.zeit || '', ort: r.ort || '' };
    a.note = [a.note, r.kurz].filter(Boolean).join('\n'); save(); renderAll(); showStatus(id);
    toast(r.kurz || 'Ausgewertet ✓', 6000);
  } catch (e) { toast('KI hat nicht geklappt: ' + e.message, 5000); }
}

/* Termin als Kalender-Datei: iPhone fragt dann "Zum Kalender hinzufügen" */
function calendarFile(id) {
  const a = state.apps[id]; const j = findJob(id) || a.job;
  const d = $('#t-datum').value, t = $('#t-zeit').value || '09:00', ort = $('#t-ort').value.trim();
  if (!d) return toast('Bitte erst das Datum eintragen');
  a.termin = { datum: d, zeit: $('#t-zeit').value, ort }; save();
  const start = new Date(`${d}T${t}:00`); const end = new Date(start.getTime() + 60 * 60000);
  const f = x => x.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const escI = x => String(x).replace(/[,;\\]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ausbildungsplatz-Suche//DE', 'BEGIN:VEVENT',
    'UID:' + id + '-' + Date.now() + '@ausbildung', 'DTSTAMP:' + f(new Date()), 'DTSTART:' + f(start), 'DTEND:' + f(end),
    'SUMMARY:' + escI('Vorstellungsgespräch ' + (j.arbeitgeber || '')), 'LOCATION:' + escI(ort),
    'DESCRIPTION:' + escI('Ausbildung: ' + berufName(j) + (j.link ? '\n' + j.link : '')),
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Morgen ist dein Vorstellungsgespräch', 'END:VALARM',
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:In 2 Stunden: Vorstellungsgespräch', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar' });
  const file = new File([blob], 'Vorstellungsgespraech.ics', { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
  else { location.href = URL.createObjectURL(blob); }
  toast('Termin wird an deinen Kalender übergeben 📅', 4000);
}

/* ---------- Bewerbung fertig machen ---------- */
function berufName(j) {
  const t = (j.titel || j.beruf || '')
    .replace(/\(.*?\)/g, ' ').replace(/\b20\d\d(\/\d+)?\b/g, ' ')
    .replace(/^\s*(Ausbildung|Azubi|Auszubildende[rn]?)\s*(zum|zur|als|im|in der|-|:)?\s*/i, '')
    .replace(/\s*(Ausbildung|Ausbildungsplatz|Ausbildungsstelle)\s*$/i, '')
    .replace(/\s+/g, ' ').replace(/[\s,\-–]+$/, '').trim();
  return weiblich(t || (j.beruf || ''));
}
// Maya bewirbt sich als Frau: Berufsnamen in die weibliche Form bringen
function weiblich(t) {
  return t.replace(/Kaufmann\s*\/\s*-?\s*frau|Kaufmann\s*\/\s*Kauffrau|Kaufleute|Kaufmann/g, 'Kauffrau')
    .replace(/(angestellte)\s*\/\s*-?r\b|(angestellte)r\b/g, '$1$2')
    .replace(/\s*-\s*(Büromanagement)/, ' für $1').replace(/\s+/g, ' ').trim();
}
const findEmail = t => ((t || '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/i) || [''])[0];
function fillTemplate(tpl, j) {
  return (tpl || '')
    .replace(/\[Firma\]/gi, j.arbeitgeber || '')
    .replace(/\[Beruf\]/gi, berufName(j))
    .replace(/\[Ort\]/gi, j.ort || '')
    .replace(/\[Datum\]/gi, new Date().toLocaleDateString('de-DE'));
}

async function showApply(id) {
  const a = state.apps[id]; const j = findJob(id) || a.job;
  const docs = (await DB.all()).sort((x, y) => (x.order ?? 0) - (y.order ?? 0))
    .filter(d => d.kind !== 'anschreiben' && d.kind !== 'foto' && !d.replaced && !(d.generated && !state.cv?.done));
  const letter = a.letter || fillTemplate(state.letterTemplate, j);
  const hasKey = !!state.settings.geminiKey;
  const mailTo = a.email || j.email || findEmail(j.beschreibung);
  openSheet(`
    <h2>Bewerbung an ${esc(j.arbeitgeber)}</h2>
    <p class="muted">${esc(j.titel)}</p>

    <div class="step"><span class="step-num">1</span><h3>Anschreiben für diese Firma</h3></div>
    ${state.letterTemplate ? '' : `<p class="hint">Tipp: Lege unter „Unterlagen“ einmal dein Anschreiben ab. Dann steht es hier schon fertig drin.</p>`}
    <textarea id="apply-letter" rows="14">${esc(letter)}</textarea>
    <div class="row">
      ${hasKey ? `<button class="btn ghost" data-sheet="ai" data-id="${esc(id)}">✨ Nochmal neu schreiben</button>` : ''}
      <button class="btn light" data-sheet="reset-letter" data-id="${esc(id)}">Vorlage neu</button>
    </div>
    <p class="muted small">${hasKey ? 'Die KI mischt dein Anschreiben mit der Stelle, in deinem Stil, ohne etwas zu erfinden. Lies es einmal durch.' : 'Die KI ist noch nicht eingerichtet. Du kannst den Text hier selbst ändern.'}</p>

    <div class="step"><span class="step-num">2</span><h3>Mappe zusammenstellen</h3></div>
    ${docs.length ? `<p class="muted small">Das kommt in die PDF (in der richtigen Reihenfolge):</p>
      <ul class="doc-list">${docs.map(d => `<li><input type="checkbox" class="apply-doc" value="${esc(d.id)}" ${d.include !== false ? 'checked' : ''}>
        <span class="doc-name">${esc(d.titel || d.name)}<span class="doc-kind">${esc(kindLabel(d.kind))}</span></span></li>`).join('')}</ul>`
      : `<p class="hint">Noch keine Dateien. Lade unter „Unterlagen“ Lebenslauf und Zeugnisse hoch.</p>`}

    <div class="step"><span class="step-num">3</span><h3>Abschicken</h3></div>
    ${mailTo ? '' : `<div class="no-mail"><b>In dieser Anzeige steht keine E-Mail-Adresse.</b>
      Viele große Firmen wollen die Bewerbung über ihre eigene Seite. Öffne die Anzeige und tippe dort auf „Bewerben“. Deine fertige Mappe (PDF) lädst du dort hoch.
      ${contactHtml(j) ? `<br>Du kannst auch anrufen und fragen, wohin die Bewerbung soll:${contactHtml(j)}` : ''}
      ${safeUrl(j.link) ? `<a class="btn ghost wide" href="${esc(safeUrl(j.link))}" target="_blank" rel="noopener">Anzeige öffnen ↗</a>` : ''}
      <div class="footnote" style="margin:8px 0 0">Steht dort doch eine E-Mail? Dann trag sie unten bei „An“ ein.</div></div>`}
    <p class="footnote" style="margin:0 0 6px">So kommt deine E-Mail bei der Firma an:</p>
    <div class="mail-preview">
      <div class="mail-row"><span>An:</span><input id="apply-email" type="email" inputmode="email" value="${esc(a.email || j.email || findEmail(j.beschreibung))}" placeholder="Hier E-Mail der Firma eintragen"></div>
      <div class="mail-row"><span>Betreff:</span><b>${esc(mailSubject(j))}</b></div>
      <textarea id="apply-mail" rows="8">${esc(a.mail || defaultMail(j))}</textarea>
      <div class="mail-attach">📎 ${esc(pdfName(j))}</div>
    </div>
    <button class="btn accent wide" data-sheet="build" data-id="${esc(id)}" id="btn-build">📎 Bewerbungsmappe erstellen und senden</button>
    <p class="muted small">${mailTo ? 'Danach öffnet sich das Teilen-Menü: „Mail“ antippen, ins Feld „An“ tippen und einfügen (die Adresse ist schon kopiert), senden.' : 'Danach öffnet sich das Teilen-Menü: „In Dateien sichern“ antippen. Dann kannst du die PDF auf der Seite der Firma hochladen.'} Du kannst das Fenster jederzeit mit ✕ oben rechts oder Runterwischen schließen, es bleibt alles gespeichert.</p>
    <button class="btn ghost wide" data-sheet="mark-sent" data-id="${esc(id)}">✓ Ich habe abgeschickt</button>
  `);
  $('#apply-letter').addEventListener('input', e => { a.letter = e.target.value; save(); });
  $('#apply-email').addEventListener('input', e => { a.email = e.target.value.trim(); save(); });
  $('#apply-mail').addEventListener('input', e => { a.mail = e.target.value; save(); });
  // KI passt das Anschreiben beim ersten Öffnen automatisch an diese Firma an
  if (hasKey && state.letterTemplate && !a.aiDone) runAI(id);
}

function mailSubject(j) {
  const n = (state.settings.name || '').trim();
  return `Bewerbung um einen Ausbildungsplatz als ${berufName(j)}${n ? ', ' + n : ''}`;
}
function pdfName(j) {
  const name = (state.settings.name || '').trim();
  const firm = (j.arbeitgeber || 'Firma').replace(/[^\wäöüÄÖÜß -]/g, '').trim().slice(0, 40);
  return `Bewerbung ${name ? name + ' - ' : ''}${firm}.pdf`.replace(/\s+/g, ' ');
}
function defaultMail(j) {
  return `Sehr geehrte Damen und Herren,

anbei sende ich Ihnen meine Bewerbung um einen Ausbildungsplatz als ${berufName(j)} bei ${j.arbeitgeber || 'Ihnen'}. Im Anhang finden Sie mein Anschreiben, meinen Lebenslauf und meine Zeugnisse.

Über eine Einladung zu einem Gespräch freue ich mich sehr.

Mit freundlichen Grüßen
${state.settings.name || ''}`.trim();
}
const kindLabel = k => ({ lebenslauf: 'Lebenslauf', zeugnis: 'Zeugnis', sonstiges: 'Sonstiges' }[k] || k);

function aiPrompt(j, letter) {
  return `Du hilfst einer jungen Frau bei der Bewerbung um einen Ausbildungsplatz.
Hier ist ihr bisheriges Anschreiben. Es zeigt ihren persönlichen Stil:

"""
${state.letterTemplate || letter}
"""

Passe das Anschreiben an diese Stelle an:
- Ausbildung: ${j.titel || j.beruf}
- Beruf: ${j.beruf || ''}
- Firma: ${j.arbeitgeber}
- Ort: ${j.ort || ''}
${j.beschreibung ? `- Aus der Stellenanzeige: ${j.beschreibung}\n` : ''}
Regeln:
- Behalte ihren Ton, ihre Wortwahl und Satzlänge. Es soll klingen wie sie selbst, nicht wie eine KI.
- Erfinde keine Fakten, Noten, Praktika oder Erfahrungen. Nutze nur, was im Anschreiben steht.
- Nenne Firma und Ausbildungsberuf richtig und erkläre kurz und ehrlich, warum genau diese Ausbildung passt.
- Maximal eine Seite. Keine Gedankenstriche.
- Das Anschreiben enthält nur den fertigen Brieftext, ohne Erklärungen.`;
}

/* Google-KI (Gemini). parts: [{text}] oder [{inline_data:{mime_type,data}}] */
async function gemini(parts, { json = false, temperature = 0.5 } = {}) {
  const key = state.settings.geminiKey;
  if (!key) throw new Error('KI ist noch nicht eingerichtet');
  // Bestes Modell zuerst; wenn es überlastet oder abgeschaltet ist, automatisch das nächste
  const MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-flash-lite-latest'];
  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature, ...(json ? { responseMimeType: 'application/json' } : {}) },
  });
  let data, lastErr;
  for (const m of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body,
    });
    data = await r.json().catch(() => ({}));
    if (r.ok) break;
    lastErr = data.error?.message || 'Fehler ' + r.status;
    if (![404, 429, 500, 503].includes(r.status) && !/no longer available|not found|demand|overloaded/i.test(lastErr)) throw new Error(lastErr);
    data = null;
  }
  if (!data) throw new Error('Die KI ist gerade überlastet. Bitte in ein paar Minuten nochmal versuchen.');
  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
  if (!text) throw new Error('Leere Antwort');
  return json ? JSON.parse(text) : text;
}
const blobToBase64 = blob => new Promise((res, rej) => {
  const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob);
});
function noAiSheet(backId) {
  openSheet(`<h2>KI noch nicht eingerichtet</h2>
    <p>Die KI wird einmal von Kimberly eingerichtet. Danach passt die App jedes Anschreiben von selbst an.</p>
    <p class="muted small">Bis dahin kannst du den Text auch selbst ändern.</p>
    ${backId ? `<button class="btn wide" data-sheet="apply" data-id="${esc(backId)}">Zurück</button>` : `<button class="btn wide" onclick="closeSheet()">OK</button>`}`);
}

async function runAI(id) {
  const a = state.apps[id]; const j = findJob(id) || a.job;
  if (!state.settings.geminiKey) { noAiSheet(id); return; }
  const btn = document.querySelector('[data-sheet="ai"]'); const ta = $('#apply-letter');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> KI schreibt dein Anschreiben …'; }
  if (ta) ta.style.opacity = .5;
  try {
    const out = await gemini([{ text: aiPrompt(j, ta ? ta.value : '') + `

Schreibe zusätzlich eine kurze, freundliche E-Mail (3 bis 5 Sätze) in ihrem Stil, mit der sie die Bewerbung als PDF im Anhang verschickt. Mit Anrede, Hinweis auf den Anhang und Grußformel mit ihrem Namen (aus dem Anschreiben).
Antworte als JSON: {"anschreiben": "...", "mail": "..."}` }], { json: true, temperature: 0.6 });
    const fix = t => String(t || '').replace(/\s*[–—]\s*/g, ', ').trim();
    const clean = fix(out.anschreiben);
    if (!clean) throw new Error('Leere Antwort');
    a.letter = clean; a.mail = fix(out.mail) || a.mail; a.aiDone = true; save();
    if (ta && document.body.contains(ta)) ta.value = clean;
    const mt = $('#apply-mail'); if (mt && document.body.contains(mt) && a.mail) mt.value = a.mail;
    toast('Fertig! Bitte einmal durchlesen.');
  } catch (e) {
    toast('KI hat nicht geklappt: ' + e.message, 5000);
  } finally {
    if (ta) ta.style.opacity = 1;
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = '✨ Nochmal neu schreiben'; }
  }
}

/* Nachfass-Mail nach 14 Tagen ohne Antwort */
async function showFollowup(id) {
  const a = state.apps[id]; const j = findJob(id) || a.job;
  const name = state.settings.name || '';
  const text = a.followup || `Sehr geehrte Damen und Herren,

am ${fmtDate(a.date)} habe ich mich bei Ihnen um einen Ausbildungsplatz als ${berufName(j)} beworben. Ich interessiere mich weiterhin sehr für die Ausbildung bei ${j.arbeitgeber} und wollte freundlich nachfragen, ob Sie meine Unterlagen erhalten haben und wie der aktuelle Stand ist.

Vielen Dank und freundliche Grüße
${name}`;
  openSheet(`<h2>Freundlich nachfragen</h2>
    <p class="muted">Nach 2 Wochen ohne Antwort ist das ganz normal und zeigt Interesse.</p>
    <label class="field">An<input id="fu-to" type="email" value="${esc(a.email || j.email || '')}" placeholder="bewerbung@firma.de"></label>
    <textarea id="fu-text" rows="10">${esc(text)}</textarea>
    <button class="btn wide" data-sheet="fu-send" data-id="${esc(id)}">✉️ In Mail öffnen und senden</button>`);
  if (!a.followup && state.settings.geminiKey) {
    try {
      const t = await gemini([{ text: `Schreibe eine kurze, höfliche Nachfrage-E-Mail (max. 5 Sätze) einer Bewerberin für einen Ausbildungsplatz als ${berufName(j)} bei ${j.arbeitgeber}. Beworben am ${fmtDate(a.date)}. Im Stil dieses Anschreibens:\n«${(state.letterTemplate || '').slice(0, 1500)}»\nKeine Gedankenstriche. Nur den E-Mail-Text mit Anrede und Gruß${name ? ' (Name: ' + name + ')' : ''}.` }], { temperature: 0.5 });
      a.followup = t.replace(/\s*[–—]\s*/g, ', '); save();
      const ta = $('#fu-text'); if (ta) ta.value = a.followup;
    } catch {}
  }
}

/* Vorstellungsgespräch üben */
async function showPractice(id) {
  const a = state.apps[id]; const j = findJob(id) || a.job;
  if (a.practice) return openSheet(`<h2>🎤 Gespräch üben</h2><p class="muted">${esc(j.arbeitgeber)}</p><div class="card" style="white-space:pre-line">${esc(a.practice)}</div>
    <p class="muted small">Tipp: Lies die Fragen und antworte laut, am besten mit jemandem zusammen.</p><button class="btn wide" onclick="closeSheet()">Fertig</button>`);
  if (!state.settings.geminiKey) return noAiSheet();
  openSheet(`<h2>🎤 Gespräch üben</h2><p class="upload-status"><span class="spinner dark"></span> Die KI bereitet typische Fragen vor …</p>`);
  try {
    a.practice = (await gemini([{ text: `Eine junge Frau hat ein Vorstellungsgespräch für eine Ausbildung als ${berufName(j)} bei ${j.arbeitgeber} in ${j.ort || ''}. ${j.beschreibung ? 'Aus der Anzeige: ' + j.beschreibung.slice(0, 800) : ''}
Ihr Anschreiben: «${(a.letter || state.letterTemplate || '').slice(0, 1500)}»
Schreibe auf Deutsch, einfach und ermutigend, ohne Gedankenstriche und ohne Markdown-Zeichen wie Sternchen:
1. Die 8 wahrscheinlichsten Fragen, jeweils mit einem kurzen Tipp, wie sie gut antwortet (passend zu ihrem Anschreiben, nichts erfinden).
2. 3 gute Fragen, die sie selbst stellen kann.
3. 3 kurze Tipps für den Tag (Kleidung, Pünktlichkeit, Unterlagen).` }], { temperature: 0.5 })).replace(/\s*[–—]\s*/g, ', ');
    save(); showPractice(id);
  } catch (e) { toast('KI hat nicht geklappt: ' + e.message, 5000); closeSheet(); }
}

/* PDF bauen */
function winAnsiSafe(s) {
  return s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...')
    .replace(/[^\x0A\x0D\x20-\x7E -ÿ„€]/g, '');
}
async function letterPdf(text) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const W = 595.28, H = 841.89, M = 70, size = 11, lh = 16, maxW = W - 2 * M;
  let page = pdf.addPage([W, H]); let y = H - M;
  for (const para of winAnsiSafe(text).split(/\r?\n/)) {
    const words = para.split(/ +/); let line = '';
    const flush = () => {
      if (y < M) { page = pdf.addPage([W, H]); y = H - M; }
      page.drawText(line, { x: M, y, size, font, color: rgb(0.1, 0.1, 0.1) }); y -= lh; line = '';
    };
    if (!para.trim()) { y -= lh; continue; }
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (font.widthOfTextAtSize(t, size) > maxW && line) { flush(); line = w; } else line = t;
    }
    if (line) flush();
  }
  return pdf;
}
async function buildPdf(id) {
  if (!window.PDFLib) { toast('PDF-Werkzeug lädt noch, bitte kurz warten (Internet nötig).'); return; }
  const a = state.apps[id]; const j = findJob(id) || a.job;
  const btn = $('#btn-build'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Mappe wird gebaut …';
  try {
    const { PDFDocument } = PDFLib;
    const out = await PDFDocument.create();
    const letter = $('#apply-letter').value.trim();
    if (letter) {
      const lp = await letterPdf(letter);
      (await out.copyPages(lp, lp.getPageIndices())).forEach(p => out.addPage(p));
    }
    const chosen = [...document.querySelectorAll('.apply-doc:checked')].map(c => c.value);
    const docs = (await DB.all()).filter(d => chosen.includes(d.id)).sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
    for (const d of docs) {
      if (d.generated && state.cv?.data) {
        const cvDoc = await cvPdf(state.cv.data, await currentPhoto(d.oldPhoto));
        (await out.copyPages(cvDoc, cvDoc.getPageIndices())).forEach(p => out.addPage(p));
        continue;
      }
      const bytes = await d.blob.arrayBuffer();
      if (d.type === 'application/pdf') {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach(p => out.addPage(p));
        if (d.kind === 'lebenslauf' && state.usePhoto) {
          const photo = (await DB.all()).find(x => x.kind === 'foto');
          if (photo) {
            const b = await findPhotoBox(d);
            if (b) {
              const pg = pages[0]; const { width: W, height: H } = pg.getSize();
              const x = b[1] / 1000 * W, w = (b[3] - b[1]) / 1000 * W, h = (b[2] - b[0]) / 1000 * H, y = H - b[2] / 1000 * H;
              const img = await out.embedJpg(await cropJpeg(photo.blob, w / h));
              pg.drawRectangle({ x: x - 1, y: y - 1, width: w + 2, height: h + 2, color: PDFLib.rgb(1, 1, 1) });
              pg.drawImage(img, { x, y, width: w, height: h });
            } else toast('Im Lebenslauf wurde kein Platz für ein Foto gefunden. Er bleibt wie er ist.', 5000);
          }
        }
      } else {
        const jpg = await toJpeg(d.blob);
        const img = await out.embedJpg(jpg);
        const W = 595.28, H = 841.89, M = 28;
        const s = Math.min((W - 2 * M) / img.width, (H - 2 * M) / img.height);
        const p = out.addPage([W, H]);
        p.drawImage(img, { x: (W - img.width * s) / 2, y: (H - img.height * s) / 2, width: img.width * s, height: img.height * s });
      }
    }
    if (!out.getPageCount()) { toast('Die Mappe ist leer. Anschreiben oder Dateien fehlen.'); return; }
    const name = (state.settings.name || '').trim();
    const firm = (j.arbeitgeber || 'Firma').replace(/[^\wäöüÄÖÜß -]/g, '').trim().slice(0, 40);
    const filename = `Bewerbung ${name ? name + ' - ' : ''}${firm}.pdf`.replace(/\s+/g, ' ');
    const blob = new Blob([await out.save()], { type: 'application/pdf' });
    const file = new File([blob], filename, { type: 'application/pdf' });
    const beruf = berufName(j);
    const mailText = ($('#apply-mail')?.value || '').trim() || defaultMail(j);
    const email = ($('#apply-email')?.value || '').trim();
    if (email) { try { await navigator.clipboard.writeText(email); } catch {} }
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: mailSubject(j), text: mailText });
        askSent(id);
      } catch (e) { if (e.name !== 'AbortError') downloadBlob(blob, filename); }
    } else {
      downloadBlob(blob, filename);
      try { await navigator.clipboard.writeText(mailText); } catch {}
      toast('PDF gespeichert. Ein kurzer Mail-Text ist kopiert.', 4000);
    }
  } catch (e) {
    console.error(e); toast('Da ging etwas schief: ' + e.message, 5000);
  } finally {
    btn.disabled = false; btn.textContent = '📎 Bewerbungsmappe erstellen und senden';
  }
}
function downloadBlob(blob, name) {
  const u = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: u, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 10000);
}
async function toJpeg(blob) {
  const bmp = await createImageBitmap(blob);
  const max = 2000, s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = bmp.width * s; c.height = bmp.height * s;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(b => b.arrayBuffer().then(r), 'image/jpeg', 0.88));
}
function askSent(id) {
  openSheet(`<h2>Abgeschickt?</h2><p>Soll ich die Stelle auf „Beworben, warte“ setzen?</p>
    <div class="row"><button class="btn light" data-sheet="apply" data-id="${esc(id)}">Noch nicht</button>
    <button class="btn" data-sheet="mark-sent" data-id="${esc(id)}">Ja, beworben ✓</button></div>`);
}

/* ---------- Selbst eingetragene Stelle ---------- */
function showAddJob() {
  openSheet(`
    <h2>Stelle eintragen</h2>
    <p class="muted">Für Stellen von Indeed, StepStone, Instagram, Aushang …</p>
    <label class="field">Ausbildung als *<input id="m-titel" placeholder="z. B. Kauffrau für Büromanagement"></label>
    <label class="field">Firma *<input id="m-firma"></label>
    <label class="field">Ort<input id="m-ort"></label>
    <label class="field">Link zur Anzeige<input id="m-link" type="url" placeholder="https://…"></label>
    <label class="field">E-Mail für die Bewerbung<input id="m-email" type="email" inputmode="email"></label>
    <label class="field">Was in der Anzeige steht (hilft der KI, einfach reinkopieren)<textarea id="m-text" rows="4"></textarea></label>
    <button class="btn wide" data-sheet="save-manual">Speichern</button>
  `);
}

/* ---------- Unterlagen ---------- */
const KINDS = { lebenslauf: 'Lebenslauf', anschreiben: 'Anschreiben', zeugnis: 'Zeugnis', bescheinigung: 'Praktikum / Bescheinigung', foto: 'Bewerbungsfoto', sonstiges: 'Sonstiges' };
const KIND_RANK = { lebenslauf: 0, zeugnis: 1, bescheinigung: 2, sonstiges: 3, anschreiben: 4, foto: 5 };

async function renderDocs() {
  $('#letter-template').value = state.letterTemplate;
  const all = (await DB.all()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const docs = all.filter(d => d.kind !== 'anschreiben' && d.kind !== 'foto' && !d.replaced && !(d.generated && !state.cv?.done));
  const letterDoc = all.filter(d => d.kind === 'anschreiben').pop();
  const hasLetter = !!state.letterTemplate.trim();
  $('#letter-status').innerHTML = hasLetter
    ? `<b>✓ Dein Anschreiben ist gespeichert${letterDoc ? ` (${esc(letterDoc.titel || letterDoc.name)})` : ''}.</b><br>Bei jeder Bewerbung schreibt die KI daraus automatisch ein passendes Anschreiben für die Firma und legt es als erste Seite in deine Mappe. Du musst nichts kopieren.`
    : 'Lade einmal dein Anschreiben hoch (PDF, Word oder Foto). Die KI passt es dann bei jeder Bewerbung automatisch an die Firma an.';
  $('#letter-upload-label').textContent = hasLetter ? '📄 Anderes Anschreiben hochladen' : '📄 Anschreiben hochladen';
  $('#doc-list').innerHTML = docs.length ? docs.map((d, i) => `
    <li data-id="${esc(d.id)}">
      <input type="checkbox" data-doc="include" ${d.include !== false ? 'checked' : ''} aria-label="In Mappe">
      <span class="doc-name">${esc(d.titel || d.name)}
        <select data-doc="kind" class="doc-kind-select">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${d.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      </span>
      <button data-doc="del" aria-label="Löschen">🗑</button>
    </li>`).join('') : '<li class="muted">Noch nichts hochgeladen.</li>';
  const cv = all.find(d => d.kind === 'lebenslauf');
  $('#cv-check').hidden = !cv;
  const done = !!state.cv?.done;
  $('#cv-done-row').hidden = !done;
  $('#cv-check-btn').hidden = done;
  $('#cv-status').innerHTML = done
    ? `<b>✓ Dein Lebenslauf ist fertig</b> (überarbeitet am ${esc(fmtDate(state.cv.date))}).<br>Er kommt automatisch in jede Mappe, immer mit deinem aktuellen Foto und dem Datum von heute. Bei jeder Bewerbung wird nur noch das Anschreiben angepasst.`
    : state.cv?.data ? '<b>Dein neuer Lebenslauf ist fast fertig.</b> Schau ihn dir einmal an und hak ihn ab.'
    : 'Die KI macht aus deinem Lebenslauf einen modernen, klaren Lebenslauf, den auch die Bewerbungs-Programme der Firmen gut lesen können. Sie erfindet nichts dazu. Das machst du nur einmal.';
  $('#cv-check-btn').textContent = state.cv?.data ? '✨ Entwurf ansehen' : '✨ Lebenslauf von der KI überarbeiten lassen';
  const photo = docs.find(d => d.kind === 'foto');
  const box = $('#photo-box');
  if (photo) {
    if (box.dataset.id !== photo.id) { box.dataset.id = photo.id; box.querySelector('img').src = URL.createObjectURL(photo.blob); }
    box.hidden = false;
    $('#photo-use').checked = !!state.usePhoto;
    $('#photo-note').textContent = state.photoCheck ? (state.photoCheck.ok ? '✓ Die KI findet das Foto passend.' : 'Die KI hat Tipps für ein besseres Foto.') : '';
  } else box.hidden = true;
}

function guessKind(name) {
  const n = name.toLowerCase();
  if (/lebenslauf|\bcv\b|vita|resume/.test(n)) return 'lebenslauf';
  if (/anschreiben|motivation|cover/.test(n)) return 'anschreiben';
  if (/zeugnis|abschluss|halbjahr|schulbericht/.test(n)) return 'zeugnis';
  if (/praktikum|bescheinigung|zertifikat|nachweis|teilnahme/.test(n)) return 'bescheinigung';
  return 'sonstiges';
}

// Die KI schaut sich jede Datei an und sagt, was es ist.
async function classifyWithAI(doc) {
  if (!state.settings.geminiKey || doc.size > 15e6) return null;
  const data = await blobToBase64(doc.blob);
  return gemini([
    { inline_data: { mime_type: doc.type || 'application/pdf', data } },
    { text: `Das ist eine Bewerbungsunterlage. Antworte nur als JSON:
{"art": "lebenslauf" | "anschreiben" | "zeugnis" | "bescheinigung" | "foto" (nur ein Porträtfoto einer Person) | "sonstiges",
 "titel": "kurzer deutscher Name, z. B. Zeugnis Klasse 10 Halbjahr",
 "datum": "JJJJ-MM-TT, das Datum des Dokuments, sonst leer",
 "text": "nur bei art=anschreiben: der komplette Text des Anschreibens. Ersetze den Firmennamen durch [Firma] und den Ausbildungsberuf durch [Beruf]. Sonst leer."}` },
  ], { json: true, temperature: 0.1 });
}

async function sortDocs() {
  const docs = await DB.all();
  docs.sort((a, b) => (KIND_RANK[a.kind] ?? 9) - (KIND_RANK[b.kind] ?? 9) || (b.datum || '').localeCompare(a.datum || ''));
  for (let i = 0; i < docs.length; i++) { docs[i].order = i; await DB.put(docs[i]); }
}

/* Word-Datei (.docx) ohne Zusatzprogramm lesen: ZIP öffnen, word/document.xml entpacken */
async function docxToText(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()); const dv = new DataView(buf.buffer);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('keine Word-Datei');
  let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const fnl = dv.getUint16(p + 28, true), exl = dv.getUint16(p + 30, true), cml = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + fnl));
    if (name === 'word/document.xml') {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      let data = buf.subarray(start, start + csize);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      const xml = new TextDecoder().decode(data);
      return xml.replace(/<w:tab\/>/g, ' ').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/\n{3,}/g, '\n\n').trim();
    }
    p += 46 + fnl + exl + cml;
  }
  throw new Error('Text nicht gefunden');
}
const isDocx = f => /\.docx$/i.test(f.name) || /wordprocessingml/.test(f.type);

async function setLetterFromText(text) {
  let t = text;
  if (state.settings.geminiKey) {
    try {
      t = await gemini([{ text: `Hier ist ein Bewerbungsanschreiben. Gib es fast unverändert zurück, nur: ersetze den Namen der Firma durch [Firma] und den Ausbildungsberuf durch [Beruf]. Keine Gedankenstriche. Nur den Text ausgeben.\n\n${text}` }], { temperature: 0.1 });
    } catch {}
  }
  state.letterTemplate = t.replace(/\s*[–—]\s*/g, ', '); save();
}

async function handleFiles(files, forceKind) {
  if (!files.length) return;
  const status = $('#upload-status');
  let done = 0;
  for (const f of files) {
    status.innerHTML = `<span class="spinner dark"></span> ${state.settings.geminiKey ? 'KI liest und sortiert' : 'Speichere'} ${++done} von ${files.length} …`;
    const doc = { id: crypto.randomUUID(), name: f.name, type: f.type, size: f.size, kind: forceKind || guessKind(f.name), blob: f, include: true, order: 999 };
    try {
      if (isDocx(f)) {
        const text = await docxToText(f);
        if (forceKind === 'anschreiben' || (/sehr geehrte|bewerbung um|hiermit bewerbe/i.test(text) && !/lebenslauf/i.test(text.slice(0, 200)))) {
          doc.kind = 'anschreiben';
          if (forceKind || !state.letterTemplate.trim()) { await setLetterFromText(text); toast('Dein Anschreiben ist jetzt die Vorlage ✓', 4000); }
        } else {
          toast('Word-Dateien kann die Mappe nicht einbauen. Bitte diese Datei als PDF speichern und neu hochladen.', 6000);
        }
        doc.include = false; doc.titel = KINDS[doc.kind] + ' (Word)';
      } else {
        const ai = await classifyWithAI(doc);
        if (ai) {
          if (KINDS[ai.art] && !forceKind) doc.kind = ai.art;
          if (ai.titel) doc.titel = String(ai.titel).slice(0, 80);
          if (ai.datum) doc.datum = String(ai.datum).slice(0, 10);
          if (doc.kind === 'anschreiben' && ai.text && (forceKind || !state.letterTemplate.trim())) {
            state.letterTemplate = String(ai.text).replace(/\s*[–—]\s*/g, ', '); save();
            toast('Dein Anschreiben ist jetzt die Vorlage ✓', 4000);
          }
        } else if (doc.kind === 'anschreiben') {
          toast('Gespeichert. Den Text aus PDF oder Foto liest die KI, sobald sie eingerichtet ist.', 6000);
        }
      }
    } catch (err) { console.warn(err); }
    // Ein hochgeladenes Anschreiben kommt nicht in die Mappe, die App schreibt ja für jede Firma ein neues
    if (doc.kind === 'anschreiben' || doc.kind === 'foto') doc.include = false;
    if (doc.kind === 'foto') await setPhoto(doc);
    await DB.put(doc);
  }
  await sortDocs();
  status.textContent = 'Fertig sortiert ✓ Reihenfolge in der Mappe: Anschreiben, Lebenslauf, Zeugnisse (neueste zuerst), Bescheinigungen.';
  renderDocs();
}
$('#upload-input').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; handleFiles(f); });
$('#letter-upload').addEventListener('change', e => {
  const f = [...e.target.files]; e.target.value = '';
  if (f.length && state.letterTemplate.trim() && !confirm('Dein bisheriges Anschreiben wird ersetzt. Okay?')) return;
  handleFiles(f, 'anschreiben');
});

async function normalizeOrder() {
  const docs = (await DB.all()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (let i = 0; i < docs.length; i++) if (docs[i].order !== i) { docs[i].order = i; await DB.put(docs[i]); }
}
$('#doc-list').addEventListener('change', async e => {
  const sel = e.target.closest('[data-doc="kind"]'); if (!sel) return;
  const docs = await DB.all(); const d = docs.find(x => x.id === sel.closest('li').dataset.id);
  d.kind = sel.value; if (d.kind === 'anschreiben' || d.kind === 'foto') d.include = false;
  await DB.put(d); await sortDocs(); renderDocs();
});
$('#doc-list').addEventListener('click', async e => {
  const b = e.target.closest('button[data-doc], input[data-doc]'); if (!b) return;
  const id = b.closest('li').dataset.id; const act = b.dataset.doc;
  const docs = (await DB.all()).sort((a, c) => a.order - c.order).filter(d => d.kind !== 'anschreiben' && d.kind !== 'foto' && !d.replaced && !(d.generated && !state.cv?.done));
  const i = docs.findIndex(d => d.id === id);
  if (act === 'include') { docs[i].include = b.checked; await DB.put(docs[i]); return; }
  if (act === 'del') { if (!confirm(`„${docs[i].titel || docs[i].name}“ wirklich löschen?`)) return; await DB.del(id); }
  if (act === 'up' || act === 'down') {
    const k = act === 'up' ? i - 1 : i + 1;
    [docs[i].order, docs[k].order] = [docs[k].order, docs[i].order];
    await DB.put(docs[i]); await DB.put(docs[k]);
  }
  await normalizeOrder(); renderDocs();
});

/* ---------- Bewerbungsfoto ---------- */
async function setPhoto(doc) {
  // nur ein Foto behalten: ältere Fotos löschen
  for (const d of await DB.all()) if (d.kind === 'foto' && d.id !== doc.id) await DB.del(d.id);
  state.usePhoto = true; state.photoCheck = null; save();
  if (state.cv?.done) setTimeout(() => toast('Dein Lebenslauf hat jetzt automatisch das neue Foto ✓', 4000), 1500);
  checkPhoto(doc);
}
async function checkPhoto(doc, show) {
  if (!state.settings.geminiKey) return;
  try {
    const res = await gemini([
      { inline_data: { mime_type: doc.type || 'image/jpeg', data: await blobToBase64(doc.blob) } },
      { text: `Das ist ein Foto für eine Bewerbung um eine Büro-Ausbildung in Deutschland. Prüfe es freundlich und ehrlich wie eine Bewerbungsberaterin: Hintergrund ruhig, Licht, Gesicht gut sichtbar, freundlicher Ausdruck, gepflegte Kleidung, Ausschnitt (Kopf und Schultern), Bildqualität, kein Selfie-Look, keine Filter.
Antworte als JSON: {"ok": true/false, "gut": ["..."], "besser": ["..."]}. Einfaches Deutsch, ohne Gedankenstriche, je höchstens 4 Punkte.` },
    ], { json: true, temperature: 0.3 });
    state.photoCheck = res; save(); renderDocs();
    if (show !== false) showPhotoCheck();
  } catch (e) { toast('Foto-Check hat nicht geklappt: ' + e.message, 5000); }
}
function showPhotoCheck() {
  const c = state.photoCheck; if (!c) return;
  const li = arr => (arr || []).map(x => `<li>${esc(x)}</li>`).join('');
  openSheet(`<h2>📸 Dein Bewerbungsfoto</h2>
    <p>${c.ok ? '<b>Passt gut für Bewerbungen!</b>' : '<b>Geht noch besser.</b> Ein neues Foto lohnt sich.'}</p>
    ${c.gut?.length ? `<h3 style="margin-top:14px">Das ist gut</h3><ul>${li(c.gut)}</ul>` : ''}
    ${c.besser?.length ? `<h3 style="margin-top:14px">Tipps</h3><ul>${li(c.besser)}</ul>` : ''}
    <p class="muted small">Ein gutes Foto geht auch mit dem Handy: vor einer hellen Wand, Tageslicht vom Fenster, jemand anderes fotografiert auf Augenhöhe, Hochformat.</p>
    <button class="btn wide" onclick="closeSheet()">OK</button>`);
}
// Wo sitzt das Foto im Lebenslauf? Die KI sucht die Stelle auf Seite 1.
async function findPhotoBox(cv) {
  if (cv.photoBox !== undefined) return cv.photoBox;
  if (!state.settings.geminiKey) return null;
  try {
    const r = await gemini([
      { inline_data: { mime_type: cv.type || 'application/pdf', data: await blobToBase64(cv.blob) } },
      { text: 'Gibt es auf der ersten Seite dieses Lebenslaufs ein Foto der Person? Antworte als JSON: {"foto": true/false, "box_2d": [ymin, xmin, ymax, xmax]} mit Werten 0 bis 1000 relativ zur ersten Seite.' },
    ], { json: true, temperature: 0 });
    cv.photoBox = r.foto && Array.isArray(r.box_2d) && r.box_2d.length === 4 ? r.box_2d.map(Number) : null;
  } catch { return null; }
  await DB.put(cv);
  return cv.photoBox;
}
// Foto passend zuschneiden (wie "Füllen"), damit es genau in den Platz passt
async function cropJpeg(blob, ratio) {
  const bmp = await createImageBitmap(blob);
  let sw = bmp.width, sh = bmp.width / ratio;
  if (sh > bmp.height) { sh = bmp.height; sw = sh * ratio; }
  const sx = (bmp.width - sw) / 2, sy = Math.max(0, (bmp.height - sh) * 0.3);
  const c = document.createElement('canvas'); c.width = 600; c.height = Math.round(600 / ratio);
  c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(b => b.arrayBuffer().then(r), 'image/jpeg', 0.9));
}
$('#photo-input').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; handleFiles(f, 'foto'); });
$('#photo-use').addEventListener('change', e => { state.usePhoto = e.target.checked; save(); });
$('#photo-check-btn').addEventListener('click', async () => {
  if (!state.settings.geminiKey) return noAiSheet();
  if (state.photoCheck) return showPhotoCheck();
  const d = (await DB.all()).find(x => x.kind === 'foto'); if (!d) return;
  toast('Die KI schaut sich dein Foto an …'); checkPhoto(d, true);
});


/* ---------- Lebenslauf: einmal von der KI modern überarbeiten, dann fertig ---------- */
const CV_ORIG = d => d.kind === 'lebenslauf' && !d.generated;
async function cvSource(cv) {
  if (isDocx(cv)) return { text: 'Lebenslauf (aus Word-Datei):\n' + (await docxToText(cv.blob)) };
  return { inline_data: { mime_type: cv.type || 'application/pdf', data: await blobToBase64(cv.blob) } };
}
async function reworkCV(extra) {
  if (!state.settings.geminiKey) return noAiSheet();
  const all = await DB.all();
  const cv = all.filter(CV_ORIG).pop();
  if (!cv) return toast('Lade zuerst deinen Lebenslauf hoch');
  const btn = $('#cv-check-btn'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> KI überarbeitet deinen Lebenslauf …';
  openSheet(`<h2>Dein Lebenslauf</h2><p><span class="spinner dark"></span> Die KI liest deinen Lebenslauf und macht ihn modern und klar. Das dauert etwa 20 Sekunden …</p>`);
  try {
    const data = await gemini([await cvSource(cv), { text: `Du bist eine erfahrene Bewerbungsberaterin in Deutschland (Stand ${today().slice(0, 4)}). Überarbeite diesen Lebenslauf einer jungen Bewerberin für eine kaufmännische Ausbildung im Büro.
Ziel: ein moderner, klarer Lebenslauf, den auch automatische Bewerbungs-Programme (ATS) gut lesen: Standard-Überschriften, neueste Einträge zuerst, einheitliches Datumsformat "MM/JJJJ bis MM/JJJJ" oder "seit MM/JJJJ", kurze aktive Stichpunkte, passende Fachbegriffe für Büroberufe (z. B. MS Office, Organisation, Kundenkontakt), aber nur, wenn es im Original belegt ist.
Ganz wichtig: Erfinde NICHTS. Keine neuen Noten, Daten, Firmen, Kenntnisse oder Erfahrungen. Nur umformulieren, ordnen, Rechtschreibung korrigieren und Unnötiges weglassen (z. B. Religion, Eltern-Berufe). Keine Gedankenstriche, keine Emojis.
${extra ? 'Zusätzliche Angaben der Bewerberin (dürfen verwendet werden): «' + extra.slice(0, 1500) + '»' : ''}
Antworte als JSON:
{"name": "", "adresse": "Straße Nr., PLZ Ort", "telefon": "", "email": "", "geburt": "TT.MM.JJJJ in Ort oder leer",
 "wohnort": "nur der Ort",
 "profil": "Kurzprofil in 2 bis 3 Sätzen, nur aus belegten Fakten, in der Ich-Form ohne 'Ich' am Satzanfang zu häufen",
 "abschnitte": [{"titel": "Schulbildung" | "Praktische Erfahrung" | "Ehrenamt" | ..., "eintraege": [{"zeit": "", "titel": "", "ort": "Schule oder Firma, Ort", "punkte": [""]}]}],
 "kenntnisse": [{"label": "EDV" | "Sprachen" | "Sonstiges" | ..., "text": ""}],
 "interessen": "",
 "aenderungen": ["was du verbessert hast, kurz, einfach, max. 6 Punkte"],
 "fehlt": ["Angaben, die fehlen und wichtig wären, z. B. Telefonnummer oder voraussichtlicher Abschluss, max. 4 Punkte"]}` }], { json: true, temperature: 0.3 });
    state.cv = { data, done: false, date: today(), extra: extra || '' };
    // Altes Foto aus dem Lebenslauf holen (falls noch kein neues Foto da ist)
    let gen = all.find(d => d.generated);
    let oldPhoto = gen?.oldPhoto || null;
    if (!oldPhoto) { try { oldPhoto = await extractCvPhoto(cv); } catch {} }
    const blob = new Blob([await (await cvPdf(data, await currentPhoto(oldPhoto))).save()], { type: 'application/pdf' });
    gen = { ...(gen || {}), id: 'cv-generated', name: 'Lebenslauf.pdf', titel: 'Lebenslauf (überarbeitet)', kind: 'lebenslauf', generated: true,
      type: 'application/pdf', blob, oldPhoto, include: gen?.include ?? false, order: gen?.order ?? cv.order ?? 0, added: Date.now() };
    await DB.put(gen); save();
    showCvDraft();
  } catch (e) { closeSheet(); toast('KI hat nicht geklappt: ' + e.message, 5000); }
  finally { btn.disabled = false; renderDocs(); }
}
async function currentPhoto(oldPhoto) {
  const p = state.usePhoto !== false ? (await DB.all()).find(x => x.kind === 'foto') : null;
  return p ? p.blob : oldPhoto;
}
function showCvDraft() {
  const d = state.cv.data; const li = a => (a || []).map(x => `<li>${esc(x)}</li>`).join('');
  openSheet(`<h2>Dein neuer Lebenslauf</h2>
    <button class="btn tinted wide" id="cv-open">📄 Lebenslauf ansehen</button>
    ${d.aenderungen?.length ? `<h3 style="margin-top:16px">Das hat die KI verbessert</h3><ul class="cv-list">${li(d.aenderungen)}</ul>` : ''}
    ${d.fehlt?.length ? `<h3>Das fehlt noch</h3><ul class="cv-list">${li(d.fehlt)}</ul>
      <label class="field">Schreib es einfach hier rein, die KI baut es ein:<textarea id="cv-extra" rows="3" placeholder="z. B. Telefon 0170 1234567, Realschulabschluss voraussichtlich 07/2027">${esc(state.cv.extra || '')}</textarea></label>
      <button class="btn light wide" data-sheet="cv-again">✨ Mit diesen Angaben neu machen</button>` : ''}
    <p class="muted small">Die KI erfindet nichts dazu. Schau ihn dir einmal in Ruhe an. Dein Foto sitzt oben rechts, so wie es in Deutschland üblich ist.</p>
    <button class="btn green wide" data-sheet="cv-done">✓ Passt so, Lebenslauf ist fertig</button>`);
  $('#cv-open').addEventListener('click', openCvPdf);
}
async function openCvPdf() {
  const gen = (await DB.all()).find(d => d.generated); if (!gen) return;
  const blob = new Blob([await (await cvPdf(state.cv.data, await currentPhoto(gen.oldPhoto))).save()], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank'); if (!w) location.href = url;
}
async function finishCv() {
  const all = await DB.all();
  for (const d of all) if (CV_ORIG(d)) { d.include = false; d.replaced = true; await DB.put(d); }
  const gen = all.find(d => d.generated); if (gen) { gen.include = true; await DB.put(gen); }
  state.cv.done = true; state.cv.date = today(); save();
  closeSheet(); renderDocs(); toast('Lebenslauf ist fertig ✓ Ab jetzt kommt er automatisch in jede Mappe.', 4500);
}

/* Neues aus dem Leben in den fertigen Lebenslauf einbauen */
async function updateCV(news) {
  if (!state.settings.geminiKey) return noAiSheet();
  openSheet(`<h2>Dein Lebenslauf</h2><p><span class="spinner dark"></span> Die KI baut das Neue ein …</p>`);
  try {
    const data = await gemini([{ text: `Hier ist ein fertiger Lebenslauf als JSON:
${JSON.stringify({ ...state.cv.data, aenderungen: undefined, fehlt: undefined })}
Die Bewerberin schreibt, was sich geändert hat: «${news.slice(0, 2000)}»
Baue das passend ein (richtiger Abschnitt, Datumsformat "MM/JJJJ bis MM/JJJJ", kurze Stichpunkte, Büro-Fachbegriffe nur wenn belegt). Ändere sonst nichts. Erfinde nichts. Keine Gedankenstriche, keine Emojis.
Heute ist ${today()}.
Antworte mit dem kompletten JSON in gleicher Form, dazu "aenderungen": [was du geändert hast] und "fehlt": [nur wenn etwas Wichtiges unklar ist, z. B. ein fehlendes Datum].` }], { json: true, temperature: 0.2 });
    state.cv = { ...state.cv, data, done: false }; save();
    showCvDraft(); renderDocs();
  } catch (e) { closeSheet(); toast('KI hat nicht geklappt: ' + e.message, 5000); }
}

/* Foto aus dem alten Lebenslauf ausschneiden (PDF wird dafür kurz als Bild gezeichnet) */
async function extractCvPhoto(cv) {
  if (cv.type !== 'application/pdf' && !/^image\//.test(cv.type)) return null;
  const box = await findPhotoBox(cv); if (!box) return null;
  let canvas;
  if (cv.type === 'application/pdf') {
    if (!window.pdfjsLib) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await cv.blob.arrayBuffer()) }).promise;
    const page = await pdf.getPage(1); const vp = page.getViewport({ scale: 3 });
    canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  } else if (/^image\//.test(cv.type)) {
    const bmp = await createImageBitmap(cv.blob);
    canvas = document.createElement('canvas'); canvas.width = bmp.width; canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
  } else return null;
  const [y0, x0, y1, x1] = box.map(v => v / 1000);
  const sx = x0 * canvas.width, sy = y0 * canvas.height, sw = (x1 - x0) * canvas.width, sh = (y1 - y0) * canvas.height;
  if (sw < 20 || sh < 20) return null;
  const c = document.createElement('canvas'); c.width = Math.round(sw); c.height = Math.round(sh);
  c.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
}

/* Den neuen Lebenslauf als schlichte, gut lesbare PDF zeichnen */
async function cvPdf(d, photoBlob) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const pdf = await PDFDocument.create();
  const f = await pdf.embedFont(StandardFonts.Helvetica), fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 56, ink = rgb(0.12, 0.12, 0.14), grey = rgb(0.42, 0.42, 0.46), accent = rgb(0.16, 0.33, 0.62);
  const T = s => winAnsiSafe(String(s || '').replace(/\s*[–—]\s*/g, ' bis '));
  let page = pdf.addPage([W, H]); let y = H - M;
  const need = h => { if (y - h < M) { page = pdf.addPage([W, H]); y = H - M; } };
  const wrap = (text, font, size, maxW) => {
    const out = []; let line = '';
    for (const w of T(text).split(/\s+/).filter(Boolean)) {
      const t = line ? line + ' ' + w : w;
      if (font.widthOfTextAtSize(t, size) > maxW && line) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line); return out;
  };
  const text = (s, x, size, font = f, color = ink) => page.drawText(T(s), { x, y, size, font, color });
  // Kopf mit Foto oben rechts
  const PW = 100, PH = 130; const hasPhoto = !!photoBlob;
  const headW = W - 2 * M - (hasPhoto ? PW + 20 : 0);
  if (hasPhoto) {
    try {
      const img = await pdf.embedJpg(await cropJpeg(photoBlob, PW / PH));
      page.drawImage(img, { x: W - M - PW, y: H - M - PH + 8, width: PW, height: PH });
    } catch {}
  }
  y -= 4; text('LEBENSLAUF', M, 10, fb, accent); y -= 26;
  for (const l of wrap(d.name, fb, 24, headW)) { text(l, M, 24, fb); y -= 28; }
  y += 6;
  for (const l of [d.adresse, d.telefon && 'Telefon: ' + d.telefon, d.email && 'E-Mail: ' + d.email, d.geburt && 'Geboren am ' + d.geburt].filter(Boolean)) {
    for (const w of wrap(l, f, 10.5, headW)) { y -= 15; text(w, M, 10.5, f, grey); }
  }
  y = Math.min(y - 22, hasPhoto ? H - M - PH - 18 : y - 22);
  const section = title => {
    need(40); text(T(title).toUpperCase(), M, 11, fb, accent); y -= 7;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: rgb(0.8, 0.82, 0.86) }); y -= 17;
  };
  if (d.profil) {
    section('Kurzprofil');
    for (const l of wrap(d.profil, f, 10.5, W - 2 * M)) { need(15); text(l, M, 10.5); y -= 15; }
    y -= 10;
  }
  const C1 = 118, X2 = M + C1, W2 = W - M - X2;
  for (const sec of d.abschnitte || []) {
    if (!sec.eintraege?.length) continue;
    section(sec.titel);
    for (const e of sec.eintraege) {
      const tl = wrap(e.titel, fb, 10.5, W2), ol = wrap(e.ort, f, 10, W2);
      need(15 * (tl.length + ol.length) + 6);
      text(e.zeit, M, 10, f, grey);
      for (const l of tl) { text(l, X2, 10.5, fb); y -= 14; }
      for (const l of ol) { text(l, X2, 10, f, grey); y -= 14; }
      for (const p of e.punkte || []) {
        const pl = wrap(p, f, 10, W2 - 12);
        pl.forEach((l, i) => { need(14); if (!i) page.drawCircle({ x: X2 + 3.5, y: y + 3.4, size: 1.7, color: accent }); text(l, X2 + 12, 10); y -= 14; });
      }
      y -= 8;
    }
    y -= 4;
  }
  if (d.kenntnisse?.length) {
    section('Kenntnisse');
    for (const k of d.kenntnisse) {
      const kl = wrap(k.text, f, 10.5, W2); need(14 * kl.length + 4);
      text(k.label, M, 10, fb, grey);
      for (const l of kl) { text(l, X2, 10.5); y -= 14; }
      y -= 4;
    }
    y -= 6;
  }
  if (d.interessen) {
    section('Interessen');
    for (const l of wrap(d.interessen, f, 10.5, W - 2 * M)) { need(14); text(l, M, 10.5); y -= 14; }
    y -= 6;
  }
  need(50); y -= 20;
  const dt = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  text(`${d.wohnort || state.settings.ort || ''}, ${dt}`, M, 10.5); y -= 16;
  text(d.name, M, 10.5, fb);
  return pdf;
}

/* Lebenslauf einmal von der KI prüfen lassen */
async function checkCV(force) {
  if (state.cvCheck && !force) return showCvResult();
  if (!state.settings.geminiKey) return noAiSheet();
  const cv = (await DB.all()).find(d => d.kind === 'lebenslauf'); if (!cv) return;
  const btn = $('#cv-check-btn'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> KI liest deinen Lebenslauf …';
  try {
    const text = await gemini([
      { inline_data: { mime_type: cv.type || 'application/pdf', data: await blobToBase64(cv.blob) } },
      { text: `Du bist eine freundliche Bewerbungsberaterin. Prüfe diesen Lebenslauf einer jungen Frau, die eine kaufmännische Ausbildung im Büro sucht.
Schreibe auf Deutsch, einfach und ermutigend, ohne Gedankenstriche, in dieser Form:

Das ist schon gut:
• (2 bis 4 Punkte)

Bitte noch ändern:
• (konkrete Punkte: fehlende Angaben wie Telefon, E-Mail, Geburtsdatum, Schulabschluss mit Datum, Lücken, Rechtschreibfehler mit Korrektur, unpassendes Foto oder E-Mail-Adresse, Datum und Unterschrift, Reihenfolge neueste zuerst, Länge)

Tipp für Büro-Ausbildungen:
• (1 bis 2 Punkte, z. B. Office-Kenntnisse, Zuverlässigkeit)

Erfinde nichts. Wenn alles passt, sag das.` },
    ], { temperature: 0.3 });
    state.cvCheck = { text, date: today() }; save();
    showCvResult(); renderDocs();
  } catch (e) { toast('KI hat nicht geklappt: ' + e.message, 5000); }
  finally { btn.disabled = false; }
}
function showCvResult() {
  openSheet(`<h2>Dein Lebenslauf</h2>
    <p class="muted small">Geprüft am ${esc(fmtDate(state.cvCheck.date))}</p>
    <div class="card" style="white-space:pre-line">${esc(state.cvCheck.text)}</div>
    <p class="muted small">Ändere die Punkte in deiner Lebenslauf-Datei (z. B. Word), speichere sie als PDF und lade sie hier neu hoch. Die alte löschst du mit 🗑.</p>
    <div class="row"><button class="btn light" data-sheet="cv-again">Nochmal prüfen</button><button class="btn" onclick="closeSheet()">OK</button></div>`);
}
$('#cv-check-btn').addEventListener('click', () => state.cv?.data && !state.cv.done ? showCvDraft() : reworkCV(state.cv?.extra));
$('#cv-redo-btn').addEventListener('click', () => {
  openSheet(`<h2>Etwas Neues im Lebenslauf?</h2>
    <p>Schreib einfach auf, was sich geändert hat, so wie du es sagen würdest. Die KI macht daraus einen richtigen Eintrag im Lebenslauf.</p>
    <textarea id="cv-news" rows="5" placeholder="z. B. Ich habe im Januar zwei Wochen Praktikum beim Steuerbüro Müller gemacht, da habe ich Rechnungen sortiert und am Empfang geholfen."></textarea>
    <button class="btn wide" data-sheet="cv-news">✨ In den Lebenslauf einbauen</button>`);
});
$('#cv-view-btn').addEventListener('click', openCvPdf);
let letterTimer;
$('#letter-template').addEventListener('input', e => {
  state.letterTemplate = e.target.value;
  clearTimeout(letterTimer);
  letterTimer = setTimeout(() => { save(); $('#letter-saved').textContent = 'Gespeichert ✓'; }, 500);
});

/* ---------- Portale ---------- */
function slug(s) {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function renderPortale() {
  const sel = $('#portal-beruf');
  if (!sel.options.length) sel.innerHTML = ['Büro', ...BERUFE].map(b => `<option>${esc(b)}</option>`).join('');
  const b = sel.value.replace(/\/-?\w+/g, '').replace(/\/r$/, '');
  const ort = state.settings.ort || meta.ort || '';
  const km = state.settings.umkreis || meta.umkreis || 30;
  const q = encodeURIComponent, qa = q('Ausbildung ' + b);
  const g = site => `https://www.google.com/search?q=${q(`site:${site} Ausbildung ${b} ${ort}`)}`;
  const links = [
    ['Arbeitsagentur', 'Jobbörse', `https://www.arbeitsagentur.de/jobsuche/suche?angebotsart=4&was=${q(b)}&wo=${q(ort)}&umkreis=${km}`],
    ['Indeed', '', `https://de.indeed.com/jobs?q=${qa}&l=${q(ort)}&radius=${km}`],
    ['StepStone', '', `https://www.stepstone.de/jobs/ausbildung-${slug(b)}${ort ? '/in-' + slug(ort) : ''}?radius=${km}`],
    ['ausbildung.de', '', `https://www.ausbildung.de/suche/?form_main_search%5Bwhat%5D=${q(b)}&form_main_search%5Bwhere%5D=${q(ort)}`],
    ['Google Jobs', 'sammelt viele Portale', `https://www.google.com/search?q=${q(`Ausbildung ${b} ${ort}`)}&ibp=htl;jobs`],
    ['LinkedIn', '', `https://www.linkedin.com/jobs/search/?keywords=${qa}&location=${q(ort)}`],
    ['Azubiyo', 'über Google', g('azubiyo.de')],
    ['AUBI-plus', 'über Google', g('aubi-plus.de')],
    ['azubi.de', 'über Google', g('azubi.de')],
    ['IHK-Lehrstellenbörse', 'über Google', g('ihk-lehrstellenboerse.de')],
    ['meinestadt.de', 'über Google', g('meinestadt.de')],
    ['Stadt & Behörden', 'öffentlicher Dienst', `https://www.google.com/search?q=${q(`Ausbildung Verwaltung ${ort} Stadtverwaltung Kreis Bewerbung`)}`],
  ];
  $('#portal-links').innerHTML = links.map(([n, s, u]) =>
    `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗${s ? `<small>${esc(s)}</small>` : ''}</a>`).join('');
  if (!ort) $('#portal-links').insertAdjacentHTML('beforebegin', '');
}
$('#portal-beruf').addEventListener('change', renderPortale);

/* ---------- Begrüßung: jede Tageszeit und jeden Tag ein anderer Satz ---------- */
function greeting() {
  const n = (state.settings.name || '').split(' ')[0] || '';
  const N = n ? ', ' + n : '';
  const now = new Date(); const h = now.getHours();
  const day = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  const lists = h < 5 ? [
    `Noch wach${N}? Schlaf gut 🌙`, `Psst${N}, die Stellen laufen nicht weg 😴`,
  ] : h < 11 ? [
    `Guten Morgen${N}! Ich hoffe, du hast gut geschlafen ☀️`, `Guten Morgen${N}! Schau mal, was heute Neues da ist`,
    `Moin${N}! Frischer Kaffee, frische Stellen ☕`, `Guten Morgen${N}! Heute ist ein guter Tag für eine Bewerbung`,
    `Hallo Sonnenschein${N ? ' ' + n : ''} 🌤️`, `Guten Morgen${N}! Du schaffst das 💪`,
    `Morgen${N}! Schön, dass du da bist`, `Guten Morgen${N}! Kleine Schritte bringen dich ans Ziel`,
  ] : h < 14 ? [
    `Hallo${N}! Schon was gegessen? 🥪`, `Mahlzeit${N}!`, `Hey${N}! Schön, dich zu sehen`,
    `Hallo${N}! Läuft bei dir 😎`, `Hi${N}! Eine Bewerbung geht immer`,
  ] : h < 18 ? [
    `Hallo${N}! Wie war dein Tag bisher?`, `Hey${N}! Schön, dass du reinschaust`, `Hi${N}! Du bist auf einem guten Weg ✨`,
    `Hallo${N}! Bleib dran, es lohnt sich`, `Na${N}? Lust auf eine Bewerbung?`,
  ] : [
    `Guten Abend${N}! Mach heute nicht mehr zu viel 🌙`, `Guten Abend${N}! Wie war dein Tag?`,
    `Hallo${N}! Feierabend verdient 🛋️`, `Guten Abend${N}! Morgen früh gibt es neue Stellen`,
    `Schönen Abend${N}! Du machst das super`,
  ];
  return lists[(day + h) % lists.length];
}

/* ---------- Einstellungen ---------- */
function showSettings() {
  const s = state.settings;
  openSheet(`
    <h2>Einstellungen</h2>
    <label class="field">Dein Vorname und Nachname (für den Dateinamen)<input id="s-name" value="${esc(s.name)}"></label>
    <label class="field">Wohnort oder PLZ (für die Portal-Links)<input id="s-ort" value="${esc(s.ort)}"></label>
    <label class="field">Umkreis
      <select id="s-km">${[10, 15, 20, 25, 30, 40, 50].map(k => `<option value="${k}" ${+s.umkreis === k ? 'selected' : ''}>${k} km</option>`).join('')}</select>
    </label>
    <p class="muted small">${s.geminiKey ? '✓ Die KI ist eingerichtet. Du musst hier nichts weiter machen.' : 'Die KI ist noch nicht eingerichtet.'}</p>
    <button class="btn wide" data-sheet="save-settings">Speichern</button>
    ${s.geminiKey ? `<button class="btn tinted wide" data-sheet="share-setup">📲 App auf einem anderen Handy einrichten</button>
    <p class="muted small">Schickt einen Link per Nachrichten oder WhatsApp. Wer ihn öffnet, hat die App mit KI und Namen fertig eingerichtet.</p>` : ''}
    <details class="advanced">
      <summary>Technik (nicht nötig)</summary>
      <label class="field">Google-KI-Schlüssel
        <input id="s-key" type="password" autocomplete="off" value="${esc(s.geminiKey)}" placeholder="AIza…">
      </label>
      <p class="muted small" style="margin-top:14px">Sicherung: speichert Bewerbungen, Notizen und Anschreiben als Datei. Nur bei einem neuen Handy nötig.</p>
      <div class="row">
        <button class="btn light" data-sheet="export">Sicherung speichern</button>
        <label class="btn light">Sicherung laden<input type="file" id="s-import" accept="application/json" hidden></label>
      </div>
    </details>
  `);
  $('#s-import').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      Object.assign(state, d); save(); renderAll(); closeSheet(); toast('Sicherung geladen');
    } catch { toast('Diese Datei passt nicht.'); }
  });
}

/* ---------- Klicks ---------- */
document.addEventListener('click', async e => {
  const tab = e.target.closest('.tabs button');
  if (tab) {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b === tab));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + tab.dataset.view));
    window.scrollTo({ top: 0 });
    $('#page-title').textContent = { neu: 'Stellen', meine: 'Meine Bewerbungen', docs: 'Unterlagen', portale: 'Stöbern' }[tab.dataset.view];
    if (tab.dataset.view === 'docs') renderDocs();
    if (tab.dataset.view === 'portale') renderPortale();
    return;
  }
  const chip = e.target.closest('[data-filter]');
  if (chip) { state.filter = chip.dataset.filter; save(); renderMeine(); return; }

  const act = e.target.closest('[data-act]');
  if (act) {
    const card = act.closest('.job'); const id = card.dataset.id;
    if (act.dataset.act === 'plus' || act.dataset.act === 'minus') rate(id, act.dataset.act, card);
    if (act.dataset.act === 'unmerk') unmerk(id);
    if (act.dataset.act === 'restore') { delete state.rated[id]; save(); renderAll(); toast('Zurückgeholt ✓'); }
    if (act.dataset.act === 'details') showDetails(id);
    if (act.dataset.act === 'apply') showApply(id);
    if (act.dataset.act === 'status') showStatus(id);
    if (act.dataset.act === 'followup') showFollowup(id);
    if (act.dataset.act === 'practice') showPractice(id);
    return;
  }

  const s = e.target.closest('[data-sheet]');
  if (!s) return;
  const id = s.dataset.id; const a = id && state.apps[id];
  switch (s.dataset.sheet) {
    case 'plus': case 'minus': closeSheet(); rate(id, s.dataset.sheet); break;
    case 'apply': showApply(id); break;
    case 'status': showStatus(id); break;
    case 'set-status':
      a.status = s.dataset.status;
      if (a.status === 'beworben') a.date = a.date && a.sentDate ? a.date : today(), a.sentDate = a.date;
      save(); renderAll(); showStatus(id); break;
    case 'save-note': a.note = $('#app-note').value; save(); closeSheet(); renderAll(); toast('Gespeichert'); break;
    case 'unmerk': closeSheet(); unmerk(id); break;
    case 'remove':
      if (!confirm('Aus „Meine“ entfernen?')) return;
      delete state.apps[id]; state.rated[id] = 'minus'; save(); closeSheet(); renderAll(); break;
    case 'ai': runAI(id); break;
    case 'calendar': calendarFile(id); break;
    case 'answer': readAnswer(id, $('#answer-text').value.trim(), null); break;
    case 'fu-send': {
      a.followup = $('#fu-text').value; a.email = $('#fu-to').value.trim() || a.email; save();
      const jj = findJob(id) || a.job;
      location.href = `mailto:${encodeURIComponent(a.email || '')}?subject=${encodeURIComponent('Nachfrage zu meiner Bewerbung als ' + berufName(jj))}&body=${encodeURIComponent(a.followup)}`;
      break;
    }
    case 'cv-again': { const x = $('#cv-extra')?.value.trim(); if (state.cv) state.cv.extra = x || state.cv.extra; reworkCV(state.cv?.extra); break; }
    case 'cv-done': finishCv(); break;
    case 'cv-news': { const t = $('#cv-news').value.trim(); if (!t) return toast('Schreib erst kurz, was neu ist'); updateCV(t); break; }
    case 'reset-letter':
      $('#apply-letter').value = fillTemplate(state.letterTemplate, findJob(id) || a.job);
      a.letter = ''; save(); break;
    case 'build': buildPdf(id); break;
    case 'mark-sent':
      a.status = 'beworben'; a.date = today(); a.sentDate = a.date; save(); closeSheet(); renderAll();
      toast('Super! Jetzt heißt es warten. Ich erinnere dich nach 2 Wochen.'); break;
    case 'save-manual': {
      const titel = $('#m-titel').value.trim(), firma = $('#m-firma').value.trim();
      if (!titel || !firma) { toast('Bitte Ausbildung und Firma ausfüllen'); return; }
      const job = { id: 'm-' + Date.now(), titel, beruf: titel, arbeitgeber: firma, ort: $('#m-ort').value.trim(),
        link: safeUrl($('#m-link').value.trim()), email: $('#m-email').value.trim(),
        beschreibung: $('#m-text').value.trim().slice(0, 3000), source: 'selbst eingetragen' };
      state.manual.push(job); state.rated[job.id] = 'plus';
      state.apps[job.id] = { status: 'gemerkt', date: today(), note: '', letter: '', job };
      save(); closeSheet(); renderAll(); toast('Eingetragen'); break;
    }
    case 'save-settings':
      Object.assign(state.settings, {
        name: $('#s-name').value.trim(), ort: $('#s-ort').value.trim(),
        umkreis: +$('#s-km').value || 25, geminiKey: $('#s-key').value.trim(),
      });
      save(); closeSheet(); renderAll(); toast('Gespeichert'); break;
    case 'share-setup': {
      const url = location.origin + location.pathname + '#ki=' + state.settings.geminiKey + (state.settings.name ? '&name=' + encodeURIComponent(state.settings.name) : '');
      const text = 'Hier ist deine Ausbildungs-App 🎓 Öffne den Link in Safari, tippe unten auf Teilen und dann auf „Zum Home-Bildschirm“. Alles ist schon eingerichtet:';
      openSheet(`<h2>📲 Link für Maya</h2>
        <p>Diesen Link an Maya schicken. Wenn sie ihn öffnet, ist die App fertig eingerichtet.</p>
        <textarea id="setup-link" rows="4" readonly style="font-size:13px">${esc(url)}</textarea>
        <button class="btn wide" id="setup-copy">Link kopieren</button>
        ${navigator.share ? '<button class="btn tinted wide" id="setup-share">Teilen (WhatsApp, Nachrichten …)</button>' : ''}
        <p class="muted small">Nach dem Kopieren in WhatsApp oder Nachrichten einfügen (am Mac Cmd + V, am Handy lange tippen und „Einsetzen“).</p>`);
      $('#setup-link').addEventListener('focus', e => e.target.select());
      $('#setup-copy').addEventListener('click', async () => {
        const ta = $('#setup-link'); ta.select();
        let ok = false; try { await navigator.clipboard.writeText(url); ok = true; } catch { try { ok = document.execCommand('copy'); } catch {} }
        $('#setup-copy').textContent = ok ? '✓ Kopiert' : 'Bitte Link oben markieren und kopieren';
      });
      $('#setup-share')?.addEventListener('click', async () => { try { await navigator.share({ title: 'Ausbildungs-App', text: text + ' ' + url }); } catch {} });
      break;
    }
    case 'export': {
      const { settings, ...rest } = state;
      const data = { ...rest, settings: { ...settings, geminiKey: '' } };
      downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `ausbildung-sicherung-${today()}.json`);
      break;
    }
  }
});
$('#btn-settings').addEventListener('click', showSettings);
$('#neu-filter').addEventListener('click', e => {
  const b = e.target.closest('[data-nf]'); if (!b) return;
  if (b.dataset.nf === 'merken') { document.querySelector('.tabs [data-view="meine"]').click(); return; }
  state.neuFilter = b.dataset.nf; save(); renderNeu(); window.scrollTo({ top: 0, behavior: 'smooth' });
});
$('#btn-share-overview').addEventListener('click', async () => {
  const entries = Object.entries(state.apps).map(([id, a]) => ({ ...a, job: findJob(id) || a.job || {} }));
  if (!entries.length) return toast('Noch keine Bewerbungen');
  const n = (state.settings.name || '').split(' ')[0];
  const groups = [['zusage', '🎉 Zusage'], ['gespraech', '📅 Einladung'], ['beworben', '✉️ Beworben, warte auf Antwort'], ['gemerkt', '⭐ Gemerkt'], ['absage', '✗ Absage']];
  let text = `Stand ${n ? 'von ' + n + ' ' : ''}am ${fmtDate(today())}:\n`;
  for (const [k, l] of groups) {
    const list = entries.filter(e => e.status === k); if (!list.length) continue;
    text += `\n${l} (${list.length})\n` + list.map(e => `• ${e.job.arbeitgeber || 'Firma'}, ${berufName(e.job)}${e.termin?.datum ? ' am ' + fmtDate(e.termin.datum) + (e.termin.zeit ? ' um ' + e.termin.zeit + ' Uhr' : '') : ''}${k === 'beworben' && e.date ? ' (seit ' + fmtDate(e.date) + ')' : ''}`).join('\n') + '\n';
  }
  if (navigator.share) { try { await navigator.share({ text }); } catch {} }
  else { try { await navigator.clipboard.writeText(text); toast('Überblick kopiert. Jetzt in WhatsApp einfügen.', 4000); } catch { prompt('Überblick:', text); } }
});
$('#btn-refresh').addEventListener('click', async e => {
  const b = e.currentTarget; b.classList.add('spin');
  const before = jobs.length;
  await loadJobs(); setTimeout(() => b.classList.remove('spin'), 500);
  const diff = jobs.length - before;
  toast(diff > 0 ? `${diff} neue Stellen geladen ✨` : 'Alles aktuell. Die Suche läuft mehrmals am Tag von allein.', 4000);
});
$('#btn-add-job').addEventListener('click', showAddJob);
$('#search').addEventListener('input', renderNeu);

function renderAll() {
  $('#hello').textContent = greeting();
  renderNeu(); renderMeine();
  if ($('#view-portale').classList.contains('active')) renderPortale();
}

/* Einrichtungs-Link: …/#ki=SCHLÜSSEL speichert den KI-Schlüssel auf diesem Gerät */
(() => {
  const m = location.hash.match(/[#&]ki=([\w.~-]{20,})/);
  if (m) {
    state.settings.geminiKey = m[1];
    const nm = location.hash.match(/[#&]name=([^&]+)/);
    if (nm) state.settings.name = decodeURIComponent(nm[1]).slice(0, 60);
    save();
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => toast('KI ist eingerichtet ✓', 4000), 300);
  }
})();

/* Start */
renderAll();
loadJobs();
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadJobs(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

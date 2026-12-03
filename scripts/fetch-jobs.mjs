// Morgensuche: holt Büro-Ausbildungsstellen und schreibt sie nach jobs.json.
// Quellen:
//   1. Jobbörse der Bundesagentur für Arbeit (offene Schnittstelle, kein Konto nötig)
//   2. Adzuna   (optional, kostenlos, sammelt viele Portale; braucht ADZUNA_APP_ID + ADZUNA_APP_KEY)
//   3. Jooble   (optional, kostenlos, sammelt viele Portale; braucht JOOBLE_KEY)
// Läuft jeden Morgen über GitHub Actions (.github/workflows/morgensuche.yml).

import { readFile, writeFile } from 'node:fs/promises';

const cfg = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8'));
const OUT = new URL('../jobs.json', import.meta.url);
const today = new Date().toISOString().slice(0, 10);
const lc = s => (s || '').toLowerCase();
const clean = s => (s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

if (!cfg.ort || cfg.ort.startsWith('HIER')) {
  console.log('Bitte zuerst in config.json den Wohnort eintragen.');
  process.exit(0);
}

const found = new Map();
const add = job => {
  const t = lc(job.titel + ' ' + job.beruf);
  if (cfg.ausschliessen.some(w => t.includes(w))) return;
  if (job.source !== 'Arbeitsagentur') {
    // Sammeldienste liefern auch normale Jobs: nur echte Ausbildungen im Büro behalten
    if (!/ausbildung|azubi|auszubildende/.test(t)) return;
    if (!cfg.bueroWoerter.some(w => t.includes(w))) return;
  }
  // Doppelte Anzeigen (gleiche Firma + gleicher Titel) nur einmal
  const dupKey = lc(job.arbeitgeber).replace(/\W/g, '') + '|' + lc(job.titel).replace(/\W/g, '');
  for (const j of found.values()) if (j._dup === dupKey) return;
  found.set(job.id, { ...job, _dup: dupKey });
};
let okSources = 0;

/* 1. Arbeitsagentur */
const BA_PATHS = ['pc/v6/jobs', 'pc/v4/jobs', 'pc/v4/app/jobs'];
const UA = 'Mozilla/5.0 (compatible; Ausbildungsplatz-Suche/1.0; +https://github.com/kimberly-grzelka/ausbildungsplatz-suche)';
async function baSearch(was, page = 1) {
  const qs = new URLSearchParams({ was, wo: cfg.ort, umkreis: cfg.umkreis, angebotsart: 4, size: 100, page, veroeffentlichtseit: cfg.tageZurueck });
  const fails = [];
  for (const p of BA_PATHS) {
    const r = await fetch(`https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/${p}?${qs}`, {
      headers: { 'X-API-Key': 'jobboerse-jobsuche', Accept: 'application/json', 'User-Agent': UA },
    });
    if (r.ok) return r.json();
    fails.push(`${p}: ${r.status} ${(await r.text()).slice(0, 80).replace(/\s+/g, ' ')}`);
  }
  throw new Error(fails.join(' | '));
}
let baOk = 0;
for (const was of cfg.suchbegriffe) {
  try {
    // Mehrere Seiten holen, sonst fehlen bei großem Umkreis Stellen (max. 100 pro Seite)
    let list = [], data = {};
    for (let page = 1; page <= 8; page++) {
      data = await baSearch(was, page);
      const part = data.stellenangebote || data.ergebnisliste || [];
      list = list.concat(part);
      if (part.length < 100) break;
      await new Promise(r => setTimeout(r, 300));
    }
    for (const s of list) {
      const ref = s.refnr || s.referenznummer;
      if (!ref) continue;
      const loc = s.arbeitsort || (Array.isArray(s.stellenlokationen) ? s.stellenlokationen[0] : s.stellenlokationen) || {};
      const adr = loc.adresse || loc;
      const firma = typeof s.firma === 'object' ? (s.firma?.name || '') : (s.firma || s.arbeitgeber || '');
      const entf = loc.entfernung ?? s.entfernung;
      add({
        id: 'ba-' + ref,
        titel: s.titel || s.stellenangebotsTitel || s.beruf,
        beruf: s.beruf || (Array.isArray(s.berufe) ? s.berufe[0] : '') || '',
        arbeitgeber: firma,
        ort: adr.ort || loc.ort,
        plz: adr.plz || loc.plz,
        entfernung: entf != null && entf !== '' ? Number(entf) : null,
        eintritt: s.eintrittsdatum,
        veroeffentlicht: s.aktuelleVeroeffentlichungsdatum || s.datumErsteVeroeffentlichung || s.aenderungsdatum,
        link: s.externeUrl?.startsWith('https://') ? s.externeUrl : `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(ref)}`,
        source: 'Arbeitsagentur',
      });
    }
    if (!list.length && baOk === 0) console.log('Antwort ohne Treffer, Felder:', Object.keys(data).join(','));
    baOk++;
  } catch (e) { console.log(`Arbeitsagentur "${was}": ${e.message}`); }
  await new Promise(r => setTimeout(r, 400));
}
if (baOk) okSources++;
console.log(`Arbeitsagentur: ${baOk}/${cfg.suchbegriffe.length} Suchen ok`);

/* 2. Adzuna */
const { ADZUNA_APP_ID, ADZUNA_APP_KEY, JOOBLE_KEY } = process.env;
if (ADZUNA_APP_ID && ADZUNA_APP_KEY) {
  let n = 0;
  for (const what of ['Ausbildung Büro', 'Ausbildung Kaufmann', 'Ausbildung Kauffrau', 'Ausbildung Verwaltung', 'Ausbildung Fachangestellte']) {
    try {
      const qs = new URLSearchParams({ app_id: ADZUNA_APP_ID, app_key: ADZUNA_APP_KEY, what, where: cfg.ort, distance: cfg.umkreis, results_per_page: 50, max_days_old: cfg.tageZurueck, 'content-type': 'application/json' });
      const r = await fetch(`https://api.adzuna.com/v1/api/jobs/de/search/1?${qs}`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      for (const s of data.results || []) {
        add({
          id: 'az-' + s.id,
          titel: clean(s.title),
          beruf: clean(s.title),
          arbeitgeber: s.company?.display_name || 'Firma siehe Anzeige',
          ort: s.location?.display_name,
          entfernung: null,
          veroeffentlicht: s.created,
          beschreibung: clean(s.description).slice(0, 600),
          link: s.redirect_url,
          source: 'Adzuna',
        });
        n++;
      }
    } catch (e) { console.log(`Adzuna "${what}": ${e.message}`); }
  }
  if (n) okSources++;
  console.log(`Adzuna: ${n} Treffer (vor Filter)`);
}

/* 3. Jooble */
if (JOOBLE_KEY) {
  let n = 0;
  for (const keywords of ['Ausbildung Büromanagement', 'Ausbildung Kaufmann', 'Ausbildung Verwaltung', 'Ausbildung Fachangestellte']) {
    try {
      const r = await fetch(`https://de.jooble.org/api/${JOOBLE_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keywords, location: cfg.ort, radius: String(cfg.umkreis) }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      for (const s of data.jobs || []) {
        add({
          id: 'jo-' + s.id,
          titel: clean(s.title),
          beruf: clean(s.title),
          arbeitgeber: clean(s.company) || 'Firma siehe Anzeige',
          ort: clean(s.location),
          entfernung: null,
          veroeffentlicht: s.updated,
          beschreibung: clean(s.snippet).slice(0, 600),
          link: s.link,
          source: 'Jooble',
        });
        n++;
      }
    } catch (e) { console.log(`Jooble "${keywords}": ${e.message}`); }
  }
  if (n) okSources++;
  console.log(`Jooble: ${n} Treffer (vor Filter)`);
}

/* Zusammenführen: firstSeen behalten, damit die App weiß, was wirklich neu ist */
let old = { jobs: [] };
try { old = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
if (!okSources) {
  console.log('Keine Quelle hat geantwortet. Alte Liste bleibt stehen.');
  process.exit(0);
}
const oldMap = new Map((old.jobs || []).map(j => [j.id, j]));
const jobs = [...found.values()].map(({ _dup, ...j }) => {
  const o = oldMap.get(j.id) || {};
  return {
    ...j,
    email: j.email || o.email || '',
    kontakt: j.kontakt || o.kontakt || '',
    telefon: j.telefon || o.telefon || '',
    beschreibung: j.beschreibung || o.beschreibung || '',
    link: typeof j.link === 'string' && j.link.startsWith('https://') ? j.link : '',
    firstSeen: o.firstSeen || today,
    _detailTried: o._detailTried || false,
    _d2: o._d2 || 0,
  };
});

/* Details nachladen: Anzeigentext (für die KI) und E-Mail-Adresse für die Bewerbung.
   Nur für Stellen, bei denen das noch nie versucht wurde, max. 250 pro Morgen. */
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BAD_MAIL = /(noreply|no-reply|datenschutz|privacy|example|sentry|wix|\.png|\.jpg|arbeitsagentur\.de)/i;
const pickEmail = text => (String(text).match(EMAIL_RE) || []).find(m => !BAD_MAIL.test(m)) || '';
async function getText(url, opts = {}) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal, redirect: 'follow' });
    return r.ok ? await r.text() : '';
  } catch { return ''; } finally { clearTimeout(t); }
}
// Ansprechpartner und Telefon aus dem Anzeigentext holen
const PHONE_RE = /(?:\+49|0)[\d][\d \/\-()]{6,18}\d/;
function pickContact(text) {
  const t = String(text || '');
  // alle Stellen mit Ansprechpartner/Kontakt/Rückfragen prüfen, die letzte mit Telefon oder Name gewinnt
  let part = '';
  for (const m of t.matchAll(/Ansprech|Kontakt|Rückfragen|Fragen\?/gi)) {
    const p = t.slice(m.index, m.index + 400);
    if (PHONE_RE.test(p) || /(?:Frau|Herr)\s+[A-ZÄÖÜ]|[•*]\s*[A-ZÄÖÜ][\wäöüß-]+\s+[A-ZÄÖÜ]/.test(p)) part = p;
  }
  const tel = (part.match(PHONE_RE) || t.match(/(?:Tel\.?|Telefon)[:\s]*((?:\+49|0)[\d][\d \/\-()]{6,18}\d)/i) || [])[0] || '';
  const m1 = part.match(/(?:Frau|Herr)\s+[A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?/);
  const m2 = part.match(/[•*]\s*([A-ZÄÖÜ][\wäöüß-]+\s+[A-ZÄÖÜ][\wäöüß-]+)/);
  const name = m1 ? m1[0] : m2 ? m2[1] : '';
  return { tel: tel.replace(/^(Tel\.?|Telefon)[:\s]*/i, '').trim(), name: String(name).trim() };
}
let tried = 0, mails = 0;
for (const j of jobs) {
  // Neu: Stellen ohne E-Mail einmal erneut anschauen, um Ansprechpartner zu finden
  if (j._detailTried && j._d2 !== 3 && !j.email && !j.telefon && tried < 600) j._detailTried = false;
  if (j._detailTried || tried >= 600) continue;
  j._detailTried = true; j._d2 = 3; tried++;
  if (j.source === 'Arbeitsagentur') {
    const ref = j.id.replace(/^ba-/, '');
    const b64 = Buffer.from(ref).toString('base64');
    let raw = '';
    for (const u of [
      `https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobdetails/${b64}`,
      `https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v3/jobdetails/${b64}`,
    ]) {
      raw = await getText(u, { headers: { 'X-API-Key': 'jobboerse-jobsuche', Accept: 'application/json', 'User-Agent': UA } });
      if (raw) break;
    }
    if (raw) {
      try {
        const d = JSON.parse(raw);
        const desc = clean(d.stellenangebotsBeschreibung || d.stellenbeschreibung || d.beschreibung || '');
        if (desc && !j.beschreibung) j.beschreibung = desc.slice(0, 1500);
        const c = pickContact(desc);
        if (c.tel && !j.telefon) j.telefon = c.tel;
        if (c.name && !j.kontakt) j.kontakt = c.name;
      } catch {}
      j.email = j.email || pickEmail(raw);
    }
  }
  // Externe Anzeige (Firmenseite) nach einer E-Mail-Adresse durchsuchen
  if (!j.email && j.link && !/arbeitsagentur\.de|adzuna|jooble/.test(j.link)) {
    j.email = pickEmail(await getText(j.link, { headers: { 'User-Agent': 'Mozilla/5.0 (Ausbildungssuche, privat)' } }));
  }
  if (!j.email && j.beschreibung) j.email = pickEmail(j.beschreibung);
  if (j.email) mails++;
  await new Promise(r => setTimeout(r, 300));
}
console.log(`Details: ${tried} Anzeigen angeschaut, ${mails} E-Mail-Adressen gefunden`);
const neu = jobs.filter(j => j.firstSeen === today).length;
await writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), ort: cfg.ort, umkreis: cfg.umkreis, anzahl: jobs.length, neu, jobs }, null, 1) + '\n');
console.log(`Fertig: ${jobs.length} Stellen, davon ${neu} neu.`);

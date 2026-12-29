// Merlin · Patrón del dólar futuro (solo administrador)
//
// - GET  /?stoken=...            página del patrón (ofuscada). Solo entra el administrador de Merlin.
// - GET  /api/datos?stoken=...   base de datos: velas de 1 min de cada mes + el patrón vigente.
// - POST /api/velas              el Merlin ROFEX Bot manda las velas del contrato del mes en curso
//                                (Authorization: Bearer CLAVE_ROFEXBOT). Se guardan por día: un día que
//                                vuelve a llegar reemplaza al anterior.
//
// Variables en Railway:
//   CLAVE_ROFEXBOT : clave compartida con el ROFEX Bot (allá: CLAVE_PATRON). Sin ella, nadie escribe.
//   DATA_DIR       : carpeta de un volumen de Railway (p. ej. /data). Ahí quedan los días que manda el bot.
//                    Sin volumen, lo que llega se pierde en cada deploy (queda solo la base del repo).
//   ADMINS         : opcional, usuarios de Merlin además de los que Supabase marca como administrador.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const BASE_REPO = path.join(AQUI, 'data');                  // base cargada en el repo (solo lectura)
const DATA_DIR = process.env.DATA_DIR || '';                // volumen: días nuevos
const CLAVE = (process.env.CLAVE_ROFEXBOT || '').trim();
const ADMINS = new Set(String(process.env.ADMINS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const PORT = process.env.PORT || 3000;

const SUPABASE_URL  = 'https://zqnxkgqalhhybcnzgjfk.supabase.co';
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpxbnhrZ3FhbGhoeWJjbnpnamZrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg5Mzk3MDEsImV4cCI6MjA5NDUxNTcwMX0.GD0RHfLGzplLhL1E-_GUHh3HXSNsZsvFi436wcm2tD4';

function igualSeguro(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ─── Administrador: el mismo chequeo que el botón Suscriptores del portal (rpc es_admin) ─────────────
const _admin = new Map();   // token → { ok, ts }  (caché de 2 min)
async function supa(fn, body) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw new Error('supabase ' + r.status);
  return r.json();
}
async function esAdmin(tok) {
  if (!tok || typeof tok !== 'string' || tok.length > 200) return false;
  const c = _admin.get(tok);
  if (c && Date.now() - c.ts < 120000) return c.ok;
  let ok = false;
  try {
    ok = (await supa('es_admin', { p_token: tok })) === true;
    if (!ok && ADMINS.size) {
      const u = await supa('session_username', { p_token: tok });
      ok = !!u && ADMINS.has(String(u).toLowerCase());
    }
  } catch (e) {
    if (c) return c.ok;
    console.warn('[ADMIN]', e.message);
  }
  _admin.set(tok, { ok, ts: Date.now() });
  if (_admin.size > 5000) _admin.clear();
  return ok;
}
function token(req) {
  const h = req.headers.authorization || '';
  return (typeof req.query.stoken === 'string' && req.query.stoken) || (h.startsWith('Bearer ') ? h.slice(7).trim() : '');
}

// ─── Base de datos ──────────────────────────────────────────────────────────────────────────────────
// Un archivo por contrato: data/meses/DLR_ENE27.json = { contrato, dias: { 'AAAA-MM-DD': [[min,o,h,l,c,v], ...] } }
// (min = minutos del día, hora de Argentina). El volumen pisa a la base del repo día por día.
const RE_LABEL = /^(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\d{2}$/;
function leer(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } }
function mes(label) {
  const base = leer(path.join(BASE_REPO, 'meses', `DLR_${label}.json`));
  const vol = DATA_DIR ? leer(path.join(DATA_DIR, 'meses', `DLR_${label}.json`)) : null;
  if (!base && !vol) return null;
  const dias = { ...(base?.dias || {}), ...(vol?.dias || {}) };
  return { contrato: `DLR/${label}`, dias: Object.fromEntries(Object.keys(dias).sort().map(d => [d, dias[d]])) };
}
function labels() {
  const s = new Set();
  for (const dir of [path.join(BASE_REPO, 'meses'), DATA_DIR && path.join(DATA_DIR, 'meses')].filter(Boolean)) {
    try { for (const f of fs.readdirSync(dir)) { const m = /^DLR_(\w+)\.json$/.exec(f); if (m && RE_LABEL.test(m[1])) s.add(m[1]); } } catch {}
  }
  return [...s];
}
function patronVigente() {
  const dir = path.join(BASE_REPO, 'patrones');
  const MESES = ['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
  const orden = l => +l.slice(3) * 12 + MESES.indexOf(l.slice(0, 3));
  const fs_ = fs.readdirSync(dir).map(f => /^(\w+)\.json$/.exec(f)?.[1]).filter(l => l && RE_LABEL.test(l)).sort((a, b) => orden(a) - orden(b));
  return fs_.length ? leer(path.join(dir, fs_[fs_.length - 1] + '.json')) : null;
}

// Respuesta armada una vez y guardada comprimida; se rearma cuando llegan velas nuevas
let _cache = null;
function datos() {
  if (_cache) return _cache;
  const patron = patronVigente();
  const meses = {};
  for (const l of labels()) meses[l] = mes(l).dias;
  const json = JSON.stringify({ patron, meses, actualizado: new Date().toISOString() });
  _cache = { json, gz: zlib.gzipSync(json) };
  return _cache;
}

// ─── Servidor ───────────────────────────────────────────────────────────────────────────────────────
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

app.get('/health', (req, res) => res.json({ ok: true }));

const NO_AUT = '<!DOCTYPE html><html><body style="background:#0a0c0f;color:#aaa;font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div>Solo el administrador de Merlin puede ver esta página.</div></body></html>';

app.get('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!(await esAdmin(token(req)))) return res.status(401).type('html').send(NO_AUT);
  res.sendFile(path.join(AQUI, 'index.html'));
});

app.get('/api/datos', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!(await esAdmin(token(req)))) return res.status(401).json({ ok: false });
  const d = datos();
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    return res.set({ 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }).send(d.gz);
  }
  res.type('json').send(d.json);
});

// El ROFEX Bot: { contrato: 'ENE27', dias: { 'AAAA-MM-DD': [[min,o,h,l,c,v], ...] } }
app.post('/api/velas', (req, res) => {
  const h = req.headers.authorization || '';
  if (!CLAVE || !h.startsWith('Bearer ') || !igualSeguro(h.slice(7).trim(), CLAVE)) return res.status(401).json({ ok: false });
  if (!DATA_DIR) return res.status(503).json({ ok: false, msg: 'Falta DATA_DIR (volumen)' });
  const { contrato, dias } = req.body || {};
  if (!RE_LABEL.test(String(contrato)) || !dias || typeof dias !== 'object') return res.status(400).json({ ok: false, msg: 'Datos inválidos' });
  const limpio = {};
  for (const [d, velas] of Object.entries(dias)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Array.isArray(velas) || !velas.length) continue;
    const v = velas.filter(x => Array.isArray(x) && x.length >= 5 && x.slice(0, 5).every(Number.isFinite))
      .map(x => [x[0], x[1], x[2], x[3], x[4], Number.isFinite(x[5]) ? x[5] : 0]).sort((a, b) => a[0] - b[0]);
    if (v.length) limpio[d] = v;
  }
  if (!Object.keys(limpio).length) return res.json({ ok: true, guardados: [] });
  const dir = path.join(DATA_DIR, 'meses');
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, `DLR_${contrato}.json`);
  const previo = leer(p) || { contrato: `DLR/${contrato}`, dias: {} };
  Object.assign(previo.dias, limpio);
  fs.writeFileSync(p + '.tmp', JSON.stringify(previo));
  fs.renameSync(p + '.tmp', p);
  _cache = null;
  console.log(`[VELAS] ${contrato}: ${Object.keys(limpio).join(', ')}`);
  res.json({ ok: true, guardados: Object.keys(limpio) });
});

app.use((req, res) => res.status(404).send('No encontrado'));

app.listen(PORT, () => console.log(`Patrón del dólar en :${PORT} · volumen: ${DATA_DIR || '(sin volumen)'}`));

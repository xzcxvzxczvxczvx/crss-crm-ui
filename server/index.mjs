// Local CRM API over the LOCAL copy data/crm.db. react-admin (simple-rest) shape.
//
// SAFETY: writes go ONLY to data/crm.db (a local copy). The server hard-refuses to open
// any path that is not crss-crm-ui/data/crm.db unless CRM_ALLOW_ANY_DB=1 (tests use a temp copy).
// NEVER live Neon, NEVER ../crm/crm.db. Set READ_ONLY=1 to force the legacy read-only behaviour.
import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.CRM_DB || path.resolve(__dirname, '../data/crm.db');
const PORT = Number(process.env.PORT || 8787);
const READ_ONLY = process.env.READ_ONLY === '1';

// Guard: only ever open the local copy (tests pass CRM_ALLOW_ANY_DB=1 with a temp file).
const resolved = path.resolve(DB_PATH).replace(/\\/g, '/');
if (!resolved.endsWith('/crss-crm-ui/data/crm.db') && process.env.CRM_ALLOW_ANY_DB !== '1') {
  console.error(`[api] REFUSING to open ${resolved} — not crss-crm-ui/data/crm.db`);
  process.exit(1);
}

const db = new DatabaseSync(DB_PATH, { readOnly: READ_ONLY });
if (!READ_ONLY) { try { db.exec('PRAGMA journal_mode=WAL'); } catch {} }

// -------- session token (HMAC-signed, backend-agnostic) --------
// Mirrors the workspace unified-accounts session: payload {id, v(session_ver), exp} + HMAC.
// A real Cloudflare backend can verify/issue the same shape.
function secret() {
  return 'crss-crm-ui:' + (process.env.SESSION_SECRET || 'dev-only-local-secret');
}
const sign = (v) => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
function issueToken(acct) {
  const payload = Buffer.from(JSON.stringify({
    id: acct.id, v: Number(acct.session_ver) || 0, exp: Date.now() + 12 * 3600e3,
  })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function verifyToken(token) {
  if (!token) return null;
  const [payload, sig] = String(token).split('.');
  if (!payload || !sig) return null;
  const good = sign(payload);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  let c;
  try { c = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!c.exp || c.exp < Date.now()) return null;
  const acct = db.prepare(`SELECT id, username, name, is_admin, active, session_ver,
    does_assigned, does_prospecting, does_inbound, does_project_work, is_project_manager
    FROM accounts WHERE id = ?`).get(c.id);
  if (!acct || !acct.active || (Number(acct.session_ver) || 0) !== c.v) return null;
  return acct;
}
function currentUser(req) {
  const h = req.headers['authorization'] || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? verifyToken(m[1]) : null;
}

// Role model (mirrors the current CRM employees role flags). `does_assigned` defaults true.
function hasSales(acct) {
  return !!(acct.is_admin) || Number(acct.does_assigned) !== 0 || !!acct.does_prospecting || !!acct.does_inbound;
}
function hasProjects(acct) {
  return !!(acct.is_admin) || !!acct.does_project_work || !!acct.is_project_manager;
}
function isPM(acct) { return !!(acct.is_admin) || !!acct.is_project_manager; }
function rolesFor(acct) {
  return { sales: hasSales(acct), projects: hasProjects(acct), pm: isPM(acct), admin: !!acct.is_admin };
}

// -------- resource config --------
const RESOURCES = {
  leads: {
    table: 'leads',
    cols: ['id', 'business', 'contact', 'phone', 'email', 'industry', 'city', 'source',
      'owner', 'status', 'next_followup', 'deal_value', 'notes', 'created', 'updated',
      'dataset', 'niche', 'category', 'website', 'textable', 'fit', 'checked', 'tags'],
    search: ['business', 'contact', 'phone', 'email', 'city', 'industry', 'category', 'website'],
    touchUpdated: 'updated',
  },
  companies: {
    table: 'companies',
    cols: ['id', 'name', 'industry', 'city', 'website', 'phone', 'employees', 'status', 'owner', 'notes', 'created', 'updated'],
    search: ['name', 'industry', 'city', 'website', 'phone'],
    touchUpdated: 'updated',
  },
  staff: {
    table: 'staff',
    cols: ['id', 'name', 'username', 'email', 'phone', 'role', 'is_executive', 'active', 'created'],
    search: ['name', 'username', 'email', 'role'],
  },
  calls: {
    table: 'calls',
    cols: ['id', 'lead_id', 'caller', 'outcome', 'note', 'at'],
    search: ['caller', 'outcome', 'note'],
  },
  activity: {
    table: 'activity',
    cols: ['id', 'lead_id', 'kind', 'body', 'actor', 'at'],
    search: ['body', 'actor', 'kind'],
  },
};

// -------- workspace hub config (mirrors crss-cloudflare/workspace roles.js + worker.js) --------
const CALENDAR_BASE = process.env.CALENDAR_ORIGIN || 'https://calendar.getcrss.com';
const MAIL_URL = process.env.MAIL_URL || 'https://mail.getcrss.com';
const RESERVED_SLUGS = new Set([
  'api', 'app', 'apps', 'admin', 'settings', 'login', 'logout', 'book', 'booking', 'bookings',
  'calendar', 'cal', 'www', 'static', 'assets', 'public', 'favicon', 'robots', 'sitemap', 'about',
  'help', 'support', 'me', 'user', 'users', 'account', 'accounts', 'health', '_app',
]);
function cleanSlug(raw) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!s) return '';
  if (!/^[a-z0-9](?:[a-z0-9-]{1,30})[a-z0-9]$/.test(s)) return null;
  if (s.includes('--')) return null;
  if (RESERVED_SLUGS.has(s)) return null;
  return s;
}
function cleanCalendarUrl(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  return u.toString();
}
// Tiles the signed-in account sees. CRM is internal (opens this app's /leads); Calendar wraps the
// account's own saved link; Mail is external; the Admin area is admin-only.
function tilesFor(acct, calendarUrl) {
  const tiles = [
    { key: 'crm', name: 'CRM', desc: 'Leads, pipeline & projects', icon: 'R', internal: '/crm' },
    { key: 'calendar', name: 'Calendar', desc: 'Your calendar', icon: 'C', self: true, href: calendarUrl || '' },
    { key: 'mail', name: 'Mail', desc: 'Zoho inbox', icon: 'M', href: MAIL_URL, external: true },
    { key: 'settings', name: 'Settings', desc: 'Preferences & account', icon: '⚙', internal: '/settings' },
  ];
  if (acct && acct.is_admin) {
    tiles.push({ key: 'admin', name: 'Admin', desc: 'Team & accounts', icon: 'A', internal: '/workspace/admin' });
  }
  return tiles;
}
function calendarUrlFor(id) {
  const row = db.prepare('SELECT calendar_url FROM account_settings WHERE account_id = ?').get(Number(id));
  return row && row.calendar_url ? String(row.calendar_url) : '';
}
function slugFor(id) {
  const row = db.prepare('SELECT slug FROM calendar_slug WHERE account_id = ?').get(Number(id));
  return row && row.slug ? String(row.slug) : '';
}
function slugTakenByOther(slug, id) {
  const row = db.prepare('SELECT account_id FROM calendar_slug WHERE lower(slug) = ? LIMIT 1').get(slug);
  return !!(row && Number(row.account_id) !== Number(id));
}

// ======================================================================
// Step 2 helpers: bookings, sale cycle, contracts, projects.
// Mirrors crss-crm-cf lib/crmdb.js + projectsdb.js + db.js semantics over node:sqlite.
// ======================================================================
const now = () => new Date().toISOString();

const LOST_REASONS = {
  price: 'price / budget',
  competitor: 'went with a competitor',
  no_response: 'no response / ghosted',
  not_decision_maker: 'not the decision maker',
  timing: 'timing / not now',
  no_need: 'no perceived need',
  bad_fit: 'bad fit',
  other: 'other',
};

function logStage(leadId, actor, actorType, field, oldVal, newVal) {
  db.prepare('INSERT INTO stage_history (lead_id, actor, actor_type, field, old_value, new_value, at) VALUES (?,?,?,?,?,?,?)')
    .run(Number(leadId), actor || '', actorType || 'rep', field || '', oldVal == null ? '' : String(oldVal), newVal == null ? '' : String(newVal), now());
}

// Load a lead scoped to an owner. me=null -> any lead (admin). Returns row or null.
function ownLead(id, me) {
  if (me == null) return db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(id)) || null;
  return db.prepare('SELECT * FROM leads WHERE id = ? AND owner = ?').get(Number(id), me) || null;
}

const stepsOf = (leadId) =>
  db.prepare('SELECT * FROM lead_steps WHERE lead_id = ? ORDER BY position, id').all(Number(leadId));

function upsertRepStep(owner, name) {
  const nm = String(name || '').trim().slice(0, 300);
  if (!owner || !nm) return { added: false, name: nm };
  const existing = db.prepare('SELECT id FROM rep_steps WHERE owner = ? AND lower(name) = lower(?)').get(owner, nm);
  if (existing) { db.prepare('UPDATE rep_steps SET used_at = ? WHERE id = ?').run(now(), existing.id); return { added: false, name: nm }; }
  db.prepare('INSERT INTO rep_steps (owner, name, used_at) VALUES (?,?,?)').run(owner, nm, now());
  return { added: true, name: nm };
}
const repStepNames = (owner) =>
  db.prepare('SELECT name FROM rep_steps WHERE owner = ? ORDER BY used_at DESC, name LIMIT 500').all(owner).map((r) => r.name);

// cycleLeads: in-cycle leads with their steps attached.
function cycleLeads(me) {
  const where = me == null ? "owner <> '' AND owner IS NOT NULL AND in_cycle = 1"
    : 'owner = ? AND in_cycle = 1';
  const rows = me == null
    ? db.prepare(`SELECT id, business, contact, owner, current_step_id, updated, stage_changed_at FROM leads WHERE ${where} ORDER BY stage_changed_at DESC, id`).all()
    : db.prepare(`SELECT id, business, contact, owner, current_step_id, updated, stage_changed_at FROM leads WHERE ${where} ORDER BY stage_changed_at DESC, id`).all(me);
  return rows.map((l) => ({ ...l, owner_name: l.owner, steps: stepsOf(l.id) }));
}

function cycleReps() {
  const rows = db.prepare(`SELECT owner, COUNT(*) AS leads,
      SUM(CASE WHEN cycle_outcome='won' THEN 1 ELSE 0 END) AS won,
      SUM(CASE WHEN cycle_outcome='lost' THEN 1 ELSE 0 END) AS lost
    FROM leads WHERE owner <> '' AND owner IS NOT NULL AND (in_cycle = 1 OR cycle_outcome IS NOT NULL)
    GROUP BY owner ORDER BY owner`).all();
  return rows.map((r) => ({ ...r, owner_name: r.owner,
    in_cycle: db.prepare('SELECT COUNT(*) n FROM leads WHERE owner=? AND in_cycle=1').get(r.owner).n }));
}

function cycleCandidates(me, search) {
  const like = `%${search || ''}%`;
  const base = "in_cycle = 0 AND cycle_outcome IS NULL AND owner <> '' AND owner IS NOT NULL";
  const sCond = search ? ' AND (business LIKE ? OR contact LIKE ? OR phone LIKE ? OR city LIKE ?)' : '';
  const sql = `SELECT id, business, contact, phone, city, owner, category, status FROM leads WHERE ${base}${me == null ? '' : ' AND owner = ?'}${sCond} ORDER BY id DESC LIMIT 50`;
  const params = [];
  if (me != null) params.push(me);
  if (search) params.push(like, like, like, like);
  return db.prepare(sql).all(...params);
}

function repClients(me, search) {
  const like = `%${search || ''}%`;
  const base = "owner <> '' AND owner IS NOT NULL";
  const sCond = search ? ' AND (business LIKE ? OR contact LIKE ? OR phone LIKE ? OR city LIKE ?)' : '';
  const sql = `SELECT id, business, contact, phone, city, owner, category FROM leads WHERE ${base}${me == null ? '' : ' AND owner = ?'}${sCond} ORDER BY id DESC LIMIT 200`;
  const params = [];
  if (me != null) params.push(me);
  if (search) params.push(like, like, like, like);
  return db.prepare(sql).all(...params);
}

function closedLeads(me, outcome) {
  const out = outcome === 'lost' ? 'lost' : 'won';
  const sql = `SELECT * FROM leads WHERE cycle_outcome = ?${me == null ? '' : ' AND owner = ?'} ORDER BY cycle_outcome_at DESC LIMIT 1000`;
  const rows = me == null ? db.prepare(sql).all(out) : db.prepare(sql).all(out, me);
  return rows.map((l) => { let reasons = []; try { reasons = JSON.parse(l.cycle_outcome_reasons || '[]'); } catch {} return { ...l, reasons }; });
}

function leadStepsPayload(id, me) {
  const lead = ownLead(id, me);
  if (!lead) return null;
  const owner_history = db.prepare('SELECT actor, actor_type, field, old_value, new_value, at FROM stage_history WHERE lead_id = ? AND field = ? ORDER BY at DESC').all(Number(id), 'owner');
  return { lead: { id: lead.id, business: lead.business, in_cycle: lead.in_cycle, current_step_id: lead.current_step_id }, owner: lead.owner, steps: stepsOf(id), owner_history };
}

function clientHistory(id, me) {
  const lead = ownLead(id, me);
  if (!lead) return null;
  const history = db.prepare('SELECT actor, actor_type, field, old_value, new_value, at FROM stage_history WHERE lead_id = ? ORDER BY at DESC LIMIT 500').all(Number(id));
  return { lead: { id: lead.id, business: lead.business, owner: lead.owner }, history };
}

// ----- sale-cycle mutating ops -----
function putInCycle(id, me, actor, actorType) {
  const lead = ownLead(id, me); if (!lead) return null;
  if (lead.in_cycle) return { lead, already: true };
  db.prepare('UPDATE leads SET in_cycle=1, stage_changed_at=?, updated=? WHERE id=?').run(now(), now(), lead.id);
  logStage(lead.id, actor, actorType, 'cycle', '', 'added');
  return { lead, already: false };
}
function removeFromCycle(id, me, actor, actorType) {
  const lead = ownLead(id, me); if (!lead) return null;
  if (!lead.in_cycle) return { lead, already: true };
  db.prepare('UPDATE leads SET in_cycle=0, updated=? WHERE id=?').run(now(), lead.id);
  logStage(lead.id, actor, actorType, 'cycle', 'in cycle', 'removed');
  return { lead, already: false };
}
function markCycleOutcome({ id, me, outcome, reasons, note, actor, actorType }) {
  const lead = ownLead(id, me); if (!lead) return { notFound: true };
  if (outcome !== 'won' && outcome !== 'lost') return { error: "outcome must be 'won' or 'lost'" };
  const nt = String(note == null ? '' : note).slice(0, 5000).trim();
  let reasonJson = null;
  if (outcome === 'lost') {
    let codes = Array.isArray(reasons) ? reasons.filter((c) => Object.prototype.hasOwnProperty.call(LOST_REASONS, c)) : [];
    codes = [...new Set(codes)];
    if (!codes.length) return { error: "pick at least one reason you couldn't close" };
    if (codes.includes('other') && !nt) return { error: "a note is required when the reason is 'other'" };
    reasonJson = JSON.stringify(codes);
  }
  const status = outcome === 'won' ? 'won' : lead.status;
  db.prepare(`UPDATE leads SET in_cycle=0, cycle_outcome=?, cycle_outcome_at=?, cycle_outcome_by=?, cycle_outcome_by_type=?,
    cycle_outcome_reasons=?, cycle_outcome_note=?, status=?, updated=? WHERE id=?`)
    .run(outcome, now(), String(actor || '').slice(0, 200), actorType, reasonJson, nt, status, now(), lead.id);
  if (outcome === 'lost') {
    let codes = JSON.parse(reasonJson);
    logStage(lead.id, actor, actorType, 'cycle_outcome', '', "couldn't close (" + codes.join(', ') + ')');
  } else {
    logStage(lead.id, actor, actorType, 'cycle_outcome', '', 'closed');
    ensureProjectForClosedLead(lead.id, actor);
  }
  return { lead, outcome, reasons: reasonJson ? JSON.parse(reasonJson) : [], note: nt };
}
function reopenCycle(id, me, actor, actorType) {
  const lead = ownLead(id, me); if (!lead) return null;
  if (!lead.cycle_outcome) return { lead, already: true };
  const was = lead.cycle_outcome;
  db.prepare(`UPDATE leads SET in_cycle=1, cycle_outcome=NULL, cycle_outcome_at=NULL, cycle_outcome_by=NULL,
    cycle_outcome_by_type=NULL, cycle_outcome_reasons=NULL, cycle_outcome_note=NULL, updated=? WHERE id=?`).run(now(), lead.id);
  logStage(lead.id, actor, actorType, 'cycle_outcome', was === 'won' ? 'closed' : "couldn't close", 'reopened');
  return { lead, already: false };
}
function startNewSalesCycle(id, me, actor, actorType) {
  const lead = ownLead(id, me); if (!lead) return null;
  const seq = (Number(lead.sale_cycle_seq) || 0) + 1;
  db.prepare(`UPDATE leads SET sale_cycle_seq=?, in_cycle=1, cycle_outcome=NULL, cycle_outcome_at=NULL,
    cycle_outcome_by=NULL, cycle_outcome_by_type=NULL, cycle_outcome_reasons=NULL, cycle_outcome_note=NULL,
    current_step_id=NULL, stage_changed_at=?, updated=? WHERE id=?`).run(seq, now(), now(), lead.id);
  db.prepare('DELETE FROM lead_steps WHERE lead_id = ?').run(lead.id);
  logStage(lead.id, actor, actorType, 'cycle', '', 'new cycle #' + seq);
  return { lead, seq };
}

// steps
function stepAdd({ id, me, name, position }) {
  const lead = ownLead(id, me); if (!lead) return null;
  const nm = String(name || '').slice(0, 300);
  if (!nm) return { error: 'a step name is required' };
  let pos;
  if (position == null || position === '') {
    pos = (db.prepare('SELECT MAX(position) m FROM lead_steps WHERE lead_id=?').get(lead.id).m ?? -1) + 1;
  } else {
    pos = Math.max(0, Math.round(Number(position)));
    db.prepare('UPDATE lead_steps SET position = position + 1 WHERE lead_id=? AND position >= ?').run(lead.id, pos);
  }
  const info = db.prepare('INSERT INTO lead_steps (lead_id, position, name, done) VALUES (?,?,?,0)').run(lead.id, pos, nm);
  const step = db.prepare('SELECT * FROM lead_steps WHERE id=?').get(Number(info.lastInsertRowid));
  logStage(lead.id, me || 'admin', me == null ? 'admin' : 'rep', 'step_add', '', nm);
  upsertRepStep(lead.owner, nm);
  return { lead, step };
}
function stepRename({ id, me, stepId, name }) {
  const lead = ownLead(id, me); if (!lead) return null;
  const old = db.prepare('SELECT * FROM lead_steps WHERE id=? AND lead_id=?').get(Number(stepId), lead.id);
  if (!old) return { notFound: true };
  const nm = String(name || '').slice(0, 300);
  db.prepare('UPDATE lead_steps SET name=? WHERE id=?').run(nm, old.id);
  logStage(lead.id, me || 'admin', me == null ? 'admin' : 'rep', 'step_rename', old.name, nm);
  upsertRepStep(lead.owner, nm);
  return { lead, step: db.prepare('SELECT * FROM lead_steps WHERE id=?').get(old.id) };
}
function stepMove({ id, me, order }) {
  const lead = ownLead(id, me); if (!lead) return null;
  const valid = new Set(stepsOf(lead.id).map((s) => s.id));
  const clean = (Array.isArray(order) ? order : []).map(Number).filter((x) => valid.has(x));
  clean.forEach((sid, i) => db.prepare('UPDATE lead_steps SET position=? WHERE id=?').run(i, sid));
  logStage(lead.id, me || 'admin', me == null ? 'admin' : 'rep', 'step_move', '', 'reordered');
  return { lead, order: clean };
}
function stepDelete({ id, me, stepId }) {
  const lead = ownLead(id, me); if (!lead) return null;
  const old = db.prepare('SELECT * FROM lead_steps WHERE id=? AND lead_id=?').get(Number(stepId), lead.id);
  if (!old) return { notFound: true };
  if (lead.current_step_id === old.id) db.prepare('UPDATE leads SET current_step_id=NULL WHERE id=?').run(lead.id);
  db.prepare('DELETE FROM lead_steps WHERE id=?').run(old.id);
  stepsOf(lead.id).forEach((s, i) => db.prepare('UPDATE lead_steps SET position=? WHERE id=?').run(i, s.id));
  logStage(lead.id, me || 'admin', me == null ? 'admin' : 'rep', 'step_delete', old.name, '');
  return { lead };
}
function stepNotes({ id, me, stepId, notes }) {
  const lead = ownLead(id, me); if (!lead) return null;
  const old = db.prepare('SELECT * FROM lead_steps WHERE id=? AND lead_id=?').get(Number(stepId), lead.id);
  if (!old) return { notFound: true };
  const nt = String(notes == null ? '' : notes).slice(0, 4000);
  db.prepare('UPDATE lead_steps SET notes=? WHERE id=?').run(nt, old.id);
  logStage(lead.id, me || 'admin', me == null ? 'admin' : 'rep', 'step_notes', old.name, nt ? 'note set' : 'note cleared');
  return { lead, step: db.prepare('SELECT * FROM lead_steps WHERE id=?').get(old.id) };
}
function stepSetCurrent({ id, me, stepId }) {
  const lead = ownLead(id, me); if (!lead) return null;
  const cur = db.prepare('SELECT * FROM lead_steps WHERE id=? AND lead_id=?').get(Number(stepId), lead.id);
  if (!cur) return { notFound: true };
  stepsOf(lead.id).forEach((s) => db.prepare('UPDATE lead_steps SET done=? WHERE id=?').run(s.position < cur.position ? 1 : 0, s.id));
  db.prepare('UPDATE leads SET current_step_id=?, stage_changed_at=? WHERE id=?').run(cur.id, now(), lead.id);
  logStage(lead.id, me || 'admin', me == null ? 'admin' : 'rep', 'step_current', '', cur.name);
  return { lead, current: db.prepare('SELECT * FROM lead_steps WHERE id=?').get(cur.id) };
}
function editClient({ id, me, data, actor, actorType }) {
  const lead = ownLead(id, me); if (!lead) return null;
  const EDITABLE = ['next_step', 'next_followup', 'deal_value', 'notes'];
  const changes = {};
  for (const f of EDITABLE) {
    if (!Object.prototype.hasOwnProperty.call(data, f)) continue;
    let v = data[f];
    if (f === 'deal_value') v = Number(v) || 0;
    else v = String(v == null ? '' : v).slice(0, 5000);
    const old = lead[f] == null ? (f === 'deal_value' ? 0 : '') : lead[f];
    if (String(old) !== String(v)) {
      db.prepare(`UPDATE leads SET ${f}=?, updated=? WHERE id=?`).run(v, now(), lead.id);
      changes[f] = { from: old, to: v };
      logStage(lead.id, actor, actorType, f, old, v);
    }
  }
  return { id: lead.id, business: lead.business, changes };
}
function reassignClient({ id, owner, actor }) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(Number(id)); if (!lead) return null;
  const from = lead.owner || '';
  if (from === owner) return { id: lead.id, business: lead.business, from, to: owner, changed: false };
  db.prepare('UPDATE leads SET owner=?, updated=? WHERE id=?').run(owner, now(), lead.id);
  logStage(lead.id, actor, 'admin', 'owner', from || '(pool)', owner || '(pool)');
  return { id: lead.id, business: lead.business, from, to: owner, changed: true };
}

// ----- projects -----
function getProject(id) { return db.prepare('SELECT * FROM projects WHERE id=?').get(Number(id)) || null; }
function projectSteps(pid) { return db.prepare('SELECT * FROM project_steps WHERE project_id=? ORDER BY position, id').all(Number(pid)); }
function projectWorkers(pid) { return db.prepare('SELECT username, added_by, added_at FROM project_workers WHERE project_id=? ORDER BY username').all(Number(pid)); }
const isWorkerOnProject = (pid, username) => !!db.prepare('SELECT 1 FROM project_workers WHERE project_id=? AND username=?').get(Number(pid), String(username || '').toLowerCase());

function ensureProjectForClosedLead(leadId, by) {
  const id = Number(leadId) || 0; if (!id) return { created: false, project: null };
  const lead = db.prepare('SELECT id, business, deal_value, COALESCE(sale_cycle_seq,0) AS seq FROM leads WHERE id=?').get(id);
  if (!lead) return { created: false, project: null };
  const key = `${lead.id}:${lead.seq}`;
  const existing = db.prepare('SELECT * FROM projects WHERE cycle_key=?').get(key);
  if (existing) return { created: false, project: existing };
  const info = db.prepare("INSERT INTO projects (lead_id, cycle_key, title, deal_value, status) VALUES (?,?,?,?,'open')")
    .run(lead.id, key, lead.business || `Project ${lead.id}`, Number(lead.deal_value) || 0);
  return { created: true, project: getProject(Number(info.lastInsertRowid)) };
}

const projBusiness = (p) => {
  const lead = p.lead_id ? db.prepare('SELECT business, owner FROM leads WHERE id=?').get(p.lead_id) : null;
  return { business: (lead && lead.business) || p.title, client_owner: lead && lead.owner };
};
function listProjectsAsLeads({ me, isPM }) {
  let rows;
  if (isPM) rows = db.prepare('SELECT * FROM projects ORDER BY (completed_at IS NOT NULL), updated_at DESC LIMIT 5000').all();
  else rows = db.prepare(`SELECT p.* FROM projects p JOIN project_workers w ON w.project_id=p.id WHERE w.username=?
    ORDER BY (p.completed_at IS NOT NULL), p.updated_at DESC LIMIT 5000`).all(me);
  return rows.map((p) => ({ ...p, ...projBusiness(p), pm_name: p.pm_username, steps: projectSteps(p.id),
    can_edit: isPM && p.pm_username === me && !p.completed_at, can_manage: isPM && p.pm_username === me, completed: !!p.completed_at }));
}
function projectDetail(id) {
  const p = getProject(id); if (!p) return null;
  return { project: { ...p, ...projBusiness(p), pm_name: p.pm_username }, steps: projectSteps(p.id), workers: projectWorkers(p.id) };
}
function editProject({ id, data }) {
  const p = getProject(id); if (!p) return null;
  const EDITABLE = ['status', 'next_step', 'next_step_date', 'deal_value', 'notes', 'title'];
  const changes = {};
  for (const f of EDITABLE) {
    if (!Object.prototype.hasOwnProperty.call(data, f)) continue;
    let v = data[f];
    if (f === 'deal_value') v = Number(v) || 0;
    else if (f === 'next_step_date') v = /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : null;
    else v = String(v == null ? '' : v).slice(0, 5000);
    const old = p[f];
    if (String(old == null ? '' : old) !== String(v == null ? '' : v)) {
      db.prepare(`UPDATE projects SET ${f}=?, updated_at=? WHERE id=?`).run(v, now(), p.id);
      changes[f] = { from: old, to: v };
    }
  }
  return { id: p.id, changes };
}
function completeProject({ id, by }) {
  const p = getProject(id); if (!p) return null;
  if (p.completed_at) return { project: p, already: true };
  db.prepare("UPDATE projects SET completed_at=?, completed_by=?, status='complete', updated_at=? WHERE id=?").run(now(), by || '', now(), p.id);
  return { project: getProject(p.id), already: false };
}
function reopenProject({ id }) {
  const p = getProject(id); if (!p) return null;
  if (!p.completed_at) return { project: p, already: true };
  db.prepare("UPDATE projects SET completed_at=NULL, completed_by='', status='open', updated_at=? WHERE id=?").run(now(), p.id);
  return { project: getProject(p.id), already: false };
}
function touchProject(id) { db.prepare('UPDATE projects SET updated_at=? WHERE id=?').run(now(), Number(id)); }
function projStepAdd({ id, name, position, kind, assignee, due_date, workers, by }) {
  const p = getProject(id); if (!p) return null;
  const k = ['step', 'task', 'worker'].includes(kind) ? kind : 'step';
  let nm = String(name == null ? '' : name).slice(0, 300);
  if (k === 'worker' && !nm) nm = 'Workers assigned';
  const asg = k === 'task' ? String(assignee || '').toLowerCase() : '';
  if (k === 'task' && asg && !isWorkerOnProject(p.id, asg)) return { error: "that worker isn't on this project" };
  const wcsv = k === 'worker' ? [...new Set((Array.isArray(workers) ? workers : String(workers || '').split(',')).map((w) => String(w).trim().toLowerCase()).filter(Boolean))].join(',') : '';
  const dd = k === 'task' && /^\d{4}-\d{2}-\d{2}$/.test(String(due_date || '')) ? due_date : null;
  let pos;
  if (position == null || position === '') pos = (db.prepare('SELECT MAX(position) m FROM project_steps WHERE project_id=?').get(p.id).m ?? -1) + 1;
  else { pos = Math.max(0, Math.round(Number(position))); db.prepare('UPDATE project_steps SET position=position+1 WHERE project_id=? AND position>=?').run(p.id, pos); }
  const info = db.prepare(`INSERT INTO project_steps (project_id, position, name, kind, assignee, due_date, workers, created_by)
    VALUES (?,?,?,?,?,?,?,?)`).run(p.id, pos, nm, k, asg, dd, wcsv, by || '');
  if (k === 'worker' && wcsv) for (const un of wcsv.split(',')) db.prepare('INSERT OR IGNORE INTO project_workers (project_id, username, added_by) VALUES (?,?,?)').run(p.id, un, by || '');
  touchProject(p.id);
  return { project: p, step: db.prepare('SELECT * FROM project_steps WHERE id=?').get(Number(info.lastInsertRowid)) };
}
function getStep(pid, stepId) { return db.prepare('SELECT * FROM project_steps WHERE id=? AND project_id=?').get(Number(stepId), Number(pid)); }
function projStepRename({ id, stepId, name }) {
  const p = getProject(id); if (!p) return null; const s = getStep(p.id, stepId); if (!s) return { notFound: true };
  db.prepare('UPDATE project_steps SET name=?, updated_at=? WHERE id=?').run(String(name || '').slice(0, 300), now(), s.id);
  touchProject(p.id); return { step: db.prepare('SELECT * FROM project_steps WHERE id=?').get(s.id) };
}
function projStepMove({ id, order }) {
  const p = getProject(id); if (!p) return null;
  const valid = new Set(projectSteps(p.id).map((s) => s.id));
  const clean = (Array.isArray(order) ? order : []).map(Number).filter((x) => valid.has(x));
  clean.forEach((sid, i) => db.prepare('UPDATE project_steps SET position=? WHERE id=?').run(i, sid));
  touchProject(p.id); return { order: clean };
}
function projStepDelete({ id, stepId }) {
  const p = getProject(id); if (!p) return null; const s = getStep(p.id, stepId); if (!s) return { notFound: true };
  if (p.current_step_id === s.id) db.prepare('UPDATE projects SET current_step_id=NULL WHERE id=?').run(p.id);
  db.prepare('DELETE FROM project_steps WHERE id=?').run(s.id);
  projectSteps(p.id).forEach((x, i) => db.prepare('UPDATE project_steps SET position=? WHERE id=?').run(i, x.id));
  touchProject(p.id); return { project: p, deleted: s };
}
function projStepNotes({ id, stepId, notes }) {
  const p = getProject(id); if (!p) return null; const s = getStep(p.id, stepId); if (!s) return { notFound: true };
  db.prepare('UPDATE project_steps SET notes=?, updated_at=? WHERE id=?').run(String(notes == null ? '' : notes).slice(0, 4000), now(), s.id);
  touchProject(p.id); return { step: db.prepare('SELECT * FROM project_steps WHERE id=?').get(s.id) };
}
function projStepSetCurrent({ id, stepId }) {
  const p = getProject(id); if (!p) return null; const cur = getStep(p.id, stepId); if (!cur) return { notFound: true };
  projectSteps(p.id).filter((s) => s.kind !== 'task').forEach((s) => db.prepare('UPDATE project_steps SET done=? WHERE id=?').run(s.position < cur.position ? 1 : 0, s.id));
  db.prepare('UPDATE projects SET current_step_id=?, updated_at=? WHERE id=?').run(cur.id, now(), p.id);
  return { current: db.prepare('SELECT * FROM project_steps WHERE id=?').get(cur.id) };
}
function projStepEdit({ projectId, stepId, data, by }) {
  const p = getProject(projectId); if (!p) return null; const s = getStep(p.id, stepId); if (!s) return { notFound: true };
  const sets = [], params = [];
  if (s.kind === 'task') {
    if (Object.prototype.hasOwnProperty.call(data, 'assignee')) { const a = String(data.assignee || '').toLowerCase(); if (a && !isWorkerOnProject(p.id, a)) return { error: "that worker isn't on this project" }; sets.push('assignee=?'); params.push(a); }
    if (Object.prototype.hasOwnProperty.call(data, 'due_date')) { sets.push('due_date=?'); params.push(/^\d{4}-\d{2}-\d{2}$/.test(String(data.due_date || '')) ? data.due_date : null); }
    if (Object.prototype.hasOwnProperty.call(data, 'done')) { sets.push('done=?'); params.push(data.done ? 1 : 0); }
    if (Object.prototype.hasOwnProperty.call(data, 'name')) { sets.push('name=?'); params.push(String(data.name || '').slice(0, 300)); }
    if (Object.prototype.hasOwnProperty.call(data, 'notes')) { sets.push('notes=?'); params.push(String(data.notes || '').slice(0, 5000)); }
  } else if (s.kind === 'worker') {
    if (Object.prototype.hasOwnProperty.call(data, 'workers')) { const wcsv = [...new Set((Array.isArray(data.workers) ? data.workers : String(data.workers || '').split(',')).map((w) => String(w).trim().toLowerCase()).filter(Boolean))].join(','); sets.push('workers=?'); params.push(wcsv); for (const un of wcsv.split(',').filter(Boolean)) db.prepare('INSERT OR IGNORE INTO project_workers (project_id, username, added_by) VALUES (?,?,?)').run(p.id, un, by || ''); }
    if (Object.prototype.hasOwnProperty.call(data, 'name')) { sets.push('name=?'); params.push(String(data.name || '').slice(0, 300)); }
    if (Object.prototype.hasOwnProperty.call(data, 'notes')) { sets.push('notes=?'); params.push(String(data.notes || '').slice(0, 5000)); }
  } else {
    if (Object.prototype.hasOwnProperty.call(data, 'name')) { sets.push('name=?'); params.push(String(data.name || '').slice(0, 300)); }
    if (Object.prototype.hasOwnProperty.call(data, 'notes')) { sets.push('notes=?'); params.push(String(data.notes || '').slice(0, 5000)); }
  }
  if (sets.length) { db.prepare(`UPDATE project_steps SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...params, now(), s.id); touchProject(p.id); }
  return { step: db.prepare('SELECT * FROM project_steps WHERE id=?').get(s.id) };
}
function workerTaskUpdate({ stepId, username, data }) {
  const s = db.prepare('SELECT * FROM project_steps WHERE id=?').get(Number(stepId)); if (!s) return null;
  if (s.kind !== 'task' || s.assignee !== String(username || '').toLowerCase()) return { error: "that isn't one of your tasks" };
  const sets = [], params = [];
  if (Object.prototype.hasOwnProperty.call(data, 'done')) { sets.push('done=?'); params.push(data.done ? 1 : 0); }
  if (Object.prototype.hasOwnProperty.call(data, 'notes')) { sets.push('notes=?'); params.push(String(data.notes || '').slice(0, 5000)); }
  if (sets.length) { db.prepare(`UPDATE project_steps SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...params, now(), s.id); touchProject(s.project_id); }
  return { step: db.prepare('SELECT * FROM project_steps WHERE id=?').get(s.id), project_id: s.project_id };
}
function projectCalendar({ username, isPM }) {
  const items = [];
  const projs = db.prepare("SELECT * FROM projects WHERE next_step_date IS NOT NULL AND next_step_date <> ''").all();
  for (const p of projs) {
    const vis = isPM || isWorkerOnProject(p.id, username);
    if (!vis) continue;
    const { business } = projBusiness(p);
    items.push({ day: p.next_step_date, title: `${business}: ${p.next_step || 'follow-up'}`, kind: 'project' });
  }
  const tasks = db.prepare("SELECT ps.*, p.lead_id, p.title AS ptitle FROM project_steps ps JOIN projects p ON p.id=ps.project_id WHERE ps.kind='task' AND ps.due_date IS NOT NULL AND ps.due_date <> ''").all();
  for (const t of tasks) {
    const vis = isPM || t.assignee === username;
    if (!vis) continue;
    const { business } = projBusiness({ lead_id: t.lead_id, title: t.ptitle });
    items.push({ day: t.due_date, title: `${business}: ${t.name}`, kind: 'task' });
  }
  return items;
}
function findAccount(username) {
  return db.prepare(`SELECT username, name, is_admin, active, does_project_work, is_project_manager FROM accounts WHERE username=?`).get(String(username || '').toLowerCase()) || null;
}
function activeAccountUsernames() {
  return new Set(db.prepare('SELECT username FROM accounts WHERE active=1').all().map((r) => r.username));
}

// ----- contracts -----
const EXT_MIME = { pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain; charset=utf-8' };
const MAX_FILE = 4 * 1024 * 1024, MAX_NAME = 200;
function sanitizeName(name) {
  let s = String(name == null ? '' : name).replace(/[\x00-\x1f]/g, '').trim();
  s = s.split(/[\\/]/).pop();
  s = s.replace(/[^A-Za-z0-9 ._()\-]/g, '_').replace(/\s+/g, ' ').trim();
  return s.slice(0, MAX_NAME);
}
const extOf = (name) => { const m = /\.([A-Za-z0-9]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
const contractNodes = () => db.prepare('SELECT id, parent_id, name, created_by, created_at FROM contract_nodes ORDER BY name').all();
const contractFiles = () => db.prepare('SELECT id, node_id, filename, mime, size_bytes, uploaded_by, created_at FROM contract_files ORDER BY filename').all();
const getContractNode = (id) => db.prepare('SELECT * FROM contract_nodes WHERE id=?').get(Number(id)) || null;
function nodeDupExists(parentId, name, exceptId) {
  const row = parentId == null
    ? db.prepare('SELECT id FROM contract_nodes WHERE parent_id IS NULL AND lower(name)=lower(?)').get(name)
    : db.prepare('SELECT id FROM contract_nodes WHERE parent_id=? AND lower(name)=lower(?)').get(parentId, name);
  return !!(row && row.id !== exceptId);
}
function contractNodeContents(id) {
  const nodes = db.prepare('SELECT COUNT(*) n FROM contract_nodes WHERE parent_id=?').get(Number(id)).n;
  const files = db.prepare('SELECT COUNT(*) n FROM contract_files WHERE node_id=?').get(Number(id)).n;
  return { nodes, files };
}
function deleteNodeSubtree(id) {
  for (const c of db.prepare('SELECT id FROM contract_nodes WHERE parent_id=?').all(Number(id))) deleteNodeSubtree(c.id);
  db.prepare('DELETE FROM contract_files WHERE node_id=?').run(Number(id));
  db.prepare('DELETE FROM contract_nodes WHERE id=?').run(Number(id));
}
function nodeDescendants(id) {
  const map = new Map();
  for (const n of contractNodes()) { const k = n.parent_id == null ? 0 : n.parent_id; if (!map.has(k)) map.set(k, []); map.get(k).push(n.id); }
  const banned = new Set([id]); const stack = [id];
  while (stack.length) { const cur = stack.pop(); for (const c of (map.get(cur) || [])) if (!banned.has(c)) { banned.add(c); stack.push(c); } }
  return banned;
}

// ======================================================================
// Setter workflow (FEATURES §2): the dialer / lead queue, dial counts,
// the admin worker profile, and staff-unavailable blocks.
// Mirrors crss-crm-cf lib/routes/crm.js + lib/crmdb.js + unavailable.js + admin-worker.js semantics.
// ======================================================================
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const addDays = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const todayIso = () => new Date().toISOString().slice(0, 10);
const CLOSED = ['closed', 'not interested', 'dnc'];
// shared status list + outcome -> [new status, days until next call | 'keep' | null]
const DIAL_STATUSES = ['new', 'called', 'no answer', 'voicemail', 'callback', 'interested', 'booked', 'closed', 'not interested', 'dnc'];
const OUTCOMES = {
  'called': ['called', 'keep'], 'no answer': ['no answer', 1], 'voicemail': ['voicemail', 2],
  'callback': ['callback', 1], 'interested': ['interested', 2], 'booked': ['booked', null],
  'closed': ['closed', null], 'not interested': ['not interested', null], 'dnc': ['dnc', null],
};
const PIPELINES = ['assigned', 'prospecting', 'inbound'];
const normPipeline = (p) => (PIPELINES.includes(p) ? p : p === '' ? '' : 'assigned');
const LAST_CALLED = '(SELECT MAX(c.day) FROM calls c WHERE c.lead_id = l.id) AS last_called';

function spanWindow(from, to, today) {
  const f = isDay(from) ? from : '0000-01-01';
  const t = isDay(to) ? to : '9999-12-31';
  const lo = t >= today && today >= f ? '0000-01-01' : f;   // a window including today sweeps overdue follow-ups
  return { f, t, lo };
}

// the dialer "day" view: mode 'tocall' = not-yet-worked + due; 'called' = leads called in the window.
function dialDayView({ me, from, to, mode, ds, cat, pipeline, today }) {
  const { t, lo } = spanWindow(from, to, today);
  const pl = normPipeline(pipeline);
  if (mode === 'called') {
    const { f } = spanWindow(from, to, today);
    return db.prepare(`SELECT l.*, ${LAST_CALLED},
        (SELECT c.outcome FROM calls c WHERE c.lead_id = l.id AND c.day BETWEEN ? AND ?
           ORDER BY c.at DESC, c.id DESC LIMIT 1) AS day_outcome,
        (SELECT c.day FROM calls c WHERE c.lead_id = l.id AND c.day BETWEEN ? AND ?
           ORDER BY c.at DESC, c.id DESC LIMIT 1) AS day_called
      FROM leads l
      WHERE l.owner = ? AND (?='' OR l.dataset=?) AND (?='' OR l.category=?) AND (?='' OR l.pipeline=?)
        AND EXISTS (SELECT 1 FROM calls c WHERE c.lead_id = l.id AND c.day BETWEEN ? AND ?)
      ORDER BY day_called DESC, l.business LIMIT 3000`)
      .all(f, t, f, t, me, ds, ds, cat, cat, pl, pl, f, t);
  }
  // 'tocall' / default: due follow-ups that aren't closed.
  return db.prepare(`SELECT l.*, ${LAST_CALLED} FROM leads l
    WHERE l.owner = ? AND l.next_followup BETWEEN ? AND ? AND l.status NOT IN ('closed','not interested','dnc')
      AND (?='' OR l.dataset=?) AND (?='' OR l.category=?) AND (?='' OR l.pipeline=?)
    ORDER BY l.next_followup, l.business LIMIT 3000`)
    .all(me, lo, t, ds, ds, cat, cat, pl, pl);
}

function dialStatusView({ me, status, ds, cat, pipeline, today }) {
  const pl = normPipeline(pipeline);
  if (status === 'tocall') {
    return db.prepare(`SELECT l.*, ${LAST_CALLED} FROM leads l
      WHERE l.owner = ? AND l.status='new' AND (l.next_followup IS NULL OR l.next_followup <= ?)
        AND (?='' OR l.dataset=?) AND (?='' OR l.category=?) AND (?='' OR l.pipeline=?)
      ORDER BY l.next_followup, l.business LIMIT 5000`)
      .all(me, today, ds, ds, cat, cat, pl, pl);
  }
  return db.prepare(`SELECT l.*, ${LAST_CALLED} FROM leads l
    WHERE l.owner = ? AND l.status = ?
      AND (?='' OR l.dataset=?) AND (?='' OR l.category=?) AND (?='' OR l.pipeline=?)
    ORDER BY l.next_followup, l.business LIMIT 5000`)
    .all(me, String(status || ''), ds, ds, cat, cat, pl, pl);
}

function dialAllLeads({ me, ds, cat, pipeline }) {
  const pl = normPipeline(pipeline);
  return db.prepare(`SELECT l.*, ${LAST_CALLED} FROM leads l
    WHERE l.owner = ? AND (?='' OR l.dataset=?) AND (?='' OR l.category=?) AND (?='' OR l.pipeline=?)
    ORDER BY l.business LIMIT 5000`).all(me, ds, ds, cat, cat, pl, pl);
}

function dialLeadDetail(me, id) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=? AND owner=?').get(Number(id), me);
  if (!lead) return null;
  const days = db.prepare(`SELECT day, COUNT(*) AS n,
      (SELECT c2.outcome FROM calls c2 WHERE c2.lead_id=? AND c2.day=calls.day ORDER BY c2.at DESC, c2.id DESC LIMIT 1) AS last
    FROM calls WHERE lead_id=? AND day IS NOT NULL GROUP BY day ORDER BY day DESC`).all(lead.id, lead.id);
  return { lead, days };
}

// the header dial counts (top-right of the current CRM): dials / contacts / booked / to-call(due).
function dialHeader({ me, from, to, ds, cat, pipeline, today }) {
  const { f, t, lo } = spanWindow(from, to, today);
  const pl = normPipeline(pipeline);
  const c = db.prepare(`SELECT COUNT(*) AS dials,
      COALESCE(SUM(CASE WHEN c.outcome NOT IN ('no answer','voicemail') THEN 1 ELSE 0 END),0) AS contacts,
      COALESCE(SUM(CASE WHEN c.outcome='booked' THEN 1 ELSE 0 END),0) AS booked
    FROM calls c LEFT JOIN leads l ON l.id = c.lead_id
    WHERE c.username = ? AND c.day BETWEEN ? AND ? AND (?='' OR c.dataset=?)
      AND (?='' OR COALESCE(l.category,'')=?) AND (?='' OR COALESCE(l.pipeline,'assigned')=?)`)
    .get(me, f, t, ds, ds, cat, cat, pl, pl);
  const d = db.prepare(`SELECT COUNT(*) AS due FROM leads l WHERE l.owner=?
      AND l.next_followup BETWEEN ? AND ? AND l.status NOT IN ('closed','not interested','dnc')
      AND (?='' OR l.dataset=?) AND (?='' OR l.category=?) AND (?='' OR l.pipeline=?)`)
    .get(me, lo, t, ds, ds, cat, cat, pl, pl);
  return { dials: c.dials, contacts: c.contacts, booked: c.booked, due: d.due };
}

function dialDatasets(me, pipeline) {
  const pl = normPipeline(pipeline);
  return db.prepare(`SELECT COALESCE(dataset,'') AS name, COUNT(*) AS n FROM leads WHERE owner=? AND (?='' OR pipeline=?)
    GROUP BY dataset ORDER BY dataset`).all(me, pl, pl);
}

// window-scoped caller stats (today / week / last30 / all) — mirrors crmdb.callerStats for the
// worker profile + CRM-home dial summary.
function callerStats(username, today) {
  const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const monday = d.toISOString().slice(0, 10);
  const win = (since) => {
    const r = db.prepare(`SELECT COUNT(*) AS dials,
        COALESCE(SUM(CASE WHEN outcome NOT IN ('no answer','voicemail') THEN 1 ELSE 0 END),0) AS contacts,
        COALESCE(SUM(CASE WHEN outcome='booked' THEN 1 ELSE 0 END),0) AS booked,
        COALESCE(SUM(CASE WHEN outcome='closed' THEN 1 ELSE 0 END),0) AS closed,
        COUNT(DISTINCT lead_id) AS leads, COUNT(DISTINCT day) AS days_worked
      FROM calls WHERE username=? AND day >= ?`).get(username, since);
    return { ...r, contact_rate: r.dials ? Math.round(r.contacts / r.dials * 1000) / 10 : 0 };
  };
  const outcomes = db.prepare(`SELECT outcome, COUNT(*) AS n FROM calls WHERE username=? AND day >= ?
    GROUP BY outcome ORDER BY n DESC`).all(username, addDays(today, -29));
  const daily = db.prepare(`SELECT day, COUNT(*) AS dials,
      SUM(CASE WHEN outcome NOT IN ('no answer','voicemail') THEN 1 ELSE 0 END) AS contacts,
      SUM(CASE WHEN outcome='booked' THEN 1 ELSE 0 END) AS booked
    FROM calls WHERE username=? AND day >= ? GROUP BY day ORDER BY day`).all(username, addDays(today, -13));
  const recent = db.prepare(`SELECT c.at, c.outcome, c.note, COALESCE(NULLIF(c.business,''), l.business) AS business
    FROM calls c LEFT JOIN leads l ON l.id=c.lead_id WHERE c.username=? ORDER BY c.at DESC LIMIT 12`).all(username);
  return { today: win(today), week: win(monday), last30: win(addDays(today, -29)), all: win('0000-01-01'),
    outcomes, daily, recent };
}

// log a call on one of my leads; returns {before, after} or null.
function dialLogCall({ me, name, id, outcome, note, followup, today }) {
  const before = db.prepare('SELECT id, business, dataset, status, next_followup FROM leads WHERE id=? AND owner=?').get(Number(id), me);
  if (!before) return null;
  const [status, days] = OUTCOMES[outcome];
  const next = isDay(followup) ? followup : days === 'keep' ? before.next_followup : days === null ? null : addDays(today, days);
  const noteLine = note ? `\n${today} ${outcome}: ${note}` : '';
  db.prepare(`INSERT INTO calls (lead_id, username, caller, caller_name, outcome, note, day, dataset, business, at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(before.id, me, me, name || me, outcome, String(note || '').slice(0, 2000), today,
    before.dataset || '', before.business || '', now());
  db.prepare(`UPDATE leads SET status=?, next_followup=?, updated=?, notes=TRIM(COALESCE(notes,'') || ?) WHERE id=? AND owner=?`)
    .run(status, next, now(), noteLine, before.id, me);
  if (status === 'closed' && before.status !== 'closed') ensureProjectForClosedLead(before.id, me);
  return { before, after: { status, next_followup: next } };
}

// take one of my leads off "called" for a window (or all): delete those calls, recompute status.
function dialUncall({ me, id, from, to }) {
  const lead = db.prepare('SELECT id, business, status FROM leads WHERE id=? AND owner=?').get(Number(id), me);
  if (!lead) return null;
  const f = isDay(from) ? from : '0000-01-01', t = isDay(to) ? to : '9999-12-31';
  const gone = db.prepare('DELETE FROM calls WHERE lead_id=? AND day BETWEEN ? AND ?').run(lead.id, f, t);
  const surviving = db.prepare(`SELECT outcome FROM calls WHERE lead_id=? AND NOT (day BETWEEN ? AND ?)
    ORDER BY at DESC, id DESC LIMIT 1`).get(lead.id, f, t);
  const status = surviving && DIAL_STATUSES.includes(surviving.outcome) ? surviving.outcome : 'new';
  db.prepare('UPDATE leads SET status=?, updated=? WHERE id=? AND owner=?').run(status, now(), lead.id, me);
  return { lead, removed: gone.changes, status };
}

// a rep may only edit these working fields on their own lead (contact info is read-only).
function dialSaveLead(me, d) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=? AND owner=?').get(Number(d.id), me);
  if (!lead) return null;
  const EDITABLE = ['status', 'next_followup', 'deal_value', 'notes'];
  const changes = {};
  for (const f of EDITABLE) {
    if (!Object.prototype.hasOwnProperty.call(d, f)) continue;
    let v = d[f];
    if (f === 'deal_value') v = Number(v) || 0;
    else if (f === 'next_followup') v = isDay(v) ? v : (v === '' || v == null ? null : lead[f]);
    else v = String(v == null ? '' : v).slice(0, 5000);
    const old = lead[f];
    if (String(old == null ? '' : old) !== String(v == null ? '' : v)) {
      db.prepare(`UPDATE leads SET ${f}=?, updated=? WHERE id=? AND owner=?`).run(v, now(), lead.id, me);
      changes[f] = { from: old, to: v };
      if (f === 'status') db.prepare('INSERT INTO activity (lead_id, kind, body, actor) VALUES (?,?,?,?)')
        .run(lead.id, 'status', `${old || '—'} → ${v || '—'}`, me);
    }
  }
  return { id: lead.id, business: lead.business, changes };
}

// ----- staff unavailable blocks (current CRM unavailable.js) -----
const mins = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));
function listUnavailable({ from, to, staffId }) {
  const f = isDay(from) ? from : '0000-01-01', t = isDay(to) ? to : '9999-12-31';
  if (staffId) return db.prepare('SELECT * FROM unavailable WHERE staff_id=? AND day BETWEEN ? AND ? ORDER BY day, start_time').all(Number(staffId), f, t);
  return db.prepare('SELECT * FROM unavailable WHERE day BETWEEN ? AND ? ORDER BY day, start_time').all(f, t);
}
// blocks overlapping [lo,hi) minutes on a day for a staff member
function blocksAround(day, lo, hi, staffId) {
  return db.prepare('SELECT * FROM unavailable WHERE staff_id=? AND day=?').all(Number(staffId), day)
    .filter((b) => mins(b.start_time) < hi && mins(b.end_time) > lo);
}

// ================= Admin parity (FEATURES §7) helpers =================
const ADMIN_USERNAME = /^[a-z0-9._-]{3,32}$/;
// A readable, strong-enough generated password — shown ONCE to the admin, never stored in plain text.
function genPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = crypto.randomBytes(16);
  let s = '';
  for (let i = 0; i < 16; i++) s += chars[buf[i] % chars.length];
  return s;
}
// Write one row into the admin-wide activity feed (mirrors audit.js).
function audit({ actor, actorType = 'admin', action, target = '', details = {} }) {
  try {
    db.prepare('INSERT INTO audit_log (actor, actor_type, action, target, details) VALUES (?,?,?,?,?)')
      .run(actor || '', actorType, action, String(target || ''), JSON.stringify(details || {}));
  } catch {}
}
const activeCategoryRows = () => db.prepare('SELECT key, label, position FROM lead_categories WHERE archived=0 ORDER BY position, key').all();
const allCategoryRows = () => db.prepare('SELECT id, key, label, position, archived FROM lead_categories ORDER BY position, key').all();
const isActiveCategory = (key) => !!db.prepare('SELECT 1 FROM lead_categories WHERE key=? AND archived=0').get(String(key || ''));
const listIndustries = () => db.prepare('SELECT id, name FROM industries WHERE archived=0 ORDER BY name').all();
const industryById = (id) => db.prepare('SELECT id, name FROM industries WHERE id=? AND archived=0').get(Number(id));

// employee (worker) rows = non-admin accounts, mirroring db.listEmployees fields.
const EMP_COLS = `id, name, username, created_at, last_login, created_by, archived_at, archived_by,
  is_executive, manager_username, does_assigned, does_prospecting, does_inbound,
  does_project_work, is_project_manager`;
const empRow = (r) => r && ({ ...r, is_executive: !!r.is_executive,
  does_assigned: Number(r.does_assigned) !== 0, does_prospecting: !!r.does_prospecting,
  does_inbound: !!r.does_inbound, does_project_work: !!r.does_project_work,
  is_project_manager: !!r.is_project_manager });
const findEmp = (username) => empRow(db.prepare(`SELECT ${EMP_COLS} FROM accounts WHERE username=? AND is_admin=0`).get(String(username || '').toLowerCase()));

// worker refill plan shape mirroring crmdb.getRefillPlan.
function getRefillPlan(username) {
  const categories = activeCategoryRows().map((c) => {
    const row = db.prepare('SELECT amount, enabled, industry_id, pct FROM worker_refill WHERE username=? AND category_key=?').get(username, c.key);
    const ind = row && row.industry_id ? db.prepare('SELECT name FROM industries WHERE id=?').get(row.industry_id) : null;
    return { key: c.key, label: c.label, enabled: row ? !!row.enabled : false, amount: row ? row.amount : 0,
      pct: row ? row.pct : null, industry_id: row ? row.industry_id : null, industry: ind ? ind.name : null };
  });
  const total = categories.reduce((s, c) => s + (c.enabled ? c.amount : 0), 0);
  return { total, categories };
}
function setCategoryRefill({ username, key, amount, enabled, industryId, by }) {
  const before = db.prepare('SELECT amount, enabled, industry_id FROM worker_refill WHERE username=? AND category_key=?').get(username, key);
  db.prepare(`INSERT INTO worker_refill (username, category_key, amount, enabled, industry_id, updated_by, updated_at)
    VALUES (?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(username, category_key) DO UPDATE SET amount=excluded.amount, enabled=excluded.enabled,
      industry_id=excluded.industry_id, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(username, key, amount, enabled ? 1 : 0, industryId ?? null, by || '');
  const after = db.prepare('SELECT amount, enabled, industry_id FROM worker_refill WHERE username=? AND category_key=?').get(username, key);
  return { before, after };
}
// proportional plan save: total + per-category pct; amount = round(total*pct/100); pct must sum to 100.
function setRefillPlan({ username, total, allocations, by }) {
  const t = Math.round(Number(total));
  if (!(t > 0 && t <= 5000)) return { ok: false, error: 'total leads must be 1-5000' };
  if (!Array.isArray(allocations) || !allocations.length) return { ok: false, error: 'no allocations' };
  const active = new Set(activeCategoryRows().map((c) => c.key));
  for (const a of allocations) if (!active.has(String(a.key))) return { ok: false, error: `unknown or archived category: ${a.key}` };
  const sum = allocations.reduce((s, a) => s + Math.round(Number(a.pct) || 0), 0);
  if (sum !== 100) return { ok: false, error: 'the percentages must add up to 100' };
  const out = [];
  for (const a of allocations) {
    const pct = Math.round(Number(a.pct) || 0);
    const amount = Math.round(t * pct / 100);
    setCategoryRefill({ username, key: String(a.key), amount, enabled: !!a.enabled, industryId: a.industry_id ?? null, by });
    db.prepare('UPDATE worker_refill SET pct=? WHERE username=? AND category_key=?').run(pct, username, String(a.key));
    out.push({ category_key: a.key, amount, pct, enabled: !!a.enabled });
  }
  return { ok: true, total: t, categories: out };
}

// bulk lead import (mirror crmdb.importLeads): upsert on (website|business) within a dataset.
function importLeads({ dataset, leadCategory, leads }) {
  let inserted = 0, updated = 0, skipped = 0; const errors = [];
  leads.forEach((raw, index) => {
    try {
      const business = String(raw.business || '').trim();
      const website = String(raw.website || '').trim();
      if (!business && !website) { skipped++; errors.push({ index, error: 'business or website required' }); return; }
      const existing = website
        ? db.prepare('SELECT id FROM leads WHERE dataset=? AND website=?').get(dataset, website)
        : db.prepare("SELECT id FROM leads WHERE dataset=? AND business=? AND COALESCE(website,'')=''").get(dataset, business);
      const fields = {
        business, website, city: String(raw.city || ''), phone: String(raw.phone || raw.owner_phone || ''),
        contact: String(raw.owner_name || raw.contact || ''), email: String(raw.email || ''),
        niche: String(raw.niche || ''), notes: String(raw.notes || ''),
        industry: String(raw.industry || raw.niche || ''), dataset, category: leadCategory,
      };
      if (existing) {
        const sets = Object.keys(fields).map((k) => `${k}=?`).join(', ');
        db.prepare(`UPDATE leads SET ${sets}, updated=? WHERE id=?`).run(...Object.values(fields), now(), existing.id);
        updated++;
      } else {
        const cols = Object.keys(fields).concat(['owner', 'status', 'pipeline', 'created', 'updated']);
        const vals = Object.values(fields).concat(['', 'new', 'assigned', now(), now()]);
        db.prepare(`INSERT INTO leads (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...vals);
        inserted++;
      }
    } catch (e) { errors.push({ index, error: e.message }); skipped++; }
  });
  return { inserted, updated, skipped, errors };
}

// ----- setter extras: add-prospect + send-to-closer (mirror crm.js) -----
function findDuplicateLead({ website, phone, business, city }) {
  const w = String(website || '').trim(), p = String(phone || '').trim(), b = String(business || '').trim();
  if (w) { const r = db.prepare('SELECT * FROM leads WHERE website=? LIMIT 1').get(w); if (r) return r; }
  if (p) { const r = db.prepare('SELECT * FROM leads WHERE phone=? LIMIT 1').get(p); if (r) return r; }
  if (b) {
    const c = String(city || '');
    const r = c
      ? db.prepare("SELECT * FROM leads WHERE lower(business)=lower(?) AND lower(COALESCE(city,''))=lower(?) LIMIT 1").get(b, c)
      : db.prepare('SELECT * FROM leads WHERE lower(business)=lower(?) LIMIT 1').get(b);
    if (r) return r;
  }
  return null;
}
function addProspect({ me, data, leadCategory }) {
  const business = String(data.business || '').trim();
  const website = String(data.website || '').trim();
  if (!business && !website) return null;
  const info = db.prepare(`INSERT INTO leads (business, website, city, phone, contact, email, niche, industry, notes,
      owner, status, pipeline, category, dataset, created, updated)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    business, website, String(data.city || ''), String(data.phone || ''), String(data.contact || data.owner_name || ''),
    String(data.email || ''), String(data.niche || ''), String(data.industry || data.niche || ''), String(data.notes || ''),
    me, 'new', 'prospecting', leadCategory, 'prospecting', now(), now());
  const id = Number(info.lastInsertRowid);
  return { id, business };
}
const sendTargets = (me) => db.prepare(`SELECT sc.closer AS username, a.name, COALESCE(a.does_inbound,0) AS does_inbound
    FROM setter_closers sc LEFT JOIN accounts a ON a.username=sc.closer
    WHERE sc.setter=? AND a.archived_at IS NULL AND a.does_inbound=1 ORDER BY a.name, sc.closer`).all(me);
function sendToCloser({ me, id, to }) {
  const before = db.prepare('SELECT * FROM leads WHERE id=? AND owner=?').get(Number(id), me);
  if (!before) return { reason: 'not_owner' };
  if (!['assigned', 'prospecting'].includes(before.pipeline || 'assigned')) return { reason: 'bad_pipeline' };
  const target = sendTargets(me).find((t) => t.username === String(to || '').toLowerCase());
  if (!target) return { reason: 'bad_target' };
  db.prepare('UPDATE leads SET owner=?, pipeline=?, status=?, updated=? WHERE id=?')
    .run(target.username, 'inbound', 'new', now(), before.id);
  const after = db.prepare('SELECT * FROM leads WHERE id=?').get(before.id);
  return { before, after: { ...after, name: target.name } };
}

function send(res, status, body, headers = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Range',
    ...headers,
  });
  res.end(payload);
  return res;
}

function parseListParams(u) {
  let sort = ['id', 'ASC'], range = [0, 24], filter = {};
  try { if (u.searchParams.get('sort')) sort = JSON.parse(u.searchParams.get('sort')); } catch {}
  try { if (u.searchParams.get('range')) range = JSON.parse(u.searchParams.get('range')); } catch {}
  try { if (u.searchParams.get('filter')) filter = JSON.parse(u.searchParams.get('filter')); } catch {}
  return { sort, range, filter };
}

function buildWhere(cfg, filter) {
  const clauses = [], params = [];
  for (const [k, v] of Object.entries(filter)) {
    if (v == null || v === '') continue;
    if (k === 'q') {
      const cols = cfg.search || [];
      if (!cols.length) continue;
      clauses.push('(' + cols.map((c) => `${c} LIKE ?`).join(' OR ') + ')');
      for (let i = 0; i < cols.length; i++) params.push(`%${v}%`);
    } else if (k.endsWith('_like') && cfg.cols.includes(k.slice(0, -5))) {
      clauses.push(`${k.slice(0, -5)} LIKE ?`);
      params.push(`%${v}%`);
    } else if (cfg.cols.includes(k)) {
      if (Array.isArray(v)) {
        clauses.push(`${k} IN (${v.map(() => '?').join(',')})`);
        params.push(...v);
      } else { clauses.push(`${k} = ?`); params.push(v); }
    }
  }
  return { where: clauses.length ? 'WHERE ' + clauses.join(' AND ') : '', params };
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); } });
  });
}

function listResource(res, cfg, u) {
  const { sort, range, filter } = parseListParams(u);
  const { where, params } = buildWhere(cfg, filter);
  const [field, order] = sort;
  const sortField = cfg.cols.includes(field) ? field : 'id';
  const sortOrder = String(order).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM ${cfg.table} ${where}`).get(...params).n;
  const [from, to] = range;
  const limit = Math.max(0, to - from + 1);
  const rows = db.prepare(`SELECT * FROM ${cfg.table} ${where} ORDER BY ${sortField} ${sortOrder} LIMIT ? OFFSET ?`)
    .all(...params, limit, from);
  return send(res, 200, rows, { 'Content-Range': `${cfg.table} ${from}-${from + rows.length - 1}/${total}` });
}

function getOne(res, cfg, id) {
  const row = db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ?`).get(Number(id));
  if (!row) return send(res, 404, { error: 'not found' });
  return send(res, 200, row);
}

function updateOne(res, cfg, id, data, actor) {
  const row = db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ?`).get(Number(id));
  if (!row) return send(res, 404, { error: 'not found' });
  const fields = cfg.cols.filter((c) => c !== 'id' && Object.prototype.hasOwnProperty.call(data, c));
  if (cfg.touchUpdated && !fields.includes(cfg.touchUpdated)) fields.push(cfg.touchUpdated);
  const assigns = [], params = [];
  for (const f of fields) {
    assigns.push(`${f} = ?`);
    params.push(f === cfg.touchUpdated ? new Date().toISOString() : data[f]);
  }
  if (assigns.length) {
    db.prepare(`UPDATE ${cfg.table} SET ${assigns.join(', ')} WHERE id = ?`).run(...params, Number(id));
  }
  // Timeline: log a lead status change.
  if (cfg.table === 'leads' && Object.prototype.hasOwnProperty.call(data, 'status') && data.status !== row.status) {
    db.prepare('INSERT INTO activity (lead_id, kind, body, actor) VALUES (?,?,?,?)')
      .run(Number(id), 'status', `${row.status || '—'} → ${data.status || '—'}`, actor || 'system');
  }
  const updated = db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ?`).get(Number(id));
  return send(res, 200, updated);
}

function createOne(res, cfg, data) {
  const fields = cfg.cols.filter((c) => c !== 'id' && Object.prototype.hasOwnProperty.call(data, c));
  const cols = fields.join(', ');
  const qs = fields.map(() => '?').join(', ');
  const vals = fields.map((f) => data[f]);
  const info = db.prepare(`INSERT INTO ${cfg.table} (${cols}) VALUES (${qs})`).run(...vals);
  const row = db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ?`).get(Number(info.lastInsertRowid));
  return send(res, 201, row);
}

function deleteOne(res, cfg, id) {
  const row = db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ?`).get(Number(id));
  if (!row) return send(res, 404, { error: 'not found' });
  db.prepare(`DELETE FROM ${cfg.table} WHERE id = ?`).run(Number(id));
  return send(res, 200, row);
}

function timeline(res, leadId) {
  const id = Number(leadId);
  const calls = db.prepare('SELECT * FROM calls WHERE lead_id = ?').all(id).map((c) => ({
    id: `call-${c.id}`, type: 'call', at: c.at, actor: c.caller,
    title: `Call · ${c.outcome || 'logged'}`, body: c.note || '',
  }));
  const acts = db.prepare('SELECT * FROM activity WHERE lead_id = ?').all(id).map((a) => ({
    id: `act-${a.id}`, type: a.kind, at: a.at, actor: a.actor,
    title: a.kind === 'status' ? 'Status change' : a.kind === 'note' ? 'Note' : 'Edit',
    body: a.body || '',
  }));
  const events = [...calls, ...acts].sort((x, y) => String(y.at).localeCompare(String(x.at)));
  return send(res, 200, events);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  const u = new URL(req.url, `http://localhost:${PORT}`);
  const parts = u.pathname.split('/').filter(Boolean);

  try {
    if (parts[0] === 'health') return send(res, 200, { ok: true, db: DB_PATH, readOnly: READ_ONLY });

    // -------- auth --------
    if (parts[0] === 'auth') {
      if (parts[1] === 'login' && req.method === 'POST') {
        const { username, password } = await readBody(req);
        const acct = db.prepare('SELECT * FROM accounts WHERE username = ?').get(String(username || '').toLowerCase());
        if (!acct || !acct.active || !bcrypt.compareSync(String(password || ''), acct.password_hash)) {
          return send(res, 401, { error: 'invalid username or password' });
        }
        try { db.prepare("UPDATE accounts SET last_login=datetime('now') WHERE id=?").run(acct.id); } catch {}
        return send(res, 200, {
          token: issueToken(acct),
          user: { id: acct.id, username: acct.username, name: acct.name, is_admin: !!acct.is_admin },
        });
      }
      if (parts[1] === 'me' && req.method === 'GET') {
        const acct = currentUser(req);
        if (!acct) return send(res, 401, { error: 'not authenticated' });
        return send(res, 200, { user: { id: acct.id, username: acct.username, name: acct.name, is_admin: !!acct.is_admin }, roles: rolesFor(acct) });
      }
      if (parts[1] === 'logout') return send(res, 200, { ok: true });
      return send(res, 404, { error: 'unknown auth route' });
    }

    // -------- workspace hub / account settings (mirrors workspace worker.js API shape) --------
    if (parts[0] === 'account') {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'not signed in' });

      // GET /account/me -> { user, is_admin, roles, tiles, calendar_url, calendar_slug, calendar_base }
      if (parts[1] === 'me' && req.method === 'GET') {
        const calendar_url = calendarUrlFor(acct.id);
        return send(res, 200, {
          user: { id: acct.id, username: acct.username, name: acct.name, is_admin: !!acct.is_admin },
          is_admin: !!acct.is_admin,
          roles: rolesFor(acct),
          tiles: tilesFor(acct, calendar_url),
          calendar_url,
          calendar_slug: slugFor(acct.id),
          calendar_base: CALENDAR_BASE,
        });
      }

      // GET/POST /account/calendar-slug
      if (parts[1] === 'calendar-slug') {
        if (req.method === 'GET') {
          if (u.searchParams.has('check')) {
            const slug = cleanSlug(u.searchParams.get('check'));
            if (slug === '') return send(res, 200, { slug: '', available: false, reason: 'enter a link name' });
            if (slug === null) return send(res, 200, { available: false, reason: '3–32 chars: letters, numbers, hyphens (not reserved)' });
            const taken = slugTakenByOther(slug, acct.id);
            return send(res, 200, { slug, available: !taken, reason: taken ? 'already taken' : '' });
          }
          const slug = slugFor(acct.id);
          return send(res, 200, { slug, url: slug ? `${CALENDAR_BASE}/${slug}` : '', base: CALENDAR_BASE });
        }
        if (req.method === 'POST') {
          if (READ_ONLY) return send(res, 405, { error: 'read-only' });
          const slug = cleanSlug((await readBody(req)).slug);
          if (slug === null) return send(res, 400, { error: '3–32 characters: letters, numbers and hyphens only (not a reserved word)' });
          if (slug === '') {
            db.prepare('DELETE FROM calendar_slug WHERE account_id = ?').run(acct.id);
            return send(res, 200, { slug: '', url: '', base: CALENDAR_BASE });
          }
          if (slugTakenByOther(slug, acct.id)) return send(res, 409, { error: 'that link name is already taken — try another' });
          db.prepare(`INSERT INTO calendar_slug (account_id, slug, updated_at) VALUES (?,?,?)
            ON CONFLICT(account_id) DO UPDATE SET slug=excluded.slug, updated_at=excluded.updated_at`)
            .run(acct.id, slug, new Date().toISOString());
          return send(res, 200, { slug, url: `${CALENDAR_BASE}/${slug}`, base: CALENDAR_BASE });
        }
      }

      // POST /account/calendar-link { url }
      if (parts[1] === 'calendar-link' && req.method === 'POST') {
        if (READ_ONLY) return send(res, 405, { error: 'read-only' });
        const url = cleanCalendarUrl((await readBody(req)).url);
        if (url === null) return send(res, 400, { error: 'enter a valid http(s) calendar link' });
        if (url === '') {
          db.prepare('UPDATE account_settings SET calendar_url=NULL, updated_at=? WHERE account_id=?').run(new Date().toISOString(), acct.id);
        } else {
          db.prepare(`INSERT INTO account_settings (account_id, calendar_url, updated_at) VALUES (?,?,?)
            ON CONFLICT(account_id) DO UPDATE SET calendar_url=excluded.calendar_url, updated_at=excluded.updated_at`)
            .run(acct.id, url, new Date().toISOString());
        }
        return send(res, 200, { calendar_url: url });
      }

      // POST /account/change-password { current, new, confirm }
      if (parts[1] === 'change-password' && req.method === 'POST') {
        if (READ_ONLY) return send(res, 405, { error: 'read-only' });
        const d = await readBody(req);
        const current = String(d.current || ''), next = String(d.new || ''), confirm = String(d.confirm || '');
        const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(acct.id);
        if (!bcrypt.compareSync(current, row.password_hash)) return send(res, 400, { error: 'current password is wrong' });
        if (next.length < 8) return send(res, 400, { error: 'new password must be at least 8 characters' });
        if (next !== confirm) return send(res, 400, { error: 'new password and confirmation do not match' });
        if (next === current) return send(res, 400, { error: 'new password must differ from the current one' });
        const hash = bcrypt.hashSync(next, 10);
        const newVer = (Number(row.session_ver) || 0) + 1;
        db.prepare('UPDATE accounts SET password_hash=?, session_ver=? WHERE id=?').run(hash, newVer, acct.id);
        // re-issue THIS session at the new version so the current browser stays signed in
        return send(res, 200, { token: issueToken({ id: acct.id, session_ver: newVer }), ok: true });
      }

      return send(res, 404, { error: 'unknown account route' });
    }

    // -------- lead timeline --------
    if (parts[0] === 'leads' && parts[2] === 'timeline' && req.method === 'GET') {
      return timeline(res, parts[1]);
    }
    // legacy calls-by-lead
    if (parts[0] === 'calls' && parts[1] === 'byLead') {
      const rows = db.prepare('SELECT * FROM calls WHERE lead_id = ? ORDER BY at DESC').all(Number(parts[2]));
      return send(res, 200, rows);
    }

    // ================= Step 2: bookings =================
    if (parts[0] === 'bookings') {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      if (READ_ONLY) return send(res, 405, { error: 'read-only' });

      const DAY = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
      const buildBooking = (d, username, employee_name) => {
        const title = String(d.title || '').trim().slice(0, 200);
        const day = String(d.day || '');
        const time = String(d.time || '');
        if (!DAY.test(day)) return { error: 'pick a date' };
        if (!TIME.test(time)) return { error: 'pick a time' };
        const duration = Math.round(Number(d.duration_min) || 30);
        if (!(duration >= 5 && duration <= 600)) return { error: 'length must be 5-600 minutes' };
        const staff_id = Number(d.staff_id) || null;
        if (staff_id) {
          const staff = db.prepare('SELECT id, name FROM staff WHERE id=?').get(staff_id);
          if (!staff) return { error: 'that staff member no longer exists' };
          // conflict check: refuse a booking that lands inside one of this staff member's
          // unavailable blocks (mirrors the current CRM's blocksAround guard in bookings-create.js).
          const hm = (tm) => `${((Number(tm.slice(0, 2)) + 11) % 12) + 1}${tm.slice(3) === '00' ? '' : ':' + tm.slice(3)}${Number(tm.slice(0, 2)) < 12 ? 'am' : 'pm'}`;
          const startMin = mins(time);
          const [blocked] = blocksAround(day, startMin, startMin + duration, staff_id);
          if (blocked) return { error: `${staff.name} is unavailable ${day} between ${hm(blocked.start_time)} and ${hm(blocked.end_time)}${blocked.reason ? ` (${blocked.reason})` : ''}` };
        }
        const names = (Array.isArray(d.client_names) ? d.client_names : []).map((n) => String(n || '').slice(0, 200)).slice(0, 20);
        const contact = names[0] || String(d.client_contact || '').slice(0, 200);
        const row = {
          username, employee_name, title, phone: String(d.phone || '').slice(0, 40),
          day, time, duration_min: duration, notes: String(d.notes || '').slice(0, 2000),
          staff_id, client_lead_id: Number(d.client_lead_id) || null,
          client_business: String(d.client_business || '').slice(0, 200), client_contact: contact,
          client_names: JSON.stringify(names.map((n) => n.trim()).filter(Boolean)),
        };
        const info = db.prepare(`INSERT INTO bookings (username, employee_name, title, phone, day, time, duration_min, notes,
          staff_id, client_lead_id, client_business, client_contact, client_names)
          VALUES (@username,@employee_name,@title,@phone,@day,@time,@duration_min,@notes,@staff_id,@client_lead_id,@client_business,@client_contact,@client_names)`).run(row);
        return { booking: db.prepare('SELECT * FROM bookings WHERE id=?').get(Number(info.lastInsertRowid)) };
      };

      // /bookings/mine
      if (parts[1] === 'mine') {
        if (req.method === 'GET') {
          const from = u.searchParams.get('from') || '0000-01-01';
          const to = u.searchParams.get('to') || '9999-12-31';
          const bookings = db.prepare('SELECT * FROM bookings WHERE username=? AND day BETWEEN ? AND ? ORDER BY day, time').all(acct.username, from, to);
          return send(res, 200, { bookings });
        }
        if (req.method === 'POST') {
          const d = await readBody(req);
          if (Object.prototype.hasOwnProperty.call(d, 'action') && d.action === 'create') {
            const r = buildBooking(d, acct.username, acct.name);
            if (r.error) return send(res, 400, { error: r.error });
            return send(res, 200, r);
          }
          // cancel own
          const gone = db.prepare('SELECT * FROM bookings WHERE id=? AND username=?').get(Number(d.id), acct.username);
          if (!gone) return send(res, 404, { error: 'booking not found' });
          db.prepare('DELETE FROM bookings WHERE id=?').run(gone.id);
          return send(res, 200, { ok: true });
        }
      }
      // /bookings/admin
      if (parts[1] === 'admin') {
        if (!acct.is_admin) return send(res, 403, { error: 'admins only' });
        if (req.method === 'GET') {
          const from = u.searchParams.get('from') || '0000-01-01';
          const to = u.searchParams.get('to') || '9999-12-31';
          const bookings = db.prepare('SELECT * FROM bookings WHERE day BETWEEN ? AND ? ORDER BY day, time').all(from, to);
          return send(res, 200, { bookings });
        }
        if (req.method === 'POST') {
          const d = await readBody(req);
          if (d.action === 'create') {
            const r = buildBooking(d, acct.username, acct.name || acct.username);
            if (r.error) return send(res, 400, { error: r.error });
            return send(res, 200, r);
          }
          const gone = db.prepare('SELECT * FROM bookings WHERE id=?').get(Number(d.id));
          if (!gone) return send(res, 404, { error: 'booking not found' });
          db.prepare('DELETE FROM bookings WHERE id=?').run(gone.id);
          return send(res, 200, { ok: true });
        }
      }
      // /bookings  (plain create, any signed-in account)
      if (!parts[1] && req.method === 'POST') {
        const r = buildBooking(await readBody(req), acct.username, acct.name);
        if (r.error) return send(res, 400, { error: r.error });
        return send(res, 200, r);
      }
      return send(res, 404, { error: 'unknown bookings route' });
    }

    // ================= Step 2: sale cycle =================
    if (parts[0] === 'salecycle' || (parts[0] === 'admin' && parts[1] === 'salecycle')) {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      const isAdminRoute = parts[0] === 'admin';
      const op = isAdminRoute ? parts[2] : parts[1];
      if (isAdminRoute) { if (!acct.is_admin) return send(res, 403, { error: 'admins only' }); }
      else if (!hasSales(acct)) return send(res, 403, { error: "the sale cycle isn't enabled for you" });
      if (READ_ONLY && req.method === 'POST') return send(res, 405, { error: 'read-only' });

      const me = isAdminRoute ? null : acct.username;
      const actor = acct.name || acct.username;
      const actorType = isAdminRoute ? 'admin' : 'rep';
      const notOwned = isAdminRoute ? 'no such lead' : "that isn't one of your leads";
      const notClient = isAdminRoute ? 'no such client' : "that isn't one of your clients";
      const owner = isAdminRoute ? (u.searchParams.get('owner') || null) : me;

      if (req.method === 'GET') {
        if (op === 'reps') return send(res, 200, { reps: cycleReps() });
        if (op === 'list') return send(res, 200, { leads: cycleLeads(owner) });
        if (op === 'candidates') return send(res, 200, { leads: cycleCandidates(owner, u.searchParams.get('q')) });
        if (op === 'clients') return send(res, 200, { leads: repClients(owner, u.searchParams.get('q')) });
        if (op === 'steps') { const r = leadStepsPayload(u.searchParams.get('id'), me); return r ? send(res, 200, r) : send(res, 404, { error: notOwned }); }
        if (op === 'history') { const r = clientHistory(u.searchParams.get('id'), me); return r ? send(res, 200, r) : send(res, 404, { error: notClient }); }
        if (op === 'my-steps') return send(res, 200, { steps: repStepNames(owner || acct.username) });
        if (op === 'closed') return send(res, 200, { leads: closedLeads(owner, u.searchParams.get('outcome')), reasons: LOST_REASONS });
        return send(res, 404, { error: 'not found' });
      }
      if (req.method === 'POST') {
        const d = await readBody(req);
        const nf = (r) => (r == null ? send(res, 404, { error: notOwned }) : null);
        if (op === 'add') { const r = putInCycle(d.id, me, actor, actorType); return nf(r) || send(res, 200, { ok: true, already: r.already }); }
        if (op === 'remove') { const r = removeFromCycle(d.id, me, actor, actorType); return nf(r) || send(res, 200, { ok: true, already: r.already }); }
        if (op === 'step-add') { const r = stepAdd({ id: d.id, me, name: d.name, position: d.position }); if (r == null) return send(res, 404, { error: notOwned }); if (r.error) return send(res, 400, { error: r.error }); return send(res, 200, { ok: true, step: r.step }); }
        if (op === 'step-rename') { const r = stepRename({ id: d.id, me, stepId: d.step_id, name: d.name }); if (r == null) return send(res, 404, { error: notOwned }); if (r.notFound) return send(res, 404, { error: 'not found' }); return send(res, 200, { ok: true, step: r.step }); }
        if (op === 'step-move') { const r = stepMove({ id: d.id, me, order: d.order }); return nf(r) || send(res, 200, { ok: true, order: r.order }); }
        if (op === 'step-delete') { const r = stepDelete({ id: d.id, me, stepId: d.step_id }); if (r == null) return send(res, 404, { error: notOwned }); if (r.notFound) return send(res, 404, { error: 'not found' }); return send(res, 200, { ok: true }); }
        if (op === 'step-notes') { const r = stepNotes({ id: d.id, me, stepId: d.step_id, notes: d.notes }); if (r == null) return send(res, 404, { error: notOwned }); if (r.notFound) return send(res, 404, { error: 'not found' }); return send(res, 200, { ok: true, step: r.step }); }
        if (op === 'step-current') { const r = stepSetCurrent({ id: d.id, me, stepId: d.step_id }); if (r == null) return send(res, 404, { error: notOwned }); if (r.notFound) return send(res, 404, { error: 'not found' }); return send(res, 200, { ok: true, current: r.current }); }
        if (op === 'step-store-add') { const tgt = isAdminRoute ? (d.owner || owner) : me; if (!tgt || !String(d.name || '').trim()) return send(res, 400, { error: isAdminRoute ? 'a step name (and rep) is required' : 'a step name is required' }); const r = upsertRepStep(tgt, d.name); return send(res, 200, { ok: true, name: r.name }); }
        if (op === 'step-store-remove') { const tgt = isAdminRoute ? (d.owner || owner) : me; const info = db.prepare('DELETE FROM rep_steps WHERE owner=? AND lower(name)=lower(?)').run(tgt, String(d.name || '')); return send(res, 200, { ok: true, removed: info.changes }); }
        if (op === 'close' || op === 'lose') {
          const outcome = op === 'close' ? 'won' : 'lost';
          const r = markCycleOutcome({ id: d.id, me, outcome, reasons: d.reasons, note: d.note, actor, actorType });
          if (r.notFound) return send(res, 404, { error: notOwned });
          if (r.error) return send(res, 400, { error: r.error });
          return send(res, 200, { ok: true, outcome: r.outcome });
        }
        if (op === 'reopen') { const r = reopenCycle(d.id, me, actor, actorType); return nf(r) || send(res, 200, { ok: true, already: r.already }); }
        if (!isAdminRoute && op === 'new-cycle') { const r = startNewSalesCycle(d.id, me, actor, actorType); return nf(r) || send(res, 200, { ok: true }); }
        if (!isAdminRoute && op === 'save') { const r = editClient({ id: d.id, me, data: d, actor, actorType }); return r == null ? send(res, 404, { error: notClient }) : send(res, 200, r); }
        if (isAdminRoute && op === 'reassign') {
          const emps = activeAccountUsernames();
          const newOwner = String(d.owner || '');
          if (newOwner && !emps.has(newOwner)) return send(res, 400, { error: 'unknown worker' });
          const r = reassignClient({ id: d.id, owner: newOwner, actor });
          return r == null ? send(res, 404, { error: 'no such client' }) : send(res, 200, r);
        }
        return send(res, 404, { error: 'not found' });
      }
      return send(res, 405, { error: 'method not allowed' });
    }

    // ================= Step 2: contracts (admin only) =================
    if (parts[0] === 'admin' && parts[1] === 'contracts') {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      if (!acct.is_admin) return send(res, 403, { error: 'admins only' });
      const sub = parts[2];

      if (req.method === 'GET' && sub === 'tree') return send(res, 200, { nodes: contractNodes(), files: contractFiles() });
      if (req.method === 'GET' && sub === 'download') {
        const id = Number(u.searchParams.get('id'));
        if (!id) return send(res, 400, { error: 'file id required' });
        const f = db.prepare('SELECT * FROM contract_files WHERE id=?').get(id);
        if (!f) return send(res, 404, { error: 'no such file' });
        const bytes = Buffer.from(f.data);
        const name = sanitizeName(f.filename) || `contract-${id}`;
        res.writeHead(200, {
          'Content-Type': f.mime || 'application/octet-stream',
          'Content-Length': bytes.length,
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
          'Content-Disposition': `attachment; filename="${name.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        });
        return res.end(bytes);
      }
      if (READ_ONLY) return send(res, 405, { error: 'read-only' });
      if (req.method === 'POST' && sub === 'upload') {
        const d = await readBody(req); // JSON { filename, mime, data_base64 } — local simplification
        const node = getContractNode(u.searchParams.get('node') || d.node_id);
        if (!node) return send(res, 404, { error: 'that folder no longer exists' });
        const filename = sanitizeName(u.searchParams.get('name') || d.filename || '');
        if (!filename) return send(res, 400, { error: 'a filename is required' });
        const ext = extOf(filename);
        if (!Object.prototype.hasOwnProperty.call(EXT_MIME, ext)) return send(res, 400, { error: 'unsupported type — allowed: pdf, doc, docx, png, jpg, txt' });
        let bytes;
        try { bytes = Buffer.from(String(d.data_base64 || ''), 'base64'); } catch { bytes = Buffer.alloc(0); }
        if (bytes.length > MAX_FILE) return send(res, 413, { error: 'file too large (4 MB max)' });
        if (!bytes.length) return send(res, 400, { error: 'that file is empty' });
        const mime = EXT_MIME[ext];
        const info = db.prepare('INSERT INTO contract_files (node_id, filename, mime, size_bytes, data, uploaded_by) VALUES (?,?,?,?,?,?)')
          .run(node.id, filename, mime, bytes.length, bytes, acct.username);
        const row = db.prepare('SELECT id, node_id, filename, mime, size_bytes, uploaded_by, created_at FROM contract_files WHERE id=?').get(Number(info.lastInsertRowid));
        return send(res, 200, { file: row });
      }
      if (req.method === 'POST' && sub === 'node') {
        const d = await readBody(req);
        if (d.action === 'create') {
          const name = String(d.name || '').trim().slice(0, MAX_NAME);
          if (!name) return send(res, 400, { error: 'a folder name is required' });
          let parentId = d.parent_id == null || d.parent_id === '' ? null : Number(d.parent_id);
          if (parentId != null && !Number.isInteger(parentId)) return send(res, 400, { error: 'bad parent' });
          if (parentId != null && !getContractNode(parentId)) return send(res, 404, { error: 'that folder no longer exists' });
          if (nodeDupExists(parentId, name)) return send(res, 409, { error: `a folder named "${name}" already exists here` });
          const info = db.prepare('INSERT INTO contract_nodes (parent_id, name, created_by) VALUES (?,?,?)').run(parentId, name, acct.username);
          return send(res, 200, { node: getContractNode(Number(info.lastInsertRowid)) });
        }
        if (d.action === 'rename') {
          const node = getContractNode(d.id); if (!node) return send(res, 404, { error: 'no such folder' });
          const name = String(d.name || '').trim().slice(0, MAX_NAME); if (!name) return send(res, 400, { error: 'a folder name is required' });
          if (nodeDupExists(node.parent_id, name, node.id)) return send(res, 409, { error: `a folder named "${name}" already exists here` });
          db.prepare('UPDATE contract_nodes SET name=? WHERE id=?').run(name, node.id);
          return send(res, 200, { node: getContractNode(node.id) });
        }
        if (d.action === 'move') {
          const node = getContractNode(d.id); if (!node) return send(res, 404, { error: 'no such folder' });
          let parentId = d.parent_id == null || d.parent_id === '' ? null : Number(d.parent_id);
          if (parentId != null && !Number.isInteger(parentId)) return send(res, 400, { error: 'bad destination' });
          if (parentId === node.id) return send(res, 400, { error: "can't move a folder into itself" });
          if (parentId != null && !getContractNode(parentId)) return send(res, 404, { error: 'that destination no longer exists' });
          if (parentId != null && nodeDescendants(node.id).has(parentId)) return send(res, 400, { error: "can't move a folder inside itself" });
          db.prepare('UPDATE contract_nodes SET parent_id=? WHERE id=?').run(parentId, node.id);
          return send(res, 200, { node: getContractNode(node.id) });
        }
        if (d.action === 'delete') {
          const node = getContractNode(d.id); if (!node) return send(res, 404, { error: 'already gone' });
          const contains = contractNodeContents(node.id);
          if ((contains.nodes > 0 || contains.files > 0) && !d.confirm) return send(res, 409, { error: 'folder not empty', need: 'confirm', contains });
          deleteNodeSubtree(node.id);
          return send(res, 200, { ok: true });
        }
        return send(res, 400, { error: 'unknown action' });
      }
      if (req.method === 'POST' && sub === 'file') {
        const d = await readBody(req);
        const id = Number(d.id); if (!id) return send(res, 400, { error: 'file id required' });
        if (d.action === 'rename') {
          const before = db.prepare('SELECT id, filename FROM contract_files WHERE id=?').get(id); if (!before) return send(res, 404, { error: 'no such file' });
          let name = sanitizeName(d.name); if (!name) return send(res, 400, { error: 'a filename is required' });
          if (!Object.prototype.hasOwnProperty.call(EXT_MIME, extOf(name))) { name = sanitizeName(name.replace(/\.([A-Za-z0-9]+)$/, '') + '.' + extOf(before.filename)); }
          db.prepare('UPDATE contract_files SET filename=? WHERE id=?').run(name, id);
          return send(res, 200, { ok: true, filename: name });
        }
        if (d.action === 'delete') {
          const gone = db.prepare('SELECT id FROM contract_files WHERE id=?').get(id); if (!gone) return send(res, 404, { error: 'already gone' });
          db.prepare('DELETE FROM contract_files WHERE id=?').run(id);
          return send(res, 200, { ok: true });
        }
        return send(res, 400, { error: 'unknown action' });
      }
      return send(res, 404, { error: 'not found' });
    }

    // ================= Step 2: projects =================
    if (parts[0] === 'projects' || (parts[0] === 'admin' && parts[1] === 'projects')) {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      const isAdminRoute = parts[0] === 'admin';

      if (isAdminRoute) {
        if (!acct.is_admin) return send(res, 403, { error: 'admins only' });
        if (req.method === 'GET') {
          const id = u.searchParams.get('id');
          if (id) { const r = projectDetail(id); return r ? send(res, 200, r) : send(res, 404, { error: 'no such project' }); }
          const projects = db.prepare('SELECT * FROM projects ORDER BY (completed_at IS NOT NULL), updated_at DESC').all()
            .map((p) => ({ ...p, ...projBusiness(p), pm_name: p.pm_username }));
          const emps = db.prepare('SELECT username, name, does_project_work, is_project_manager FROM accounts WHERE active=1').all();
          const pms = emps.filter((e) => e.is_project_manager).map((e) => ({ username: e.username, name: e.name }));
          const workers = emps.filter((e) => e.does_project_work).map((e) => ({ username: e.username, name: e.name }));
          return send(res, 200, { projects, candidates: { pms, workers } });
        }
        if (READ_ONLY) return send(res, 405, { error: 'read-only' });
        if (req.method === 'POST') {
          const d = await readBody(req);
          const project = getProject(d.id); if (!project) return send(res, 404, { error: 'no such project' });
          if (d.action === 'set_pm') {
            const pm = String(d.pm || '').trim().toLowerCase();
            if (pm) { const e = findAccount(pm); if (!e) return send(res, 404, { error: 'no worker with that username' }); if (!e.is_project_manager) return send(res, 400, { error: "that worker isn't a project manager" }); if (!e.active) return send(res, 400, { error: 'that worker is archived' }); }
            db.prepare('UPDATE projects SET pm_username=?, updated_at=? WHERE id=?').run(pm, now(), project.id);
            return send(res, 200, { ok: true });
          }
          if (d.action === 'add_worker') {
            const un = String(d.username || '').trim().toLowerCase(); if (!un) return send(res, 400, { error: 'which worker?' });
            const e = findAccount(un); if (!e) return send(res, 404, { error: 'no worker with that username' }); if (!e.does_project_work) return send(res, 400, { error: "that worker isn't a project worker" }); if (!e.active) return send(res, 400, { error: 'that worker is archived' });
            db.prepare('INSERT OR IGNORE INTO project_workers (project_id, username, added_by) VALUES (?,?,?)').run(project.id, un, acct.username);
            return send(res, 200, { ok: true });
          }
          if (d.action === 'remove_worker') {
            const un = String(d.username || '').trim().toLowerCase(); if (!un) return send(res, 400, { error: 'which worker?' });
            db.prepare('DELETE FROM project_workers WHERE project_id=? AND username=?').run(project.id, un);
            return send(res, 200, { ok: true });
          }
          return send(res, 400, { error: 'unknown action' });
        }
        return send(res, 405, { error: 'method not allowed' });
      }

      // employee projects route
      if (!hasProjects(acct)) return send(res, 403, { error: "projects aren't enabled for you" });
      const me = acct.username;
      const isPMnow = isPM(acct);
      const role = { worker: !!acct.does_project_work || !!acct.is_admin, pm: isPMnow };
      const op = parts[1];

      if (req.method === 'GET') {
        if (op === 'list') { const leads = listProjectsAsLeads({ me, isPM: isPMnow }); return send(res, 200, { leads, projects: leads, role }); }
        if (op === 'my-steps') return send(res, 200, { steps: repStepNames(me) });
        if (op === 'calendar') return send(res, 200, { items: projectCalendar({ username: me, isPM: isPMnow }) });
        if (op === 'closed') {
          if (u.searchParams.get('outcome') === 'lost') return send(res, 200, { leads: [], reasons: {} });
          const done = listProjectsAsLeads({ me, isPM: isPMnow }).filter((p) => p.completed).map((p) => ({ ...p, cycle_outcome_at: p.completed_at, cycle_outcome_by: p.completed_by }));
          return send(res, 200, { leads: done, reasons: {} });
        }
        if (op === 'steps' || op === 'detail') {
          const p = getProject(u.searchParams.get('id')); if (!p) return send(res, 404, { error: 'no such project' });
          const isWorker = isWorkerOnProject(p.id, me);
          if (!isPMnow && !isWorker) return send(res, 403, { error: "that isn't one of your projects" });
          const can_edit = isPMnow && p.pm_username === me && !p.completed_at;
          if (op === 'detail') { const det = projectDetail(p.id); return send(res, 200, { ...det, can_edit, is_worker: isWorker, completed: !!p.completed_at, role }); }
          const { business } = projBusiness(p);
          return send(res, 200, { lead: { id: p.id, business, current_step_id: p.current_step_id, status: p.status, next_step: p.next_step, next_step_date: p.next_step_date, pm_name: p.pm_username, can_edit, is_worker: isWorker, completed: !!p.completed_at }, steps: projectSteps(p.id), workers: projectWorkers(p.id), can_edit, is_worker: isWorker, completed: !!p.completed_at, role });
        }
        return send(res, 404, { error: 'not found' });
      }
      if (READ_ONLY) return send(res, 405, { error: 'read-only' });
      if (req.method === 'POST') {
        const d = await readBody(req);
        if (op === 'task-update') {
          const r = workerTaskUpdate({ stepId: d.step_id ?? d.task_id, username: me, data: d });
          if (r == null) return send(res, 404, { error: 'no such task' });
          if (r.error) return send(res, 403, { error: r.error });
          const proj = getProject(r.project_id);
          if (proj && proj.completed_at) return send(res, 403, { error: 'this project is complete (read-only)' });
          return send(res, 200, { ok: true, step: r.step, task: r.step });
        }
        const project = getProject(d.id); if (!project) return send(res, 404, { error: 'no such project' });
        const manages = isPMnow && project.pm_username === me;
        if (!manages) return send(res, 403, { error: "you don't manage this project" });
        if (op === 'reopen') { const r = reopenProject({ id: project.id }); return send(res, 200, { ok: true, already: r.already }); }
        if (project.completed_at) return send(res, 403, { error: 'this project is complete — reopen it to edit' });
        if (op === 'save') { const r = editProject({ id: project.id, data: d }); return send(res, 200, { ok: true, changes: r.changes }); }
        if (op === 'complete') { const r = completeProject({ id: project.id, by: acct.name || me }); return send(res, 200, { ok: true, already: r.already }); }
        if (op === 'step-add') { const r = projStepAdd({ id: project.id, name: d.name, position: d.position, kind: d.kind, assignee: d.assignee, due_date: d.due_date, workers: d.workers, by: me }); if (r && r.error) return send(res, 400, { error: r.error }); return send(res, 200, { ok: true, step: r.step }); }
        if (op === 'step-edit') { const r = projStepEdit({ projectId: project.id, stepId: d.step_id, data: d, by: me }); if (r.notFound) return send(res, 404, { error: 'no such step' }); if (r.error) return send(res, 400, { error: r.error }); return send(res, 200, { ok: true, step: r.step }); }
        if (op === 'step-rename') { const r = projStepRename({ id: project.id, stepId: d.step_id, name: d.name }); if (r.notFound) return send(res, 404, { error: 'no such step' }); return send(res, 200, { ok: true, step: r.step }); }
        if (op === 'step-move') { const r = projStepMove({ id: project.id, order: d.order }); return send(res, 200, { ok: true, order: r.order }); }
        if (op === 'step-delete') { const r = projStepDelete({ id: project.id, stepId: d.step_id }); if (r.notFound) return send(res, 404, { error: 'no such step' }); return send(res, 200, { ok: true }); }
        if (op === 'step-notes') { const r = projStepNotes({ id: project.id, stepId: d.step_id, notes: d.notes }); if (r.notFound) return send(res, 404, { error: 'no such step' }); return send(res, 200, { ok: true, step: r.step }); }
        if (op === 'step-current') { const r = projStepSetCurrent({ id: project.id, stepId: d.step_id }); if (r.notFound) return send(res, 404, { error: 'no such step' }); return send(res, 200, { ok: true, current: r.current }); }
        return send(res, 404, { error: 'not found' });
      }
      return send(res, 405, { error: 'method not allowed' });
    }

    // ================= Setter workflow: the dialer / lead queue (CRM) =================
    if (parts[0] === 'crm') {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      if (!hasSales(acct)) return send(res, 403, { error: "the CRM isn't enabled for you" });
      const op = parts[1];
      const me = acct.username;
      const today = isDay(u.searchParams.get('today')) ? u.searchParams.get('today') : todayIso();
      const ds = String(u.searchParams.get('ds') || '');
      const cat = String(u.searchParams.get('cat') || '');
      const pipeline = normPipeline(u.searchParams.get('pipeline') ?? 'assigned');
      // a rep can only view a section they're enabled for.
      const canSee = (pl) => pl === 'prospecting' ? !!acct.does_prospecting : pl === 'inbound' ? !!acct.does_inbound
        : pl === 'assigned' ? Number(acct.does_assigned) !== 0 || !!acct.is_admin : true;
      const SCOPED = new Set(['day', 'bystatus', 'leads', 'stats', 'datasets']);
      if (SCOPED.has(op) && !canSee(pipeline)) return send(res, 403, { error: `the ${pipeline} section isn't enabled for you` });

      if (req.method === 'GET') {
        if (op === 'day') return send(res, 200, dialDayView({ me, from: u.searchParams.get('from'), to: u.searchParams.get('to'), mode: u.searchParams.get('mode'), ds, cat, pipeline, today }));
        if (op === 'bystatus') return send(res, 200, dialStatusView({ me, status: u.searchParams.get('status'), ds, cat, pipeline, today }));
        if (op === 'leads') return send(res, 200, dialAllLeads({ me, ds, cat, pipeline }));
        if (op === 'lead') { const r = dialLeadDetail(me, u.searchParams.get('id')); return r ? send(res, 200, r) : send(res, 404, { error: "that isn't one of your leads" }); }
        if (op === 'stats') return send(res, 200, dialHeader({ me, from: u.searchParams.get('from'), to: u.searchParams.get('to'), ds, cat, pipeline, today }));
        if (op === 'datasets') return send(res, 200, dialDatasets(me, pipeline));
        if (op === 'callerstats') return send(res, 200, callerStats(me, today));
        if (op === 'sendtargets') return send(res, 200, { targets: sendTargets(me) });
        if (op === 'categories') return send(res, 200, { categories: activeCategoryRows() });
        if (op === 'meta') return send(res, 200, { employee: { username: acct.username, name: acct.name }, statuses: DIAL_STATUSES,
          pipelines: { assigned: Number(acct.does_assigned) !== 0 || !!acct.is_admin, prospecting: !!acct.does_prospecting, inbound: !!acct.does_inbound },
          send_targets: sendTargets(me).length });
        return send(res, 404, { error: 'not found' });
      }
      if (READ_ONLY) return send(res, 405, { error: 'read-only' });
      if (req.method === 'POST') {
        const d = await readBody(req);
        const day = isDay(d.today) ? d.today : today;
        if (op === 'call') {
          if (!OUTCOMES[d.outcome]) return send(res, 400, { error: 'unknown outcome' });
          const r = dialLogCall({ me, name: acct.name, id: d.lead_id, outcome: d.outcome, note: d.note, followup: d.followup, today: day });
          if (!r) return send(res, 404, { error: "that isn't one of your leads" });
          return send(res, 200, { ok: true });
        }
        if (op === 'uncall') {
          const r = dialUncall({ me, id: d.lead_id, from: d.from, to: d.to });
          if (!r) return send(res, 404, { error: "that isn't one of your leads" });
          return send(res, 200, { removed: r.removed });
        }
        if (op === 'save') {
          const r = dialSaveLead(me, d);
          if (!r) return send(res, 404, { error: "that isn't one of your leads" });
          return send(res, 200, { ok: true, id: r.id, changes: r.changes });
        }
        if (op === 'addcycle') {
          const r = putInCycle(d.id, me, acct.name || me, 'rep');
          if (!r) return send(res, 404, { error: "that isn't one of your leads" });
          return send(res, 200, { ok: true, already: r.already });
        }
        if (op === 'addprospect') {
          if (!acct.does_prospecting) return send(res, 403, { error: "prospecting isn't enabled for you" });
          const data = d.lead && typeof d.lead === 'object' ? d.lead : d;
          const leadCategory = data.lead_category == null || data.lead_category === '' ? 'business' : String(data.lead_category);
          if (!isActiveCategory(leadCategory)) return send(res, 400, { error: 'unknown or archived lead category' });
          if (!String(data.business || '').trim() && !String(data.website || '').trim()) return send(res, 400, { error: 'a business name (or website) is required' });
          if (!d.confirm) {
            const dup = findDuplicateLead({ website: data.website, phone: data.phone, business: data.business, city: data.city });
            if (dup) return send(res, 200, { ok: false, duplicate: { id: dup.id, business: dup.business, city: dup.city, phone: dup.phone, website: dup.website, mine: dup.owner === me, owned: !!dup.owner, pipeline: dup.pipeline } });
          }
          const r = addProspect({ me, data, leadCategory });
          if (!r) return send(res, 400, { error: 'a business name (or website) is required' });
          audit({ actor: me, actorType: 'employee', action: 'prospect_added', target: `lead #${r.id} ${r.business || ''}`.trim(), details: { lead_id: r.id, lead_category: leadCategory, confirmed_duplicate: !!d.confirm } });
          return send(res, 200, { ok: true, id: r.id });
        }
        if (op === 'send') {
          const r = sendToCloser({ me, id: d.lead_id, to: d.to });
          if (r.reason) {
            const msg = r.reason === 'not_owner' ? "that isn't one of your leads"
              : r.reason === 'bad_pipeline' ? 'only leads in your assigned or prospecting list can be sent'
              : 'that isn\'t one of the closers you can send to';
            return send(res, 403, { error: msg });
          }
          audit({ actor: me, actorType: 'employee', action: 'lead_sent_to_closer', target: `lead #${r.before.id} ${r.before.business || ''}`.trim(), details: { to: r.after.owner, to_name: r.after.name } });
          return send(res, 200, { ok: true, to: r.after.owner, name: r.after.name });
        }
        return send(res, 404, { error: 'not found' });
      }
      return send(res, 405, { error: 'method not allowed' });
    }

    // ================= Setter workflow: admin worker profile =================
    if (parts[0] === 'admin' && parts[1] === 'worker' && req.method === 'GET') {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      if (!acct.is_admin) return send(res, 403, { error: 'admins only' });
      const uname = String(u.searchParams.get('u') || '').toLowerCase();
      const emp = db.prepare(`SELECT username, name, is_admin, active, does_assigned, does_prospecting, does_inbound,
        does_project_work, is_project_manager, created_at FROM accounts WHERE username=?`).get(uname);
      if (!emp) return send(res, 404, { error: 'no worker with that username' });
      const today = isDay(u.searchParams.get('today')) ? u.searchParams.get('today') : todayIso();
      const hhmm = /^\d{2}:\d{2}$/.test(u.searchParams.get('now') || '') ? u.searchParams.get('now') : '00:00';
      const bookings = db.prepare('SELECT * FROM bookings WHERE username=? ORDER BY day, time').all(uname);
      // calendar stats (mirror adminworker-stats.calendarStats)
      const dd = new Date(today + 'T12:00:00Z'); const monday = new Date(dd); monday.setUTCDate(dd.getUTCDate() - ((dd.getUTCDay() + 6) % 7));
      const sunday = new Date(monday); sunday.setUTCDate(monday.getUTCDate() + 6);
      const mon = monday.toISOString().slice(0, 10), sun = sunday.toISOString().slice(0, 10);
      const upcoming = bookings.filter((b) => b.day > today || (b.day === today && b.time >= hhmm));
      const totMins = bookings.reduce((s, b) => s + (b.duration_min || 0), 0);
      const calendar = {
        total: bookings.length, upcoming: upcoming.length, past: bookings.length - upcoming.length,
        this_week: bookings.filter((b) => b.day >= mon && b.day <= sun).length,
        this_month: bookings.filter((b) => String(b.day).startsWith(today.slice(0, 7))).length,
        hours_booked: Math.round(totMins / 6) / 10, avg_length: bookings.length ? Math.round(totMins / bookings.length) : 0,
        next: upcoming.slice(0, 5),
      };
      return send(res, 200, {
        employee: { name: emp.name, username: emp.username, created_at: emp.created_at, active: !!emp.active,
          is_admin: !!emp.is_admin, does_assigned: Number(emp.does_assigned) !== 0, does_prospecting: !!emp.does_prospecting,
          does_inbound: !!emp.does_inbound, does_project_work: !!emp.does_project_work, is_project_manager: !!emp.is_project_manager },
        calendar, crm: callerStats(uname, today), bookings,
      });
    }

    // ================= Setter workflow: staff unavailable blocks =================
    if (parts[0] === 'unavailable') {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      if (req.method === 'GET') {
        const staffId = u.searchParams.get('staff_id');
        return send(res, 200, { blocks: listUnavailable({ from: u.searchParams.get('from'), to: u.searchParams.get('to'), staffId: staffId ? Number(staffId) : null }) });
      }
      if (READ_ONLY) return send(res, 405, { error: 'read-only' });
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
      const d = await readBody(req);
      const admin = !!acct.is_admin;
      // who this write lands on: an admin targets any staff_id; a non-admin may only touch their OWN
      // staff row (resolved by staff.username = their username) — enforced here, not just in the UI.
      const resolveTarget = (requested) => {
        if (admin) { const s = db.prepare('SELECT * FROM staff WHERE id=?').get(Number(requested)); return s || null; }
        return db.prepare('SELECT * FROM staff WHERE lower(username)=?').get(acct.username) || null;
      };
      if (d.action === 'delete') {
        const blk = db.prepare('SELECT * FROM unavailable WHERE id=?').get(Number(d.id));
        if (!blk) return send(res, 404, { error: 'that block is already gone' });
        if (!admin) { const mine = db.prepare('SELECT id FROM staff WHERE lower(username)=?').get(acct.username); if (!mine || mine.id !== blk.staff_id) return send(res, 403, { error: 'you can only clear your own blocks' }); }
        db.prepare('DELETE FROM unavailable WHERE id=?').run(blk.id);
        return send(res, 200, { ok: true });
      }
      // block a range (default action)
      const staff = resolveTarget(d.staff_id);
      if (!staff) return send(res, admin ? 404 : 400, { error: admin ? 'no such staff member' : 'you have no staff record to block time on' });
      const DAY = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
      const days = [...new Set((Array.isArray(d.days) ? d.days : [d.day]).map(String))].filter((x) => DAY.test(x));
      const start = TIME.test(String(d.start_time)) ? d.start_time : '00:00';
      const end = TIME.test(String(d.end_time)) ? d.end_time : '23:59';
      const reason = String(d.reason || '').trim().slice(0, 200);
      if (!days.length) return send(res, 400, { error: 'pick a date' });
      if (mins(end) <= mins(start)) return send(res, 400, { error: 'the end time has to be after the start' });
      const ins = db.prepare('INSERT INTO unavailable (staff_id, day, start_time, end_time, reason, created_by) VALUES (?,?,?,?,?,?)');
      let added = 0, clash = 0;
      const lo = mins(start), hi = mins(end);
      for (const day of days) {
        // bookings already sitting inside this span (warning only, like the current CRM).
        clash += db.prepare('SELECT time, duration_min FROM bookings WHERE staff_id=? AND day=?').all(staff.id, day)
          .filter((b) => { const bs = mins(b.time); return bs < hi && bs + (b.duration_min || 0) > lo; }).length;
        ins.run(staff.id, day, start, end, reason, acct.username); added++;
      }
      return send(res, 200, { added, bookings_already_inside: clash, staff: { id: staff.id, name: staff.name } });
    }

    // ================= Admin area (FEATURES §7) — all admin-only =================
    // admins / employees / hiring / import-leads / refill / categories / team / activity
    const ADMIN_SUBS = new Set(['admins', 'employees', 'hiring', 'import-leads', 'refill', 'categories', 'team', 'activity']);
    if (parts[0] === 'admin' && ADMIN_SUBS.has(parts[1])) {
      const acct = currentUser(req);
      if (!acct) return send(res, 401, { error: 'sign in' });
      if (!acct.is_admin) return send(res, 403, { error: 'admins only' });
      const sub = parts[1];
      const writeGuard = () => READ_ONLY && req.method === 'POST';

      // ---------- Activity log (read-only feed: audit_log + stage_history) ----------
      if (sub === 'activity') {
        if (req.method !== 'GET') return send(res, 405, { error: 'the activity log is read-only' });
        const actor = String(u.searchParams.get('actor') || '').toLowerCase();
        const action = String(u.searchParams.get('action') || '');
        const from = isDay(u.searchParams.get('from')) ? u.searchParams.get('from') : '';
        const to = isDay(u.searchParams.get('to')) ? u.searchParams.get('to') : '';
        const limit = Math.min(Number(u.searchParams.get('limit')) || 500, 2000);
        const portal = db.prepare('SELECT actor, actor_type, action, target, details, at FROM audit_log ORDER BY at DESC, id DESC LIMIT 2000').all()
          .map((e) => ({ ...e, details: (() => { try { return JSON.parse(e.details || '{}'); } catch { return {}; } })(), source: 'portal' }));
        const crm = db.prepare('SELECT actor, actor_type, field AS action, lead_id, old_value, new_value, at FROM stage_history ORDER BY at DESC, id DESC LIMIT 2000').all()
          .map((e) => ({ actor: e.actor, actor_type: e.actor_type, action: e.action, target: `lead #${e.lead_id}`,
            details: { from: e.old_value, to: e.new_value }, at: e.at, source: 'crm' }));
        let events = [...portal, ...crm]
          .filter((e) => !actor || String(e.actor || '').toLowerCase().includes(actor))
          .filter((e) => !action || e.action === action)
          .filter((e) => !from || String(e.at) >= from)
          .filter((e) => !to || String(e.at) <= to + ' 23:59:59')
          .sort((a, b) => String(b.at).localeCompare(String(a.at)))
          .slice(0, limit);
        return send(res, 200, { events });
      }

      // ---------- Lead categories (read-only; CLI/backend-managed in the real CRM) ----------
      if (sub === 'categories') {
        if (req.method === 'GET') return send(res, 200, { categories: allCategoryRows() });
        return send(res, 405, { error: 'lead categories are managed from the backend, not the web app' });
      }

      // ---------- Team (executives + their members) ----------
      if (sub === 'team') {
        if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
        const execs = db.prepare(`SELECT ${EMP_COLS} FROM accounts WHERE is_admin=0 AND is_executive=1 AND archived_at IS NULL ORDER BY name`).all().map(empRow);
        const today = isDay(u.searchParams.get('today')) ? u.searchParams.get('today') : todayIso();
        const executives = execs.map((e) => ({
          executive: { name: e.name, username: e.username },
          members: db.prepare(`SELECT ${EMP_COLS} FROM accounts WHERE manager_username=? AND archived_at IS NULL ORDER BY name`).all(e.username)
            .map((m) => ({ employee: { name: m.name, username: m.username, created_at: m.created_at, last_login: m.last_login },
              crm: callerStats(m.username, today) })),
        }));
        return send(res, 200, { executives, today });
      }

      // ---------- Lead import (bulk) ----------
      if (sub === 'import-leads') {
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (writeGuard()) return send(res, 405, { error: 'read-only' });
        const d = await readBody(req);
        const dataset = String(d.dataset || '').trim().slice(0, 200);
        const leadCategory = d.lead_category == null || d.lead_category === '' ? 'business' : String(d.lead_category);
        const leads = Array.isArray(d.leads) ? d.leads : null;
        if (!dataset) return send(res, 400, { error: 'dataset is required' });
        if (!isActiveCategory(leadCategory)) return send(res, 400, { error: 'unknown or archived lead category' });
        if (!leads) return send(res, 400, { error: 'leads must be an array' });
        if (leads.length > 2000) return send(res, 413, { error: 'too many leads (max 2000 per batch)' });
        if (!leads.every((l) => l && typeof l === 'object' && !Array.isArray(l))) return send(res, 400, { error: 'every lead must be an object' });
        let result;
        try { result = importLeads({ dataset, leadCategory, leads }); }
        catch (e) { audit({ actor: acct.username, action: 'leads_import_failed', target: dataset, details: { error: e.message, count: leads.length } }); return send(res, 400, { error: `import failed: ${e.message}` }); }
        audit({ actor: acct.username, action: 'leads_imported', target: dataset, details: { lead_category: leadCategory, count: leads.length, inserted: result.inserted, updated: result.updated, skipped: result.skipped, errors: result.errors.length } });
        return send(res, 200, result);
      }

      // ---------- Refill ----------
      if (sub === 'refill') {
        if (req.method === 'GET') {
          const uu = String(u.searchParams.get('u') || '').toLowerCase();
          if (!uu) return send(res, 400, { error: 'which worker?' });
          if (!findEmp(uu)) return send(res, 404, { error: 'no worker with that username' });
          const plan = getRefillPlan(uu);
          return send(res, 200, { total: plan.total, categories: plan.categories, industries: listIndustries() });
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (writeGuard()) return send(res, 405, { error: 'read-only' });
        const d = await readBody(req);
        const emp = findEmp(String(d.username || '').toLowerCase());
        if (!emp) return send(res, 404, { error: 'no worker with that username' });
        if (Array.isArray(d.allocations)) {
          const r = setRefillPlan({ username: emp.username, total: d.total, allocations: d.allocations, by: acct.username });
          if (!r.ok) return send(res, 400, { error: r.error });
          audit({ actor: acct.username, action: 'refill_plan_set', target: emp.username, details: { total: r.total, categories: r.categories } });
          const plan = getRefillPlan(emp.username);
          return send(res, 200, { ok: true, total: plan.total, categories: plan.categories });
        }
        const amount = Math.round(Number(d.amount));
        if (!(amount > 0 && amount <= 500)) return send(res, 400, { error: 'leads per load must be 1-500' });
        if (d.key == null || d.key === '') {
          for (const c of activeCategoryRows()) {
            const row = db.prepare('SELECT enabled, industry_id FROM worker_refill WHERE username=? AND category_key=?').get(emp.username, c.key);
            setCategoryRefill({ username: emp.username, key: c.key, amount, enabled: row ? !!row.enabled : false, industryId: row ? row.industry_id : null, by: acct.username });
          }
          audit({ actor: acct.username, action: 'refill_amount_all_set', target: emp.username, details: { amount } });
          return send(res, 200, { ok: true, total: getRefillPlan(emp.username).total, categories: getRefillPlan(emp.username).categories });
        }
        const key = String(d.key);
        if (!isActiveCategory(key)) return send(res, 400, { error: 'unknown or archived category' });
        let industryId = null;
        if (key === 'agency' && d.industry_id != null && d.industry_id !== '') {
          const ind = industryById(d.industry_id);
          if (!ind) return send(res, 400, { error: 'unknown industry' });
          industryId = ind.id;
        }
        const { before, after } = setCategoryRefill({ username: emp.username, key, amount, enabled: !!d.enabled, industryId, by: acct.username });
        audit({ actor: acct.username, action: 'refill_category_set', target: emp.username, details: { category: key, before, after } });
        return send(res, 200, { ok: true, total: getRefillPlan(emp.username).total, categories: getRefillPlan(emp.username).categories });
      }

      // ---------- Hiring ----------
      if (sub === 'hiring') {
        if (req.method === 'GET') return send(res, 200, { hires: db.prepare('SELECT id, name, notes, created_by, created_at, updated_at FROM hires ORDER BY created_at DESC').all() });
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (writeGuard()) return send(res, 405, { error: 'read-only' });
        const d = await readBody(req);
        if (d.action === 'delete') {
          const gone = db.prepare('SELECT * FROM hires WHERE id=?').get(Number(d.id));
          if (!gone) return send(res, 404, { error: 'that entry is already gone' });
          db.prepare('DELETE FROM hires WHERE id=?').run(gone.id);
          audit({ actor: acct.username, action: 'hire_removed', target: gone.name, details: { id: gone.id } });
          return send(res, 200, { ok: true });
        }
        const name = String(d.name || '').trim().slice(0, 300);
        const notes = String(d.notes || '').slice(0, 50000);
        if (!name) return send(res, 400, { error: 'give them a name' });
        if (d.action === 'update') {
          const row = db.prepare('SELECT * FROM hires WHERE id=?').get(Number(d.id));
          if (!row) return send(res, 404, { error: 'no such entry' });
          db.prepare("UPDATE hires SET name=?, notes=?, updated_at=datetime('now') WHERE id=?").run(name, notes, row.id);
          audit({ actor: acct.username, action: 'hire_updated', target: name, details: { id: row.id } });
          return send(res, 200, { hire: db.prepare('SELECT * FROM hires WHERE id=?').get(row.id) });
        }
        const info = db.prepare('INSERT INTO hires (name, notes, created_by) VALUES (?,?,?)').run(name, notes, acct.username);
        audit({ actor: acct.username, action: 'hire_added', target: name, details: { id: Number(info.lastInsertRowid) } });
        return send(res, 200, { hire: db.prepare('SELECT * FROM hires WHERE id=?').get(Number(info.lastInsertRowid)) });
      }

      // ---------- Admins ----------
      if (sub === 'admins') {
        if (req.method === 'GET')
          return send(res, 200, { admins: db.prepare('SELECT id, username, name, active, created_by, created_at, last_login FROM accounts WHERE is_admin=1 ORDER BY active DESC, created_at').all(), me: { username: acct.username } });
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (writeGuard()) return send(res, 405, { error: 'read-only' });
        const d = await readBody(req);
        const username = String(d.username || '').trim().toLowerCase();
        if (d.action === 'create') {
          const name = String(d.name || '').trim().slice(0, 80);
          if (!name || !ADMIN_USERNAME.test(username)) return send(res, 400, { error: 'name + username (3-32 letters, numbers, . _ -) required' });
          if (db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username)) return send(res, 409, { error: 'that username is taken' });
          const password = genPassword();
          db.prepare('INSERT INTO accounts (username, password_hash, name, is_admin, active, created_by, does_assigned) VALUES (?,?,?,1,1,?,0)')
            .run(username, bcrypt.hashSync(password, 10), name, acct.username);
          audit({ actor: acct.username, action: 'admin_created', target: username, details: { name } });
          return send(res, 200, { ok: true, username, password });
        }
        const target = db.prepare('SELECT id, username, active FROM accounts WHERE username=? AND is_admin=1').get(username);
        if (!target) return send(res, 404, { error: 'no admin with that username' });
        if (d.action === 'password' || d.action === 'regenerate') {
          const generated = d.action === 'regenerate';
          const password = generated ? genPassword() : String(d.password || '');
          if (password.length < 10) return send(res, 400, { error: 'admin passwords need at least 10 characters' });
          db.prepare('UPDATE accounts SET password_hash=?, session_ver=session_ver+1 WHERE id=?').run(bcrypt.hashSync(password, 10), target.id);
          audit({ actor: acct.username, action: generated ? 'admin_password_regenerated' : 'admin_password_changed', target: username, details: { self: target.username === acct.username } });
          return send(res, 200, { ok: true, ...(generated ? { password } : {}) });
        }
        if (d.action === 'deactivate') {
          if (target.username === acct.username) return send(res, 400, { error: "you can't deactivate your own account" });
          const others = db.prepare('SELECT COUNT(*) n FROM accounts WHERE is_admin=1 AND active=1 AND id<>?').get(target.id).n;
          if (others < 1) return send(res, 400, { error: "can't deactivate the last active admin" });
          db.prepare('UPDATE accounts SET active=0 WHERE id=?').run(target.id);
          audit({ actor: acct.username, action: 'admin_deactivated', target: username });
          return send(res, 200, { ok: true });
        }
        if (d.action === 'reactivate') {
          db.prepare('UPDATE accounts SET active=1 WHERE id=?').run(target.id);
          audit({ actor: acct.username, action: 'admin_reactivated', target: username });
          return send(res, 200, { ok: true });
        }
        return send(res, 400, { error: 'unknown action' });
      }

      // ---------- Employees (workers) ----------
      if (sub === 'employees') {
        if (req.method === 'GET') {
          const all = db.prepare(`SELECT ${EMP_COLS} FROM accounts WHERE is_admin=0 ORDER BY created_at DESC`).all().map(empRow);
          const closerLinks = {}, workerCategories = {};
          for (const e of all) {
            closerLinks[e.username] = db.prepare('SELECT closer FROM setter_closers WHERE setter=? ORDER BY closer').all(e.username).map((r) => r.closer);
            const wc = {};
            for (const r of db.prepare('SELECT category_key, enabled FROM worker_categories WHERE username=?').all(e.username)) wc[r.category_key] = !!r.enabled;
            workerCategories[e.username] = wc;   // missing key = shown by default
          }
          return send(res, 200, { employees: all.filter((e) => !e.archived_at), archived: all.filter((e) => e.archived_at),
            closers: all.filter((e) => e.does_inbound && !e.archived_at).map((e) => ({ username: e.username, name: e.name })),
            executives: all.filter((e) => e.is_executive && !e.archived_at).map((e) => ({ username: e.username, name: e.name })),
            closerLinks, workerCategories, categories: activeCategoryRows() });
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (writeGuard()) return send(res, 405, { error: 'read-only' });
        const d = await readBody(req);
        const username = String(d.username || '').trim().toLowerCase();
        if (d.action === 'create') {
          const name = String(d.name || '').trim().slice(0, 80);
          if (!name || !ADMIN_USERNAME.test(username)) return send(res, 400, { error: 'name + username (3-32 letters, numbers, . _ -) required' });
          if (db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username)) return send(res, 409, { error: 'that username is taken' });
          const password = genPassword();
          db.prepare('INSERT INTO accounts (username, password_hash, name, is_admin, active, created_by, does_assigned) VALUES (?,?,?,0,1,?,1)')
            .run(username, bcrypt.hashSync(password, 10), name, acct.username);
          audit({ actor: acct.username, action: 'worker_created', target: username, details: { name } });
          return send(res, 200, { ok: true, username, password });
        }
        if (d.action === 'reset_password') {
          const emp = findEmp(username); if (!emp) return send(res, 404, { error: 'no worker with that username' });
          const password = genPassword();
          db.prepare('UPDATE accounts SET password_hash=?, session_ver=session_ver+1 WHERE username=? AND is_admin=0').run(bcrypt.hashSync(password, 10), username);
          audit({ actor: acct.username, action: 'worker_password_reset', target: username, details: { signed_out_everywhere: true } });
          return send(res, 200, { ok: true, username, password });
        }
        if (d.action === 'archive') {
          const emp = findEmp(username); if (!emp) return send(res, 404, { error: 'no worker with that username' });
          if (emp.archived_at) return send(res, 200, { ok: true, already: true, moved: 0 });
          // archived rep's open leads go back to the unassigned pool
          const moved = db.prepare("UPDATE leads SET owner='' WHERE owner=? AND status NOT IN ('closed')").run(username).changes;
          db.prepare("UPDATE accounts SET archived_at=datetime('now'), archived_by=?, manager_username='' WHERE username=? AND is_admin=0").run(acct.username, username);
          audit({ actor: acct.username, action: 'employee_archived', target: username, details: { leads_moved: moved, to: '(pool)' } });
          return send(res, 200, { ok: true, moved });
        }
        if (d.action === 'restore') {
          const emp = findEmp(username); if (!emp) return send(res, 404, { error: 'no worker with that username' });
          if (!emp.archived_at) return send(res, 200, { ok: true, already: true });
          db.prepare('UPDATE accounts SET archived_at=NULL, archived_by=NULL WHERE username=? AND is_admin=0').run(username);
          audit({ actor: acct.username, action: 'employee_restored', target: username });
          return send(res, 200, { ok: true });
        }
        if (d.action === 'set_work') {
          const emp = findEmp(username); if (!emp) return send(res, 404, { error: 'no worker with that username' });
          const KEYS = ['does_assigned', 'does_prospecting', 'does_inbound', 'does_project_work', 'is_project_manager'];
          const sets = [], params = [];
          for (const k of KEYS) if (k in d) { sets.push(`${k}=?`); params.push(d[k] ? 1 : 0); }
          if (!sets.length) return send(res, 400, { error: 'nothing to change' });
          db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE username=? AND is_admin=0`).run(...params, username);
          const row = findEmp(username);
          audit({ actor: acct.username, action: 'worker_pipelines_set', target: username, details: { after: row } });
          return send(res, 200, { ok: true, ...row });
        }
        if (d.action === 'set_category') {
          const emp = findEmp(username); if (!emp) return send(res, 404, { error: 'no worker with that username' });
          const key = String(d.key || '');
          if (!isActiveCategory(key)) return send(res, 400, { error: 'unknown or archived category' });
          db.prepare(`INSERT INTO worker_categories (username, category_key, enabled, updated_by, updated_at) VALUES (?,?,?,?,datetime('now'))
            ON CONFLICT(username, category_key) DO UPDATE SET enabled=excluded.enabled, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
            .run(username, key, d.enabled ? 1 : 0, acct.username);
          audit({ actor: acct.username, action: 'worker_category_set', target: username, details: { key, enabled: !!d.enabled } });
          return send(res, 200, { ok: true });
        }
        if (d.action === 'link_closer' || d.action === 'unlink_closer') {
          const closer = String(d.closer || '').trim().toLowerCase();
          if (!username || !closer) return send(res, 400, { error: 'need the worker and the closer' });
          if (closer === username) return send(res, 400, { error: "a worker can't send to themselves" });
          const setter = findEmp(username); if (!setter) return send(res, 404, { error: 'no worker with that username' });
          if (d.action === 'link_closer') {
            const tgt = findEmp(closer); if (!tgt) return send(res, 404, { error: 'no worker with that username' });
            if (!tgt.does_inbound) return send(res, 400, { error: "that worker isn't a closer" });
            if (tgt.archived_at) return send(res, 400, { error: 'that closer is archived' });
            db.prepare('INSERT INTO setter_closers (setter, closer, created_by) VALUES (?,?,?) ON CONFLICT(setter, closer) DO NOTHING').run(username, closer, acct.username);
            audit({ actor: acct.username, action: 'closer_linked', target: username, details: { setter: username, closer } });
            return send(res, 200, { ok: true });
          }
          db.prepare('DELETE FROM setter_closers WHERE setter=? AND closer=?').run(username, closer);
          audit({ actor: acct.username, action: 'closer_unlinked', target: username, details: { setter: username, closer } });
          return send(res, 200, { ok: true });
        }
        if (d.action === 'set_executive') {
          const emp = findEmp(username); if (!emp) return send(res, 404, { error: 'no worker with that username' });
          if (emp.archived_at) return send(res, 400, { error: 'that worker is archived' });
          const makeExec = !!d.executive;
          if (emp.is_executive === makeExec) return send(res, 200, { ok: true, already: true, is_executive: makeExec });
          db.prepare('UPDATE accounts SET is_executive=? WHERE username=? AND is_admin=0').run(makeExec ? 1 : 0, username);
          if (!makeExec) db.prepare("UPDATE accounts SET manager_username='' WHERE manager_username=?").run(username);
          audit({ actor: acct.username, action: makeExec ? 'employee_promoted_executive' : 'employee_demoted_executive', target: username, details: makeExec ? {} : { team_cleared: true } });
          return send(res, 200, { ok: true, is_executive: makeExec });
        }
        if (d.action === 'team_add') {
          const member = String(d.member || '').trim().toLowerCase();
          if (!username || !member) return send(res, 400, { error: 'need the executive and the member' });
          if (member === username) return send(res, 400, { error: "an executive can't be on their own team" });
          const exec = findEmp(username); if (!exec || !exec.is_executive) return send(res, 400, { error: "that worker isn't an executive" });
          if (exec.archived_at) return send(res, 400, { error: 'that executive is archived' });
          const rep = findEmp(member); if (!rep) return send(res, 404, { error: 'no worker with that username' });
          if (rep.archived_at) return send(res, 400, { error: 'that worker is archived' });
          const from = rep.manager_username || '';
          if (from === username) return send(res, 200, { ok: true, already: true });
          db.prepare('UPDATE accounts SET manager_username=? WHERE username=? AND is_admin=0').run(username, member);
          audit({ actor: acct.username, action: 'team_member_added', target: member, details: { executive: username, moved_from: from || null } });
          return send(res, 200, { ok: true, moved_from: from || '' });
        }
        if (d.action === 'team_remove') {
          const member = String(d.member || '').trim().toLowerCase();
          if (!username || !member) return send(res, 400, { error: 'need the executive and the member' });
          const rep = findEmp(member); if (!rep) return send(res, 404, { error: 'no worker with that username' });
          if ((rep.manager_username || '') !== username) return send(res, 200, { ok: true, already: true });
          db.prepare("UPDATE accounts SET manager_username='' WHERE username=? AND is_admin=0").run(member);
          audit({ actor: acct.username, action: 'team_member_removed', target: member, details: { executive: username } });
          return send(res, 200, { ok: true });
        }
        return send(res, 400, { error: 'unknown action' });
      }
      return send(res, 404, { error: 'unknown admin route' });
    }

    // -------- generic resource CRUD --------
    const cfg = RESOURCES[parts[0]];
    if (cfg) {
      if (req.method === 'GET') {
        if (parts[1]) return getOne(res, cfg, parts[1]);
        return listResource(res, cfg, u);
      }
      if (READ_ONLY) return send(res, 405, { error: 'read-only' });
      const actor = currentUser(req);
      if (!actor) return send(res, 401, { error: 'sign in to make changes' });
      if (req.method === 'POST' && !parts[1]) return createOne(res, cfg, await readBody(req));
      if ((req.method === 'PUT' || req.method === 'PATCH') && parts[1])
        return updateOne(res, cfg, parts[1], await readBody(req), actor.username);
      if (req.method === 'DELETE' && parts[1]) return deleteOne(res, cfg, parts[1]);
      return send(res, 405, { error: 'method not allowed' });
    }

    return send(res, 404, { error: 'unknown route' });
  } catch (e) {
    if (res.headersSent) { console.error('[api] post-response error:', e); return; }
    return send(res, 500, { error: String((e && e.message) || e) });
  }
});

server.listen(PORT, () => {
  console.log(`[crss-crm-ui api] ${READ_ONLY ? 'READ-ONLY ' : ''}on http://localhost:${PORT}  db=${DB_PATH}`);
});

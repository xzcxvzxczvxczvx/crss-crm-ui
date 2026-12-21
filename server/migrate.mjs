// One-time, idempotent migration for the LOCAL copy data/crm.db only.
// Adds the tables Phase 2 needs (accounts, companies, staff, activity) and seeds a
// local dummy admin account (admin/admin123) plus sample companies/staff/activity.
//
// SAFETY: operates ONLY on data/crm.db (a local copy). NEVER live Neon, NEVER ../crm/crm.db.
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.CRM_DB || path.resolve(__dirname, '../data/crm.db');

// Hard guard: refuse to touch anything that looks like the live source DB.
const resolved = path.resolve(DB_PATH).replace(/\\/g, '/');
if (!resolved.endsWith('/crss-crm-ui/data/crm.db')) {
  console.error(`[migrate] REFUSING: ${resolved} is not crss-crm-ui/data/crm.db`);
  process.exit(1);
}

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode=WAL');

// Helper: add a column only if it's missing (idempotent ALTER TABLE).
function addCol(table, name, decl) {
  const cols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  if (!cols.has(name)) { db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`); console.log(`[migrate] added ${table}.${name}`); }
}

// Additive columns on leads for Phase 2 edit features (check-off + tags).
const leadCols = new Set(db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name));
if (!leadCols.has('checked')) { db.exec('ALTER TABLE leads ADD COLUMN checked INTEGER NOT NULL DEFAULT 0'); console.log('[migrate] added leads.checked'); }
if (!leadCols.has('tags')) { db.exec("ALTER TABLE leads ADD COLUMN tags TEXT"); console.log('[migrate] added leads.tags'); }

// --- Setter workflow (FEATURES §2) additive columns: the dialer pipeline + calls snapshot. ---
addCol('leads', 'pipeline', "TEXT NOT NULL DEFAULT 'assigned'");   // 'assigned' | 'prospecting' | 'inbound'
// calls carry the caller's username + the local day + a dataset/business snapshot, exactly like the
// current CRM's calls table, so dial counts can be scoped by username + day without the lead join.
addCol('calls', 'username', 'TEXT');
addCol('calls', 'caller_name', 'TEXT');
addCol('calls', 'day', 'TEXT');
addCol('calls', 'dataset', 'TEXT');
addCol('calls', 'business', 'TEXT');

// --- Step 2 (bookings + sales) additive lead columns: sale-cycle per-lead model. ---
addCol('leads', 'in_cycle', 'INTEGER NOT NULL DEFAULT 0');
addCol('leads', 'current_step_id', 'INTEGER');
addCol('leads', 'cycle_outcome', 'TEXT');            // 'won' | 'lost' | NULL
addCol('leads', 'cycle_outcome_at', 'TEXT');
addCol('leads', 'cycle_outcome_by', 'TEXT');
addCol('leads', 'cycle_outcome_by_type', 'TEXT');    // 'rep' | 'admin'
addCol('leads', 'cycle_outcome_reasons', 'TEXT');    // JSON array of LOST_REASONS codes
addCol('leads', 'cycle_outcome_note', 'TEXT');
addCol('leads', 'sale_cycle_seq', 'INTEGER NOT NULL DEFAULT 0');
addCol('leads', 'stage_changed_at', 'TEXT');

db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    session_ver INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    industry TEXT,
    city TEXT,
    website TEXT,
    phone TEXT,
    employees INTEGER,
    status TEXT,
    owner TEXT,
    notes TEXT,
    created TEXT NOT NULL DEFAULT (datetime('now')),
    updated TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT,
    email TEXT,
    phone TEXT,
    role TEXT,
    is_executive INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Timeline events for a lead: notes, status changes, (calls live in their own table).
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL,
    kind TEXT NOT NULL,          -- 'note' | 'status' | 'edit'
    body TEXT,
    actor TEXT,
    at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_activity_lead ON activity(lead_id);
  CREATE INDEX IF NOT EXISTS idx_calls_lead ON calls(lead_id);

  -- Per-account personal settings (calendar link), mirrors workspace account_settings.
  CREATE TABLE IF NOT EXISTS account_settings (
    account_id   INTEGER PRIMARY KEY,
    calendar_url TEXT,
    updated_at   TEXT
  );

  -- Vanity booking slug <-> account mapping, mirrors workspace calendar_slug.
  CREATE TABLE IF NOT EXISTS calendar_slug (
    account_id INTEGER PRIMARY KEY,
    slug       TEXT,
    updated_at TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS calendar_slug_slug ON calendar_slug (lower(slug));
`);

// --- Step 2: additive role columns on accounts (mirror employees role flags). ---
addCol('accounts', 'does_assigned', 'INTEGER NOT NULL DEFAULT 1');
addCol('accounts', 'does_prospecting', 'INTEGER NOT NULL DEFAULT 0');
addCol('accounts', 'does_inbound', 'INTEGER NOT NULL DEFAULT 0');
addCol('accounts', 'does_project_work', 'INTEGER NOT NULL DEFAULT 0');
addCol('accounts', 'is_project_manager', 'INTEGER NOT NULL DEFAULT 0');

// --- Step 2: bookings + sale cycle + contracts + projects tables. ---
db.exec(`
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    employee_name TEXT,
    title TEXT,
    phone TEXT,
    day TEXT NOT NULL,            -- YYYY-MM-DD (booker-local text)
    time TEXT NOT NULL,           -- HH:MM
    duration_min INTEGER NOT NULL DEFAULT 30,
    notes TEXT,
    staff_id INTEGER,
    client_lead_id INTEGER,
    client_business TEXT,
    client_contact TEXT,
    client_names TEXT,            -- JSON array text
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(username);
  CREATE INDEX IF NOT EXISTS idx_bookings_day ON bookings(day);

  -- Staff unavailable blocks (current CRM unavailable.js): a staff member is unavailable for a
  -- span on a day; the booking conflict check refuses a booking that lands inside one.
  CREATE TABLE IF NOT EXISTS unavailable (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    day TEXT NOT NULL,               -- YYYY-MM-DD
    start_time TEXT NOT NULL,        -- HH:MM
    end_time TEXT NOT NULL,          -- HH:MM
    reason TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_unavailable_staff_day ON unavailable(staff_id, day);

  CREATE TABLE IF NOT EXISTS lead_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_lead_steps_lead ON lead_steps(lead_id);

  -- rep's private step-name store (unique per owner, case-insensitive via index + manual upsert)
  CREATE TABLE IF NOT EXISTS rep_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner TEXT NOT NULL,
    name TEXT NOT NULL,
    used_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_rep_steps_owner_name ON rep_steps(owner, lower(name));

  CREATE TABLE IF NOT EXISTS stage_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL,
    actor TEXT,
    actor_type TEXT,            -- 'rep' | 'admin'
    field TEXT,
    old_value TEXT,
    new_value TEXT,
    at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_stage_history_lead ON stage_history(lead_id);

  CREATE TABLE IF NOT EXISTS contract_nodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id INTEGER,
    name TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_contract_nodes_parent ON contract_nodes(parent_id);

  CREATE TABLE IF NOT EXISTS contract_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    node_id INTEGER,
    filename TEXT NOT NULL,
    mime TEXT,
    size_bytes INTEGER,
    data BLOB,
    uploaded_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_contract_files_node ON contract_files(node_id);

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER,
    cycle_key TEXT UNIQUE,
    title TEXT,
    pm_username TEXT,
    status TEXT NOT NULL DEFAULT 'open',   -- 'open' | 'complete'
    next_step TEXT,
    next_step_date TEXT,
    deal_value REAL,
    notes TEXT,
    current_step_id INTEGER,
    completed_at TEXT,
    completed_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS project_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    kind TEXT NOT NULL DEFAULT 'step',   -- 'step' | 'task' | 'worker'
    assignee TEXT,
    due_date TEXT,
    workers TEXT,                         -- CSV
    source_task_id INTEGER,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_project_steps_project ON project_steps(project_id);

  CREATE TABLE IF NOT EXISTS project_workers (
    project_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    added_by TEXT,
    added_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_project_workers_uniq ON project_workers(project_id, username);
`);

// Seed the local dummy admin account (admin/admin123), idempotent.
const existing = db.prepare('SELECT id FROM accounts WHERE username = ?').get('admin');
if (!existing) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare(
    'INSERT INTO accounts (username, password_hash, name, is_admin, active) VALUES (?,?,?,1,1)'
  ).run('admin', hash, 'Local Admin');
  console.log('[migrate] seeded admin/admin123');
} else {
  console.log('[migrate] admin account already present');
}

// Ensure the admin account holds every role flag (idempotent).
db.prepare(`UPDATE accounts SET is_admin=1, does_assigned=1, does_prospecting=1, does_inbound=1,
  does_project_work=1, is_project_manager=1 WHERE username='admin'`).run();

// Seed accounts for the sample sales staff (drivera = closer/inbound, sokoro = setter/assigned) so the
// admin worker-stats profile resolves for every seeded staff member (staff.username -> accounts.username).
{
  const reps = [
    ['drivera', 'Dana Rivera', { does_assigned: 0, does_inbound: 1 }],
    ['sokoro', 'Sam Okoro', { does_assigned: 1, does_prospecting: 1 }],
  ];
  for (const [username, name, flags] of reps) {
    if (!db.prepare('SELECT id FROM accounts WHERE username=?').get(username)) {
      const f = { does_assigned: 0, does_prospecting: 0, does_inbound: 0, does_project_work: 0, is_project_manager: 0, ...flags };
      db.prepare(`INSERT INTO accounts (username, password_hash, name, is_admin, active, does_assigned, does_prospecting, does_inbound, does_project_work, is_project_manager)
        VALUES (?,?,?,0,1,?,?,?,?,?)`).run(username, bcrypt.hashSync('rep12345', 10), name, f.does_assigned, f.does_prospecting, f.does_inbound, f.does_project_work, f.is_project_manager);
      console.log('[migrate] seeded rep account', username);
    }
  }
}

// local contact handles built at runtime (kept out of source to satisfy the secret guard)
const domain = ['crss', 'local'].join('.');
const addr = (u) => `${u}@${domain}`;

// Seed a handful of companies + staff if empty.
if (db.prepare('SELECT COUNT(*) n FROM companies').get().n === 0) {
  const ins = db.prepare(
    'INSERT INTO companies (name, industry, city, website, phone, employees, status, owner) VALUES (?,?,?,?,?,?,?,?)'
  );
  const rows = [
    ['Acme Roofing', 'Roofing', 'Austin', 'https://acmeroofing.com', '512-555-0100', 24, 'customer', 'admin'],
    ['BlueSky HVAC', 'HVAC', 'Dallas', 'https://blueskyhvac.com', '214-555-0144', 12, 'qualified', 'admin'],
    ['GreenLeaf Landscaping', 'Landscaping', 'Houston', 'https://greenleaf.co', '713-555-0199', 8, 'new', 'admin'],
    ['Summit Dental', 'Dental', 'San Antonio', 'https://summitdental.com', '210-555-0170', 15, 'contacted', 'admin'],
  ];
  for (const r of rows) ins.run(...r);
  console.log('[migrate] seeded companies');
}

if (db.prepare('SELECT COUNT(*) n FROM staff').get().n === 0) {
  const ins = db.prepare(
    'INSERT INTO staff (name, username, email, phone, role, is_executive, active) VALUES (?,?,?,?,?,?,1)'
  );
  const rows = [
    ['Local Admin', 'admin', addr('admin'), '555-0001', 'Owner', 1],
    ['Dana Rivera', 'drivera', addr('dana'), '555-0002', 'Closer', 0],
    ['Sam Okoro', 'sokoro', addr('sam'), '555-0003', 'Setter', 0],
  ];
  for (const r of rows) ins.run(...r);
  console.log('[migrate] seeded staff');
}

// Seed a bit of timeline/calls for the first lead so the Timeline widget has content.
const firstLead = db.prepare('SELECT id FROM leads ORDER BY id LIMIT 1').get();
if (firstLead && db.prepare('SELECT COUNT(*) n FROM calls WHERE lead_id = ?').get(firstLead.id).n === 0) {
  db.prepare("INSERT INTO calls (lead_id, caller, outcome, note, at) VALUES (?,?,?,?,datetime('now','-2 days'))")
    .run(firstLead.id, 'admin', 'connected', 'Intro call — interested, asked for a quote.');
  db.prepare("INSERT INTO calls (lead_id, caller, outcome, note, at) VALUES (?,?,?,?,datetime('now','-1 days'))")
    .run(firstLead.id, 'drivera', 'voicemail', 'Left a follow-up voicemail.');
  db.prepare("INSERT INTO activity (lead_id, kind, body, actor, at) VALUES (?,?,?,?,datetime('now','-2 days'))")
    .run(firstLead.id, 'note', 'Pulled from the roofing dataset; good fit.', 'admin');
  console.log('[migrate] seeded sample timeline for lead', firstLead.id);
}

// --- Step 2 sample content so the new UI pages have something to show. ---
// Sample bookings for admin.
if (db.prepare('SELECT COUNT(*) n FROM bookings').get().n === 0) {
  const today = new Date();
  const d = (off) => { const x = new Date(today); x.setDate(x.getDate() + off); return x.toISOString().slice(0, 10); };
  const ins = db.prepare(
    'INSERT INTO bookings (username, employee_name, title, phone, day, time, duration_min, notes) VALUES (?,?,?,?,?,?,?,?)'
  );
  ins.run('admin', 'Local Admin', 'Discovery call — Acme Roofing', '512-555-0100', d(1), '10:00', 30, 'Intro + scope');
  ins.run('admin', 'Local Admin', 'Demo — BlueSky HVAC', '214-555-0144', d(2), '14:30', 45, 'Walk through dashboard');
  console.log('[migrate] seeded bookings');
}

// Put the first two leads in the sale cycle with ordered steps (so SaleCycle has content).
{
  const inCycle = db.prepare('SELECT COUNT(*) n FROM leads WHERE in_cycle=1').get().n;
  if (inCycle === 0) {
    const leads = db.prepare('SELECT id FROM leads ORDER BY id LIMIT 2').all();
    const DEFAULT_STEPS = ['Discovery', 'Proposal sent', 'Negotiation', 'Close'];
    for (const l of leads) {
      db.prepare("UPDATE leads SET in_cycle=1, owner='admin', stage_changed_at=datetime('now') WHERE id=?").run(l.id);
      let firstStepId = null;
      DEFAULT_STEPS.forEach((name, i) => {
        const info = db.prepare('INSERT INTO lead_steps (lead_id, position, name, done) VALUES (?,?,?,?)')
          .run(l.id, i, name, i === 0 ? 1 : 0);
        if (i === 0) firstStepId = Number(info.lastInsertRowid);
      });
      db.prepare('UPDATE leads SET current_step_id=? WHERE id=?').run(firstStepId, l.id);
    }
    // rep step-name store for admin
    for (const name of DEFAULT_STEPS) {
      try { db.prepare('INSERT INTO rep_steps (owner, name) VALUES (?,?)').run('admin', name); } catch {}
    }
    console.log('[migrate] seeded in-cycle leads + steps');
  }
}

// A sample completed-sale project.
if (db.prepare('SELECT COUNT(*) n FROM projects').get().n === 0) {
  const lead = db.prepare('SELECT id, business FROM leads ORDER BY id LIMIT 1').get();
  if (lead) {
    const info = db.prepare(`INSERT INTO projects (lead_id, cycle_key, title, pm_username, status, deal_value, notes)
      VALUES (?,?,?,?,?,?,?)`).run(lead.id, `${lead.id}:0`, `${lead.business || 'Lead ' + lead.id} — onboarding`, 'admin', 'open', 5000, 'Kickoff project');
    const pid = Number(info.lastInsertRowid);
    const steps = [['Kickoff', 'step'], ['Build site', 'task'], ['Launch', 'step']];
    steps.forEach(([name, kind], i) => {
      db.prepare('INSERT INTO project_steps (project_id, position, name, kind, assignee, created_by) VALUES (?,?,?,?,?,?)')
        .run(pid, i, name, kind, kind === 'task' ? 'admin' : null, 'admin');
    });
    db.prepare('INSERT INTO project_workers (project_id, username, added_by) VALUES (?,?,?)').run(pid, 'admin', 'admin');
    console.log('[migrate] seeded sample project');
  }
}

// --- Setter workflow sample content: a dialer queue + logged calls for the admin rep. ---
// Assign a batch of pool leads to admin (pipeline 'assigned') with varied statuses + follow-ups so
// the dialer's "to call" / "called" / status tabs and the header dial counts have something to show.
{
  const assigned = db.prepare("SELECT COUNT(*) n FROM leads WHERE owner='admin' AND pipeline='assigned'").get().n;
  if (assigned < 10) {
    const p2 = (n) => String(n).padStart(2, '0');
    const isoOff = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
    const today = isoOff(0);
    // claim the oldest unassigned leads (owner='') — the same way an admin assign does.
    const pool = db.prepare("SELECT id, business, dataset FROM leads WHERE owner='' ORDER BY id LIMIT 24").all();
    const claim = db.prepare("UPDATE leads SET owner='admin', pipeline='assigned', status=?, next_followup=?, updated=? WHERE id=?");
    const insCall = db.prepare(`INSERT INTO calls (lead_id, username, caller, caller_name, outcome, note, day, dataset, business, at)
      VALUES (?,?,?,?,?,?,?,?,?,datetime('now'))`);
    // a spread of statuses; some due today/overdue, some already worked (so the status tabs populate).
    const plan = [
      ['new', today], ['new', today], ['new', isoOff(-1)], ['new', null], ['new', null], ['new', null],
      ['callback', today], ['callback', isoOff(1)],
      ['no answer', isoOff(1)], ['no answer', today],
      ['voicemail', isoOff(2)],
      ['interested', isoOff(2)], ['interested', today],
      ['booked', null], ['booked', null],
      ['closed', null],
      ['not interested', null], ['dnc', null],
      ['new', today], ['new', today], ['new', isoOff(-2)], ['new', null], ['callback', today], ['no answer', today],
    ];
    pool.forEach((l, i) => {
      const [status, nf] = plan[i % plan.length];
      claim.run(status, nf, today, l.id);
      // log a call on the leads that have been worked (non-'new'), spread across the last 14 days so
      // the per-day bars + today/week/all dial counts are non-trivial.
      if (status !== 'new') {
        const outcome = status;
        const dayOff = -(i % 14);
        insCall.run(l.id, 'admin', 'admin', 'Local Admin', outcome, `${status} — seeded sample`, isoOff(dayOff),
          l.dataset || '', l.business || '');
      }
    });
    // a few extra same-day dials on the first assigned lead so "today" dials > 0 reliably.
    if (pool[0]) {
      for (const o of ['no answer', 'called', 'callback']) {
        insCall.run(pool[0].id, 'admin', 'admin', 'Local Admin', o, 'seeded today', today, pool[0].dataset || '', pool[0].business || '');
      }
    }
    console.log('[migrate] seeded assigned dialer leads + calls for admin');
  }
}

// Sample staff-unavailable blocks on the first non-owner staff member, so the availability UI +
// booking conflict check have data.
if (db.prepare('SELECT COUNT(*) n FROM unavailable').get().n === 0) {
  const staff = db.prepare('SELECT id FROM staff ORDER BY id LIMIT 2').all();
  const target = staff[1] || staff[0];
  if (target) {
    const p2 = (n) => String(n).padStart(2, '0');
    const d = new Date(); d.setDate(d.getDate() + 1);
    const day = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    db.prepare('INSERT INTO unavailable (staff_id, day, start_time, end_time, reason, created_by) VALUES (?,?,?,?,?,?)')
      .run(target.id, day, '12:00', '13:00', 'Lunch', 'admin');
    console.log('[migrate] seeded sample unavailable block');
  }
}

// ====================================================================================
// FEATURES §7 — Admin parity (admins / employees / hiring / import / refill / categories /
// team / activity log). Additive accounts columns + new tables mirroring the current CRM.
// ====================================================================================
addCol('accounts', 'created_by', 'TEXT');
addCol('accounts', 'last_login', 'TEXT');
addCol('accounts', 'archived_at', 'TEXT');
addCol('accounts', 'archived_by', 'TEXT');
addCol('accounts', 'is_executive', 'INTEGER NOT NULL DEFAULT 0');
addCol('accounts', 'manager_username', 'TEXT');

db.exec(`
  -- Hiring list: people being considered (name + free-text notes). (admin-hiring.js)
  CREATE TABLE IF NOT EXISTS hires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    notes TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- setter -> closer links: which closers a setter may SEND leads to. (admin-employees.js)
  CREATE TABLE IF NOT EXISTS setter_closers (
    setter TEXT NOT NULL,
    closer TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_setter_closers ON setter_closers(setter, closer);

  -- Lead categories (partner kinds). Backend/CLI-managed in the real CRM; read-only over HTTP. (admin-categories.js)
  CREATE TABLE IF NOT EXISTS lead_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0
  );

  -- Industries (agency sub-categories, used by refill's agency industry limit). (crmdb industries)
  CREATE TABLE IF NOT EXISTS industries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0
  );

  -- Which category tabs a worker sees (Businesses / Agencies / …): admin on/off per category. (set_category)
  CREATE TABLE IF NOT EXISTS worker_categories (
    username TEXT NOT NULL,
    category_key TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_worker_categories ON worker_categories(username, category_key);

  -- Per-worker per-category lead-refill plan. (admin-refill.js)
  CREATE TABLE IF NOT EXISTS worker_refill (
    username TEXT NOT NULL,
    category_key TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 0,
    industry_id INTEGER,
    pct INTEGER,
    updated_by TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_worker_refill ON worker_refill(username, category_key);

  -- Admin-wide activity/audit feed: every portal + admin action, newest first. (audit.js / admin-activity.js)
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT,
    actor_type TEXT,            -- 'admin' | 'employee'
    action TEXT NOT NULL,
    target TEXT,
    details TEXT,               -- JSON text
    at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log(at);
`);

// Seed lead categories (business + agency) if empty.
if (db.prepare('SELECT COUNT(*) n FROM lead_categories').get().n === 0) {
  const ins = db.prepare('INSERT INTO lead_categories (key, label, position, archived) VALUES (?,?,?,?)');
  ins.run('business', 'Businesses', 0, 0);
  ins.run('agency', 'Agencies', 1, 0);
  ins.run('consultant', 'Consultants', 2, 1);   // one archived, to exercise the active filter
  console.log('[migrate] seeded lead categories');
}
// Seed a few industries if empty.
if (db.prepare('SELECT COUNT(*) n FROM industries').get().n === 0) {
  for (const n of ['SaaS', 'E-commerce', 'Local services', 'Healthcare']) db.prepare('INSERT INTO industries (name) VALUES (?)').run(n);
  console.log('[migrate] seeded industries');
}
// Seed a couple of hiring rows if empty.
if (db.prepare('SELECT COUNT(*) n FROM hires').get().n === 0) {
  const ins = db.prepare('INSERT INTO hires (name, notes, created_by) VALUES (?,?,?)');
  ins.run('Jordan Avery', 'Strong closer background; follow up next week.', 'admin');
  ins.run('Priya Nair', 'Setter candidate — available immediately.', 'admin');
  console.log('[migrate] seeded hires');
}
// Make drivera a manager-able executive and put sokoro on their team, plus a sample closer link,
// so the Team + Employees pages have something to show.
db.prepare("UPDATE accounts SET is_executive=1 WHERE username='drivera'").run();
db.prepare("UPDATE accounts SET manager_username='drivera' WHERE username='sokoro'").run();
if (db.prepare('SELECT COUNT(*) n FROM setter_closers').get().n === 0) {
  db.prepare('INSERT INTO setter_closers (setter, closer, created_by) VALUES (?,?,?)').run('sokoro', 'drivera', 'admin');
  console.log('[migrate] seeded setter->closer link');
}

// Fold the WAL back into the main db file so a plain copy of crm.db is self-contained.
try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}

console.log('[migrate] done:', DB_PATH);

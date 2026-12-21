// API tests: run against a TEMP COPY of data/crm.db (never the real file, never Neon).
// node --test server/test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';

// Non-admin fixtures seeded BEFORE the server starts (no concurrent SQLite access while it runs).
const TEST_USERS = [
  ['plainuser', {}],
  ['nosales', { does_assigned: 0 }],
  ['rep1', { does_inbound: 1 }],
  ['rep2', { does_inbound: 1 }],
  ['plain2', {}],
  ['worker1', { does_project_work: 1 }],
  ['plain3', {}],
  ['setter1', { does_assigned: 1, does_prospecting: 1 }],
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DB = path.resolve(__dirname, '../data/crm.db');
const TMP = path.join(os.tmpdir(), `crm-test-${process.pid}.db`);
const PORT = 8899;
const BASE = `http://127.0.0.1:${PORT}`;
let proc;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const auth = (t) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${t}` });

before(async () => {
  fs.copyFileSync(SRC_DB, TMP);
  // include WAL/SHM siblings if present so the snapshot has all committed rows
  for (const ext of ['-wal', '-shm']) {
    if (fs.existsSync(SRC_DB + ext)) fs.copyFileSync(SRC_DB + ext, TMP + ext);
  }
  // Seed non-admin test fixtures directly, before the server opens the file.
  {
    const dbx = new DatabaseSync(TMP);
    const hash = bcrypt.hashSync('pw123456', 10);
    for (const [username, flags] of TEST_USERS) {
      const f = { is_admin: 0, does_assigned: 0, does_prospecting: 0, does_inbound: 0, does_project_work: 0, is_project_manager: 0, ...flags };
      dbx.prepare(`INSERT OR IGNORE INTO accounts (username, password_hash, name, is_admin, active, does_assigned, does_prospecting, does_inbound, does_project_work, is_project_manager)
        VALUES (?,?,?,?,1,?,?,?,?,?)`).run(username, hash, username, f.is_admin, f.does_assigned, f.does_prospecting, f.does_inbound, f.does_project_work, f.is_project_manager);
    }
    try { dbx.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
    dbx.close();
  }
  proc = spawn(process.execPath, [path.join(__dirname, 'index.mjs')], {
    env: { ...process.env, CRM_DB: TMP, PORT: String(PORT), CRM_ALLOW_ANY_DB: '1' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) return; } catch {}
    await sleep(100);
  }
  throw new Error('api did not start');
});

after(() => { try { proc.kill(); } catch {} try { fs.rmSync(TMP, { force: true }); } catch {} });

async function signIn() {
  const r = await fetch(`${BASE}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' }),
  });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.ok(b.token);
  assert.equal(b.user.is_admin, true);
  return b.token;
}

test('login rejects bad password', async () => {
  const r = await fetch(`${BASE}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'wrong' }),
  });
  assert.equal(r.status, 401);
});

test('login succeeds + /auth/me works', async () => {
  const t = await signIn();
  const r = await fetch(`${BASE}/auth/me`, { headers: auth(t) });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.user.username, 'admin');
});

test('writes are rejected without a session', async () => {
  const list = await (await fetch(`${BASE}/leads?range=[0,0]`)).json();
  const id = list[0].id;
  const r = await fetch(`${BASE}/leads/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city: 'Nope' }),
  });
  assert.equal(r.status, 401);
});

test('inline edit a lead field persists', async () => {
  const t = await signIn();
  const list = await (await fetch(`${BASE}/leads?range=[0,0]`)).json();
  const id = list[0].id;
  const r = await fetch(`${BASE}/leads/${id}`, {
    method: 'PATCH', headers: auth(t),
    body: JSON.stringify({ city: 'Testville', checked: 1, tags: 'hot, vip' }),
  });
  assert.equal(r.status, 200);
  const result = await (await fetch(`${BASE}/leads/${id}`)).json();
  assert.equal(result.city, 'Testville');
  assert.equal(result.checked, 1);
  assert.equal(result.tags, 'hot, vip');
});

test('status change logs a timeline event', async () => {
  const t = await signIn();
  const list = await (await fetch(`${BASE}/leads?range=[0,0]`)).json();
  const id = list[0].id;
  await fetch(`${BASE}/leads/${id}`, {
    method: 'PATCH', headers: auth(t),
    body: JSON.stringify({ status: 'qualified' }),
  });
  const tl = await (await fetch(`${BASE}/leads/${id}/timeline`)).json();
  assert.ok(tl.some((e) => e.type === 'status'));
});

test('companies + staff list and edit', async () => {
  const t = await signIn();
  const companies = await (await fetch(`${BASE}/companies?range=[0,100]`)).json();
  assert.ok(companies.length >= 1);
  const cid = companies[0].id;
  const r = await fetch(`${BASE}/companies/${cid}`, {
    method: 'PATCH', headers: auth(t),
    body: JSON.stringify({ status: 'customer' }),
  });
  assert.equal(r.status, 200);
  const staff = await (await fetch(`${BASE}/staff?range=[0,100]`)).json();
  assert.ok(staff.length >= 1);
});

test('account/me returns tiles + calendar fields', async () => {
  const t = await signIn();
  const r = await fetch(`${BASE}/account/me`, { headers: auth(t) });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.user.username, 'admin');
  assert.equal(b.is_admin, true);
  assert.ok(Array.isArray(b.tiles) && b.tiles.some((x) => x.key === 'crm'));
  assert.ok(b.tiles.some((x) => x.key === 'admin')); // admin-only tile
  assert.equal(typeof b.calendar_url, 'string');
  assert.ok(b.calendar_base);
});

test('account/me requires auth', async () => {
  const r = await fetch(`${BASE}/account/me`);
  assert.equal(r.status, 401);
});

test('calendar link save + clear', async () => {
  const t = await signIn();
  let r = await fetch(`${BASE}/account/calendar-link`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ url: 'https://cal.example.com/u/abc' }),
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).calendar_url, 'https://cal.example.com/u/abc');
  const me = await (await fetch(`${BASE}/account/me`, { headers: auth(t) })).json();
  assert.equal(me.calendar_url, 'https://cal.example.com/u/abc');
  // invalid scheme rejected
  r = await fetch(`${BASE}/account/calendar-link`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ url: 'javascript:alert(1)' }),
  });
  assert.equal(r.status, 400);
  // clear
  r = await fetch(`${BASE}/account/calendar-link`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ url: '' }),
  });
  assert.equal((await r.json()).calendar_url, '');
});

test('calendar slug check + save + uniqueness', async () => {
  const t = await signIn();
  // reserved word
  let r = await fetch(`${BASE}/account/calendar-slug?check=admin`, { headers: auth(t) });
  assert.equal((await r.json()).available, false);
  // available
  r = await fetch(`${BASE}/account/calendar-slug?check=my-booking`, { headers: auth(t) });
  assert.equal((await r.json()).available, true);
  // save
  r = await fetch(`${BASE}/account/calendar-slug`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ slug: 'my-booking' }),
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).slug, 'my-booking');
  // reflected in me
  const me = await (await fetch(`${BASE}/account/me`, { headers: auth(t) })).json();
  assert.equal(me.calendar_slug, 'my-booking');
  // invalid slug rejected
  r = await fetch(`${BASE}/account/calendar-slug`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ slug: 'no' }),
  });
  assert.equal(r.status, 400);
});

test('change password validates + keeps this session alive', async () => {
  const t = await signIn();
  // wrong current
  let r = await fetch(`${BASE}/account/change-password`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ current: 'nope', new: 'abcd1234', confirm: 'abcd1234' }),
  });
  assert.equal(r.status, 400);
  // mismatch
  r = await fetch(`${BASE}/account/change-password`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ current: 'admin123', new: 'abcd1234', confirm: 'zzzz9999' }),
  });
  assert.equal(r.status, 400);
  // success -> returns a fresh token; old token invalidated
  r = await fetch(`${BASE}/account/change-password`, {
    method: 'POST', headers: auth(t), body: JSON.stringify({ current: 'admin123', new: 'admin1234', confirm: 'admin1234' }),
  });
  assert.equal(r.status, 200);
  const { token: fresh } = await r.json();
  assert.ok(fresh);
  // old token now rejected (session_ver bumped)
  const old = await fetch(`${BASE}/account/me`, { headers: auth(t) });
  assert.equal(old.status, 401);
  // fresh token works
  const ok = await fetch(`${BASE}/account/me`, { headers: auth(fresh) });
  assert.equal(ok.status, 200);
  // restore password so re-runs against a fresh temp copy stay consistent (temp db is per-run anyway)
  await fetch(`${BASE}/account/change-password`, {
    method: 'POST', headers: auth(fresh), body: JSON.stringify({ current: 'admin1234', new: 'admin123', confirm: 'admin123' }),
  });
});

test('add a note via activity create appears in timeline', async () => {
  const t = await signIn();
  const list = await (await fetch(`${BASE}/leads?range=[0,0]`)).json();
  const id = list[0].id;
  const r = await fetch(`${BASE}/activity`, {
    method: 'POST', headers: auth(t),
    body: JSON.stringify({ lead_id: id, kind: 'note', body: 'unit-test note', actor: 'admin' }),
  });
  assert.equal(r.status, 201);
  const tl = await (await fetch(`${BASE}/leads/${id}/timeline`)).json();
  assert.ok(tl.some((e) => e.body === 'unit-test note'));
});

// ===================== Step 2: roles =====================
test('account/me exposes a roles object; admin has all', async () => {
  const t = await signIn();
  const b = await (await fetch(`${BASE}/account/me`, { headers: auth(t) })).json();
  assert.ok(b.roles && typeof b.roles === 'object');
  assert.equal(b.roles.sales, true);
  assert.equal(b.roles.projects, true);
  assert.equal(b.roles.pm, true);
  assert.equal(b.roles.admin, true);
});

// Fixtures are pre-seeded in before(); makeUser is a no-op kept for call-site readability.
function makeUser() {}
async function signInAs(username) {
  const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'pw123456' }) });
  assert.equal(r.status, 200);
  return (await r.json()).token;
}

// ===================== Step 2: bookings =====================
test('create a booking + list in mine + cancel', async () => {
  const t = await signIn();
  let r = await fetch(`${BASE}/bookings`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ title: 'Test call', day: '2030-05-01', time: '09:30', duration_min: 45, phone: '555', client_names: ['Jane Doe'] }) });
  assert.equal(r.status, 200);
  const { booking } = await r.json();
  assert.ok(booking.id);
  assert.equal(booking.client_contact, 'Jane Doe');
  const mine = await (await fetch(`${BASE}/bookings/mine?from=2030-01-01&to=2030-12-31`, { headers: auth(t) })).json();
  assert.ok(mine.bookings.some((b) => b.id === booking.id));
  r = await fetch(`${BASE}/bookings/mine`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: booking.id }) });
  assert.equal(r.status, 200);
});

test('booking validation: day/time/duration', async () => {
  const t = await signIn();
  const bad = (body) => fetch(`${BASE}/bookings`, { method: 'POST', headers: auth(t), body: JSON.stringify(body) });
  assert.equal((await bad({ title: 'x', day: '5/1/30', time: '09:30' })).status, 400);
  assert.equal((await bad({ title: 'x', day: '2030-05-01', time: '25:00' })).status, 400);
  assert.equal((await bad({ title: 'x', day: '2030-05-01', time: '09:30', duration_min: 3 })).status, 400);
  assert.equal((await bad({ title: 'x', day: '2030-05-01', time: '09:30', duration_min: 999 })).status, 400);
});

test('non-admin blocked from /bookings/admin', async () => {
  makeUser('plainuser');
  const t = await signInAs('plainuser');
  const r = await fetch(`${BASE}/bookings/admin`, { headers: auth(t) });
  assert.equal(r.status, 403);
});

// ===================== Step 2: sale cycle =====================
test('sale cycle: non-sales role blocked', async () => {
  makeUser('nosales', { does_assigned: 0 });
  const t = await signInAs('nosales');
  const r = await fetch(`${BASE}/salecycle/list`, { headers: auth(t) });
  assert.equal(r.status, 403);
});

test('sale cycle: rep add/steps/close auto-creates a project', async () => {
  const t = await signIn();
  // make a fresh lead owned by admin
  const { data: lead } = { data: (await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t), body: JSON.stringify({ business: 'Cycle Co', owner: 'admin', status: 'new' }) })).json()) };
  const id = lead.id;
  assert.equal((await fetch(`${BASE}/salecycle/add`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id }) })).status, 200);
  let r = await fetch(`${BASE}/salecycle/step-add`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id, name: 'Discovery' }) });
  assert.equal(r.status, 200);
  const steps = await (await fetch(`${BASE}/salecycle/steps?id=${id}`, { headers: auth(t) })).json();
  assert.ok(steps.steps.length >= 1);
  // close won -> project
  r = await fetch(`${BASE}/salecycle/close`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id }) });
  assert.equal(r.status, 200);
  const projs = await (await fetch(`${BASE}/admin/projects`, { headers: auth(t) })).json();
  assert.ok(projs.projects.some((p) => p.lead_id === id && p.cycle_key === `${id}:0`));
});

test('sale cycle: lose requires reasons; other requires note', async () => {
  const t = await signIn();
  const lead = await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t), body: JSON.stringify({ business: 'Lose Co', owner: 'admin', status: 'new' }) })).json();
  await fetch(`${BASE}/salecycle/add`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id }) });
  assert.equal((await fetch(`${BASE}/salecycle/lose`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id, reasons: [] }) })).status, 400);
  assert.equal((await fetch(`${BASE}/salecycle/lose`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id, reasons: ['other'] }) })).status, 400);
  assert.equal((await fetch(`${BASE}/salecycle/lose`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id, reasons: ['price'] }) })).status, 200);
});

test('sale cycle: rep cannot touch a lead they do not own', async () => {
  const t = await signIn();
  const lead = await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t), body: JSON.stringify({ business: 'Someone Elses', owner: 'otherrep', status: 'new' }) })).json();
  makeUser('rep1', { does_inbound: 1 });
  const rt = await signInAs('rep1');
  const r = await fetch(`${BASE}/salecycle/add`, { method: 'POST', headers: auth(rt), body: JSON.stringify({ id: lead.id }) });
  assert.equal(r.status, 404);
});

test('admin salecycle: reassign + non-admin blocked', async () => {
  const t = await signIn();
  const lead = await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t), body: JSON.stringify({ business: 'Reassign Co', owner: 'admin', status: 'new' }) })).json();
  makeUser('rep2', { does_inbound: 1 });
  let r = await fetch(`${BASE}/admin/salecycle/reassign`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id, owner: 'rep2' }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).to, 'rep2');
  // unknown worker rejected
  assert.equal((await fetch(`${BASE}/admin/salecycle/reassign`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id, owner: 'ghost' }) })).status, 400);
  // non-admin blocked
  const rt = await signInAs('rep2');
  assert.equal((await fetch(`${BASE}/admin/salecycle/reps`, { headers: auth(rt) })).status, 403);
});

// ===================== Step 2: contracts =====================
test('contracts: tree, node CRUD, upload ext/size, download, non-admin blocked', async () => {
  const t = await signIn();
  // create folder
  let r = await fetch(`${BASE}/admin/contracts/node`, { method: 'POST', headers: auth(t), body: JSON.stringify({ action: 'create', name: 'Signed' }) });
  assert.equal(r.status, 200);
  const node = (await r.json()).node;
  // duplicate rejected
  assert.equal((await fetch(`${BASE}/admin/contracts/node`, { method: 'POST', headers: auth(t), body: JSON.stringify({ action: 'create', name: 'Signed' }) })).status, 409);
  // bad extension rejected
  assert.equal((await fetch(`${BASE}/admin/contracts/upload?node=${node.id}&name=evil.exe`, { method: 'POST', headers: auth(t), body: JSON.stringify({ data_base64: Buffer.from('x').toString('base64') }) })).status, 400);
  // oversize rejected
  const big = Buffer.alloc(4 * 1024 * 1024 + 10, 1).toString('base64');
  assert.equal((await fetch(`${BASE}/admin/contracts/upload?node=${node.id}&name=big.pdf`, { method: 'POST', headers: auth(t), body: JSON.stringify({ data_base64: big }) })).status, 413);
  // valid upload
  r = await fetch(`${BASE}/admin/contracts/upload?node=${node.id}&name=deal.txt`, { method: 'POST', headers: auth(t), body: JSON.stringify({ data_base64: Buffer.from('hello contract').toString('base64') }) });
  assert.equal(r.status, 200);
  const file = (await r.json()).file;
  assert.equal(file.size_bytes, 'hello contract'.length);
  // download
  const dl = await fetch(`${BASE}/admin/contracts/download?id=${file.id}`, { headers: auth(t) });
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), 'hello contract');
  // tree contains both
  const tree = await (await fetch(`${BASE}/admin/contracts/tree`, { headers: auth(t) })).json();
  assert.ok(tree.nodes.some((n) => n.id === node.id));
  assert.ok(tree.files.some((f) => f.id === file.id));
  // non-empty delete without confirm rejected
  assert.equal((await fetch(`${BASE}/admin/contracts/node`, { method: 'POST', headers: auth(t), body: JSON.stringify({ action: 'delete', id: node.id }) })).status, 409);
  // non-admin blocked
  makeUser('plain2');
  const rt = await signInAs('plain2');
  assert.equal((await fetch(`${BASE}/admin/contracts/tree`, { headers: auth(rt) })).status, 403);
});

// ===================== Step 2: projects =====================
test('projects: worker can only update own task; PM edit; complete/reopen; admin assign', async () => {
  const t = await signIn();
  // create a project via close-won
  const lead = await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t), body: JSON.stringify({ business: 'Proj Co', owner: 'admin', status: 'new' }) })).json();
  await fetch(`${BASE}/salecycle/add`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id }) });
  await fetch(`${BASE}/salecycle/close`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: lead.id }) });
  const projs = await (await fetch(`${BASE}/admin/projects`, { headers: auth(t) })).json();
  const proj = projs.projects.find((p) => p.lead_id === lead.id);
  assert.ok(proj);
  // admin sets PM = admin, adds worker 'worker1'
  makeUser('worker1', { does_project_work: 1 });
  assert.equal((await fetch(`${BASE}/admin/projects`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: proj.id, action: 'set_pm', pm: 'admin' }) })).status, 200);
  assert.equal((await fetch(`${BASE}/admin/projects`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: proj.id, action: 'add_worker', username: 'worker1' }) })).status, 200);
  // add a task assigned to worker1 (PM = admin)
  let r = await fetch(`${BASE}/projects/step-add`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: proj.id, name: 'Do thing', kind: 'task', assignee: 'worker1' }) });
  assert.equal(r.status, 200);
  const task = (await r.json()).step;
  // worker updates own task
  const wt = await signInAs('worker1');
  assert.equal((await fetch(`${BASE}/projects/task-update`, { method: 'POST', headers: auth(wt), body: JSON.stringify({ step_id: task.id, done: true, notes: 'done it' }) })).status, 200);
  // worker cannot edit cycle (not PM)
  assert.equal((await fetch(`${BASE}/projects/step-add`, { method: 'POST', headers: auth(wt), body: JSON.stringify({ id: proj.id, name: 'nope' }) })).status, 403);
  // complete + reopen (PM admin)
  assert.equal((await fetch(`${BASE}/projects/complete`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: proj.id }) })).status, 200);
  // editing while complete rejected
  assert.equal((await fetch(`${BASE}/projects/save`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: proj.id, notes: 'x' }) })).status, 403);
  assert.equal((await fetch(`${BASE}/projects/reopen`, { method: 'POST', headers: auth(t), body: JSON.stringify({ id: proj.id }) })).status, 200);
  // non-project user blocked
  makeUser('plain3');
  const pt = await signInAs('plain3');
  assert.equal((await fetch(`${BASE}/projects/list`, { headers: auth(pt) })).status, 403);
});

// ===================== Setter workflow: dialer, worker, availability =====================
test('crm dialer: non-sales role blocked; meta + stats for a rep', async () => {
  const nt = await signInAs('nosales');            // does_assigned:0, no other sales flag
  assert.equal((await fetch(`${BASE}/crm/meta`, { headers: auth(nt) })).status, 403);
  const t = await signIn();                         // admin has sales
  const meta = await (await fetch(`${BASE}/crm/meta`, { headers: auth(t) })).json();
  assert.ok(Array.isArray(meta.statuses) && meta.statuses.includes('booked'));
  const stats = await (await fetch(`${BASE}/crm/stats`, { headers: auth(t) })).json();
  for (const k of ['dials', 'contacts', 'booked', 'due']) assert.equal(typeof stats[k], 'number');
});

test('crm dialer: log a call moves status + follow-up; appears in called; uncall reverts', async () => {
  const t = await signIn();
  // make a fresh assigned lead owned by admin
  const lead = await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ business: 'Dialer Co', owner: 'admin', status: 'new', pipeline: 'assigned' }) })).json();
  // it shows under to-call
  let tocall = await (await fetch(`${BASE}/crm/bystatus?status=tocall`, { headers: auth(t) })).json();
  assert.ok(tocall.some((l) => l.id === lead.id));
  // log a "no answer" (status -> no answer, follow-up +1 day)
  let r = await fetch(`${BASE}/crm/call`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ lead_id: lead.id, outcome: 'no answer', note: 'nobody home', today: '2030-01-10' }) });
  assert.equal(r.status, 200);
  const after = await (await fetch(`${BASE}/crm/lead?id=${lead.id}`, { headers: auth(t) })).json();
  assert.equal(after.lead.status, 'no answer');
  assert.equal(after.lead.next_followup, '2030-01-11');
  assert.equal(after.days.length, 1);
  // shows in the called view for that window
  const called = await (await fetch(`${BASE}/crm/day?mode=called&from=2030-01-10&to=2030-01-10`, { headers: auth(t) })).json();
  assert.ok(called.some((l) => l.id === lead.id));
  // uncall removes the calls + reverts to new
  r = await fetch(`${BASE}/crm/uncall`, { method: 'POST', headers: auth(t), body: JSON.stringify({ lead_id: lead.id }) });
  assert.equal((await r.json()).removed, 1);
  const reverted = await (await fetch(`${BASE}/crm/lead?id=${lead.id}`, { headers: auth(t) })).json();
  assert.equal(reverted.lead.status, 'new');
});

test('crm dialer: unknown outcome rejected; cannot touch a lead you do not own; save works', async () => {
  const t = await signIn();
  assert.equal((await fetch(`${BASE}/crm/call`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ lead_id: 1, outcome: 'bogus' }) })).status, 400);
  // a lead owned by someone else -> 404 on call + save
  const other = await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ business: 'NotMine', owner: 'rep1', status: 'new', pipeline: 'assigned' }) })).json();
  assert.equal((await fetch(`${BASE}/crm/call`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ lead_id: other.id, outcome: 'called' }) })).status, 404);
  // save a working field on my own lead
  const mine = await (await fetch(`${BASE}/leads`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ business: 'Mine Co', owner: 'admin', status: 'new', pipeline: 'assigned' }) })).json();
  const r = await fetch(`${BASE}/crm/save`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ id: mine.id, deal_value: 1200, notes: 'hot' }) });
  assert.equal(r.status, 200);
  const got = await (await fetch(`${BASE}/crm/lead?id=${mine.id}`, { headers: auth(t) })).json();
  assert.equal(got.lead.deal_value, 1200);
});

test('admin worker profile: calendar + crm stats; non-admin blocked', async () => {
  const t = await signIn();
  const d = await (await fetch(`${BASE}/admin/worker?u=admin&today=2030-01-10`, { headers: auth(t) })).json();
  assert.equal(d.employee.username, 'admin');
  assert.ok(d.calendar && typeof d.calendar.total === 'number');
  assert.ok(d.crm && d.crm.all && typeof d.crm.all.dials === 'number');
  const rt = await signInAs('rep1');
  assert.equal((await fetch(`${BASE}/admin/worker?u=admin`, { headers: auth(rt) })).status, 403);
  // unknown worker -> 404
  assert.equal((await fetch(`${BASE}/admin/worker?u=ghost`, { headers: auth(t) })).status, 404);
});

test('availability: block a staff member + booking conflict is refused + delete', async () => {
  const t = await signIn();
  const staff = await (await fetch(`${BASE}/staff?range=[0,0]&sort=["id","ASC"]`, { headers: auth(t) })).json();
  const sid = staff[0].id;
  // block 12:00-13:00 on a day
  let r = await fetch(`${BASE}/unavailable`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ staff_id: sid, day: '2030-03-03', start_time: '12:00', end_time: '13:00', reason: 'Lunch' }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).added, 1);
  // it lists
  const list = await (await fetch(`${BASE}/unavailable?from=2030-03-03&to=2030-03-03&staff_id=${sid}`, { headers: auth(t) })).json();
  assert.ok(list.blocks.length >= 1);
  const blockId = list.blocks[0].id;
  // a booking inside the block is refused
  r = await fetch(`${BASE}/bookings`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ title: 'Clash', day: '2030-03-03', time: '12:15', duration_min: 30, staff_id: sid }) });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /unavailable/);
  // outside the block is fine
  r = await fetch(`${BASE}/bookings`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ title: 'OK', day: '2030-03-03', time: '14:00', duration_min: 30, staff_id: sid }) });
  assert.equal(r.status, 200);
  // delete the block
  r = await fetch(`${BASE}/unavailable`, { method: 'POST', headers: auth(t), body: JSON.stringify({ action: 'delete', id: blockId }) });
  assert.equal(r.status, 200);
});

// ================= FEATURES §7 Admin parity + setter extras =================
const jpost = (t, sub, body) => fetch(`${BASE}/admin/${sub}`, { method: 'POST', headers: auth(t), body: JSON.stringify(body) });

test('admin: all admin pages blocked for non-admins', async () => {
  const t = await signInAs('plainuser');
  for (const sub of ['admins', 'employees', 'hiring', 'categories', 'team', 'activity', 'refill']) {
    const r = await fetch(`${BASE}/admin/${sub}`, { headers: auth(t) });
    assert.equal(r.status, 403, sub);
  }
});

test('admin admins: create (generated pw), set/regenerate password, deactivate rules', async () => {
  const t = await signIn();
  let r = await jpost(t, 'admins', { action: 'create', name: 'Second Admin', username: 'admin2' });
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.ok(b.password && b.password.length >= 10);
  r = await jpost(t, 'admins', { action: 'deactivate', username: 'admin' });
  assert.equal(r.status, 400);
  r = await jpost(t, 'admins', { action: 'deactivate', username: 'admin2' });
  assert.equal(r.status, 200);
  r = await jpost(t, 'admins', { action: 'password', username: 'admin2', password: 'short' });
  assert.equal(r.status, 400);
  r = await jpost(t, 'admins', { action: 'reactivate', username: 'admin2' });
  assert.equal(r.status, 200);
  const list = await (await fetch(`${BASE}/admin/admins`, { headers: auth(t) })).json();
  assert.ok(list.admins.find((a) => a.username === 'admin2'));
});

test('admin employees: create, role toggles, executive + team, closer link, archive/restore', async () => {
  const t = await signIn();
  let r = await jpost(t, 'employees', { action: 'create', name: 'Emp One', username: 'emp1' });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).password);
  await jpost(t, 'employees', { action: 'create', name: 'Closer One', username: 'cl1' });
  r = await jpost(t, 'employees', { action: 'set_work', username: 'cl1', does_inbound: true });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).does_inbound, true);
  r = await jpost(t, 'employees', { action: 'set_executive', username: 'emp1', executive: true });
  assert.equal(r.status, 200);
  r = await jpost(t, 'employees', { action: 'team_add', username: 'emp1', member: 'cl1' });
  assert.equal(r.status, 200);
  r = await jpost(t, 'employees', { action: 'link_closer', username: 'emp1', closer: 'cl1' });
  assert.equal(r.status, 200);
  const emps = await (await fetch(`${BASE}/admin/employees`, { headers: auth(t) })).json();
  assert.deepEqual(emps.closerLinks['emp1'], ['cl1']);
  assert.ok(emps.executives.find((e) => e.username === 'emp1'));
  r = await jpost(t, 'employees', { action: 'set_category', username: 'emp1', key: 'business', enabled: false });
  assert.equal(r.status, 200);
  r = await jpost(t, 'employees', { action: 'archive', username: 'emp1' });
  assert.equal(r.status, 200);
  const after = await (await fetch(`${BASE}/admin/employees`, { headers: auth(t) })).json();
  assert.ok(after.archived.find((e) => e.username === 'emp1'));
  r = await jpost(t, 'employees', { action: 'restore', username: 'emp1' });
  assert.equal(r.status, 200);
});

test('admin hiring: add, update, delete', async () => {
  const t = await signIn();
  let r = await jpost(t, 'hiring', { name: 'Test Candidate', notes: 'maybe' });
  assert.equal(r.status, 200);
  const id = (await r.json()).hire.id;
  r = await jpost(t, 'hiring', { action: 'update', id, name: 'Test Candidate', notes: 'strong' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).hire.notes, 'strong');
  r = await jpost(t, 'hiring', { action: 'delete', id });
  assert.equal(r.status, 200);
});

test('admin categories: read-only (POST -> 405)', async () => {
  const t = await signIn();
  const list = await (await fetch(`${BASE}/admin/categories`, { headers: auth(t) })).json();
  assert.ok(list.categories.find((c) => c.key === 'business'));
  const r = await jpost(t, 'categories', { key: 'x' });
  assert.equal(r.status, 405);
});

test('admin import-leads: upsert + validation', async () => {
  const t = await signIn();
  let r = await jpost(t, 'import-leads', { dataset: 'ds-test', lead_category: 'nope', leads: [] });
  assert.equal(r.status, 400);
  r = await jpost(t, 'import-leads', { dataset: 'ds-test', lead_category: 'business',
    leads: [{ business: 'ZZ Imports', website: 'https://zzimports.example', city: 'Reno' }] });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).inserted, 1);
  r = await jpost(t, 'import-leads', { dataset: 'ds-test', lead_category: 'business',
    leads: [{ business: 'ZZ Imports', website: 'https://zzimports.example', city: 'Sparks' }] });
  assert.equal((await r.json()).updated, 1);
});

test('admin refill: per-category + amount-for-all + plan', async () => {
  const t = await signIn();
  await jpost(t, 'employees', { action: 'create', name: 'Refill Rep', username: 'refrep' });
  let r = await fetch(`${BASE}/admin/refill?u=refrep`, { headers: auth(t) });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).categories.length >= 1);
  r = await jpost(t, 'refill', { username: 'refrep', key: 'business', amount: 25, enabled: true });
  assert.equal(r.status, 200);
  r = await jpost(t, 'refill', { username: 'refrep', amount: 10 });
  assert.equal(r.status, 200);
  r = await jpost(t, 'refill', { username: 'refrep', total: 100, allocations: [{ key: 'business', pct: 60, enabled: true }, { key: 'agency', pct: 30, enabled: true }] });
  assert.equal(r.status, 400);
  r = await jpost(t, 'refill', { username: 'refrep', total: 100, allocations: [{ key: 'business', pct: 60, enabled: true }, { key: 'agency', pct: 40, enabled: true }] });
  assert.equal(r.status, 200);
});

test('admin activity feed records admin actions', async () => {
  const t = await signIn();
  await jpost(t, 'hiring', { name: 'Feed Probe' });
  const feed = await (await fetch(`${BASE}/admin/activity?action=hire_added`, { headers: auth(t) })).json();
  assert.ok(feed.events.find((e) => e.target === 'Feed Probe'));
});

test('admin team: lists executives + members', async () => {
  const t = await signIn();
  const d = await (await fetch(`${BASE}/admin/team`, { headers: auth(t) })).json();
  assert.ok(Array.isArray(d.executives));
});

test('setter extras: add prospect (dup guard) + send to closer', async () => {
  const t = await signIn();
  let r = await fetch(`${BASE}/crm/addprospect`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ business: 'Prospect Inc', website: 'https://prospect.example', city: 'Boise' }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ok, true);
  r = await fetch(`${BASE}/crm/addprospect`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ business: 'Prospect Inc', website: 'https://prospect.example', city: 'Boise' }) });
  const dupb = await r.json();
  assert.equal(dupb.ok, false);
  assert.ok(dupb.duplicate);
  r = await fetch(`${BASE}/crm/addprospect`, { method: 'POST', headers: auth(t),
    body: JSON.stringify({ business: 'Prospect Inc', website: 'https://prospect.example', city: 'Boise', confirm: true }) });
  assert.equal((await r.json()).ok, true);

  // send: a prospecting worker (setter1) owns a prospect and sends it to a linked closer (cl2).
  await jpost(t, 'employees', { action: 'create', name: 'Closer Two', username: 'cl2' });
  await jpost(t, 'employees', { action: 'set_work', username: 'cl2', does_inbound: true });
  await jpost(t, 'employees', { action: 'link_closer', username: 'setter1', closer: 'cl2' });
  const st = await signInAs('setter1');
  r = await fetch(`${BASE}/crm/addprospect`, { method: 'POST', headers: auth(st),
    body: JSON.stringify({ business: 'Setter Prospect', website: 'https://setterp.example', city: 'Ogden' }) });
  assert.equal((await r.json()).ok, true);
  const targets = await (await fetch(`${BASE}/crm/sendtargets`, { headers: auth(st) })).json();
  assert.ok(targets.targets.find((x) => x.username === 'cl2'));
  const mine = await (await fetch(`${BASE}/crm/leads?pipeline=prospecting`, { headers: auth(st) })).json();
  assert.ok(mine.length > 0);
  r = await fetch(`${BASE}/crm/send`, { method: 'POST', headers: auth(st), body: JSON.stringify({ lead_id: mine[0].id, to: 'cl2' }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).to, 'cl2');
});

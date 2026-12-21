// Click-through audit harness. Drives the running app via CDP, logs in,
// visits every route, probes every interactive control, and reports per-element:
//   label, kind, result: navigated | dom-changed | js-error | no-op
// Console errors and failed (>=400) network calls per page are captured too.
// Usage: node _audit/clickaudit.mjs > _audit/clickaudit.json
import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:5273';
const VW = 1440, VH = 900;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'click-chrome-'));
const port = 9700 + Math.floor((Date.now() % 200));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--window-size=${VW},${VH}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); const j = await r.json();
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl; } catch {}
    await sleep(200);
  }
  throw new Error('chrome did not start');
}
function cdp(ws) {
  let id = 0; const pending = new Map(); const handlers = [];
  ws.addEventListener('message', (ev) => { const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) handlers.forEach((h) => h(msg)); });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params, sessionId })); });
  return { send, on: (h) => handlers.push(h) };
}

const report = { pages: [] };
let consoleErrors = [], netErrors = [];

async function main() {
  const token = (await (await fetch('http://localhost:8787/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' }),
  })).json()).token;

  const ws = new WebSocket(await getWsUrl());
  await new Promise((r) => (ws.onopen = r));
  const { send, on } = cdp(ws);
  const { targetInfos } = await send('Target.getTargets');
  const target = targetInfos.find((t) => t.type === 'page');
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable'); await S('Network.enable');
  // Auto-dismiss any native dialog (prompt/confirm/alert) so headless clicks never block.
  on((msg) => { if (msg.method === 'Page.javascriptDialogOpening') S('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); });
  await S('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
  on((msg) => {
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
      consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300));
    if (msg.method === 'Runtime.exceptionThrown')
      consoleErrors.push('EXC ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || '').slice(0, 300));
    if (msg.method === 'Network.responseReceived') {
      const r = msg.params.response; if (r.status >= 400) netErrors.push(`${r.status} ${r.url}`);
    }
  });
  await S('Page.addScriptToEvaluateOnNewDocument', {
    source: `try{localStorage.setItem('crss.token', ${JSON.stringify(token)});` +
      `localStorage.setItem('crss.user','{"id":1,"username":"admin","name":"Local Admin","is_admin":true}');}catch(e){}`,
  });
  const evalJs = async (expr) => {
    const r = await S('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || 'err' };
    return r.result?.value;
  };
  const nav = async (url) => {
    const loaded = new Promise((r) => on((m) => m.method === 'Page.loadEventFired' && r()));
    await S('Page.navigate', { url }); await loaded; await sleep(1800);
  };

  // Probe helper: find interactive controls, click each, classify result.
  const PROBE = `
    (async () => {
      const sleep = (ms)=>new Promise(r=>setTimeout(r,ms));
      const results = [];
      // Build a stable candidate list. Each: {sel index, label, kind}
      const sels = [
        ['.t-chip-btn','chip'], ['.t-view-tab','tab'],
        ['.t-btn','button'], ['.t-icon-btn','iconbtn'], ['.t-ws','ws-dropdown'],
        ['thead input[type=checkbox]','select-all'], ['.t-hub-tile','hub-tile'],
        ['.t-nav-item','nav'], ['.t-nav-btn','search'],
      ];
      const seen = new Set();
      for (const [sel,kind] of sels) {
        const els = [...document.querySelectorAll(sel)];
        for (let i=0;i<els.length;i++){
          const el = els[i];
          if (seen.has(el)) continue; seen.add(el);
          const label = (el.getAttribute('title')||el.textContent||'').trim().replace(/\\s+/g,' ').slice(0,40) || kind;
          const beforeHtml = document.body.innerHTML.length;
          const beforeUrl = location.pathname;
          let err=null;
          try { el.click(); } catch(e){ err=String(e.message||e); }
          await sleep(250);
          const afterUrl = location.pathname;
          const afterHtml = document.body.innerHTML.length;
          let result;
          if (err) result='js-error:'+err;
          else if (afterUrl!==beforeUrl) result='navigated:'+afterUrl;
          else if (Math.abs(afterHtml-beforeHtml) > 30) result='dom-changed';
          else result='no-op';
          results.push({ kind, label, result });
          // if navigated away, stop (we'll re-probe fresh pages separately)
          if (afterUrl!==beforeUrl) { results.push({kind:'_navaway',label,result:'stopped'}); return results; }
          // close any opened popup by pressing Escape / clicking body
          document.body.click(); await sleep(120);
        }
      }
      return results;
    })()
  `;

  const routes = ['/workspace', '/workspace/admin', '/settings', '/crm', '/leads', '/companies', '/calls', '/staff',
    '/dialer', '/scripts', '/bookings', '/salecycle', '/contracts', '/projects', '/workers/admin',
    '/admin/admins', '/admin/employees', '/admin/hiring', '/admin/import', '/admin/refill',
    '/admin/categories', '/admin/team', '/admin/activity'];
  for (const route of routes) {
    consoleErrors = []; netErrors = [];
    await nav(BASE + route);
    const probe = await evalJs(PROBE);
    report.pages.push({ route, consoleErrors: [...consoleErrors], netErrors: [...netErrors], controls: probe });
  }

  // Command menu: Ctrl+K opens it, type a query, confirm results render.
  {
    consoleErrors = []; netErrors = [];
    await nav(BASE + '/leads');
    const cmd = await evalJs(`(async () => {
      const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
      // single dispatch (the app listens on window; a document-dispatched event bubbles up to it).
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));
      await sleep(300);
      const open = !!document.querySelector('.t-cmd');
      const input = document.querySelector('.t-cmd-input input');
      if (input) {
        const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
        setter.call(input,'a'); // native setter keeps React's value tracker in sync -> onChange fires
        input.dispatchEvent(new Event('input',{bubbles:true}));
      }
      await sleep(1100);
      const results = document.querySelectorAll('.t-cmd-item').length;
      return { open, results };
    })()`);
    report.pages.push({ route: 'cmd-menu (Ctrl+K)', cmd, consoleErrors: [...consoleErrors], netErrors: [...netErrors] });
  }

  // Show pages (first record of each, incl. the new call record page)
  const firstCall = await (await fetch('http://localhost:8787/calls?range=[0,0]&sort=["id","ASC"]')).json();
  const callId = (firstCall[0] && firstCall[0].id) || 1;
  for (const [res, route] of [['leads', '/leads/321/show'], ['companies', '/companies/1/show'],
      ['staff', '/staff/1/show'], ['calls', `/calls/${callId}/show`]]) {
    consoleErrors = []; netErrors = [];
    await nav(BASE + route);
    const title = await evalJs(`document.querySelector('.t-record-title')?.textContent || document.body.textContent.slice(0,60)`);
    report.pages.push({ route, title, consoleErrors: [...consoleErrors], netErrors: [...netErrors] });
  }

  ws.close(); chrome.kill();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}
main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

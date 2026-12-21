// Dependency-free CDP harness: launches headless Chrome, navigates, forces
// pseudo-states, and dumps getComputedStyle for a set of (selector, props).
// Usage: node _audit/measure.mjs <url> <theme> <specFile> > out.json
import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2];
const theme = process.argv[3] || 'light';
const specFile = process.argv[4];
const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-chrome-'));
const port = 9400 + Math.floor((Date.now() % 500));
const args = [
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${userDir}`,
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--window-size=1600,1000', '--force-color-profile=srgb',
  'about:blank',
];
const chrome = spawn(CHROME, args, { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      const j = await r.json();
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('chrome did not start');
}

function cdp(ws) {
  let id = 0;
  const pending = new Map();
  const handlers = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) {
      handlers.forEach((h) => h(msg));
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params, sessionId }));
    });
  return { send, on: (h) => handlers.push(h) };
}

async function main() {
  const wsUrl = await getWsUrl();
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => (ws.onopen = r));
  const { send, on } = cdp(ws);

  // attach to a page target
  const { targetInfos } = await send('Target.getTargets');
  let target = targetInfos.find((t) => t.type === 'page');
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);

  await S('Page.enable');
  await S('DOM.enable');
  await S('CSS.enable');
  await S('Runtime.enable');

  // Phase 2: seed a signed session into localStorage so authed routes render (no live DB).
  if (process.env.SEED_TOKEN) {
    const u = JSON.stringify(process.env.SEED_USER || '{"id":1,"username":"admin","name":"Local Admin","is_admin":true}');
    await S('Page.addScriptToEvaluateOnNewDocument', {
      source: `try{localStorage.setItem('crss.token', ${JSON.stringify(process.env.SEED_TOKEN)});` +
              `localStorage.setItem('crss.user', ${JSON.stringify(u)});}catch(e){}`,
    });
  }

  // navigate
  const loaded = new Promise((r) => {
    on((msg) => { if (msg.method === 'Page.loadEventFired') r(); });
  });
  await S('Page.navigate', { url });
  await loaded;
  await sleep(2000);
  // ThemeToggle defaults to light; click it to reach dark (drives React state)
  if (theme === 'dark') {
    await S('Runtime.evaluate', { expression: `document.querySelector('.t-icon-btn')?.click()` });
    await sleep(600);
  }
  // confirm theme actually applied
  const { result: tcheck } = await S('Runtime.evaluate', {
    expression: `document.documentElement.getAttribute('data-theme')`, returnByValue: true,
  });
  process.stderr.write(`theme=${tcheck.value}\n`);

  const results = {};
  for (const item of spec) {
    const { key, selector, index = 0, props, pseudo } = item;
    try {
      // resolve nodeId for forcePseudoState
      const { root } = await S('DOM.getDocument', { depth: -1 });
      // querySelectorAll then pick index
      const { nodeIds } = await S('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
      if (!nodeIds || !nodeIds.length) { results[key] = { error: 'not found', count: 0 }; continue; }
      const nodeId = nodeIds[Math.min(index, nodeIds.length - 1)];
      if (pseudo && pseudo.length) {
        await S('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: pseudo });
      }
      // evaluate getComputedStyle via objectId
      const { object } = await S('DOM.resolveNode', { nodeId });
      const fn = `function(props){const cs=getComputedStyle(this);const o={};for(const p of props)o[p]=cs.getPropertyValue(p);const r=this.getBoundingClientRect();o.__w=r.width;o.__h=r.height;return JSON.stringify(o);}`;
      const { result } = await S('Runtime.callFunctionOn', {
        objectId: object.objectId, functionDeclaration: fn,
        arguments: [{ value: props }], returnByValue: true,
      });
      results[key] = { count: nodeIds.length, style: JSON.parse(result.value) };
      if (pseudo && pseudo.length) {
        await S('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      }
    } catch (e) {
      results[key] = { error: String(e.message || e) };
    }
  }

  process.stdout.write(JSON.stringify(results, null, 2));
  ws.close();
  chrome.kill();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  process.exit(0);
}
main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

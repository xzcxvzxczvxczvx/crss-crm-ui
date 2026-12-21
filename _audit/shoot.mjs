// Dependency-free CDP screenshot harness. Launches headless Chrome, navigates,
// optionally toggles theme + runs a sequence of JS actions, screenshots each step.
// Usage: node _audit/shoot.mjs <url> <theme light|dark> <outPrefix> [actionsJsonFile]
// actions file: [{ "name":"menu", "js":"...clicks...", "waitMs":500 }]
import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2];
const theme = process.argv[3] || 'light';
const outPrefix = process.argv[4];
const actionsFile = process.argv[5];
const actions = actionsFile ? JSON.parse(fs.readFileSync(actionsFile, 'utf8')) : [];
const VW = Number(process.env.VW || 1440);
const VH = Number(process.env.VH || 900);

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shoot-chrome-'));
const port = 9600 + Math.floor((Date.now() % 300));
const args = [
  `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--window-size=${VW},${VH}`, '--force-color-profile=srgb', '--hide-scrollbars',
  'about:blank',
];
const chrome = spawn(CHROME, args, { stdio: 'ignore' });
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
async function main() {
  const wsUrl = await getWsUrl();
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => (ws.onopen = r));
  const { send, on } = cdp(ws);
  const { targetInfos } = await send('Target.getTargets');
  const target = targetInfos.find((t) => t.type === 'page');
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable');
  await S('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: false });
  if (process.env.SEED_TOKEN) {
    const u = process.env.SEED_USER || '{"id":1,"username":"admin","name":"Local Admin","is_admin":true}';
    await S('Page.addScriptToEvaluateOnNewDocument', {
      source: `try{localStorage.setItem('crss.token', ${JSON.stringify(process.env.SEED_TOKEN)});` +
              `localStorage.setItem('crss.user', ${JSON.stringify(u)});}catch(e){}`,
    });
  }
  const loaded = new Promise((r) => { on((msg) => { if (msg.method === 'Page.loadEventFired') r(); }); });
  await S('Page.navigate', { url }); await loaded; await sleep(3500);
  const shot = async (name) => {
    const { data } = await S('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(`${outPrefix}_${name}.png`, Buffer.from(data, 'base64'));
    process.stderr.write(`shot ${name}\n`);
  };
  const evalJs = async (expr) => (await S('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.value;
  if (theme === 'dark' && process.env.DARK_JS) { await evalJs(process.env.DARK_JS); await sleep(800); }
  await shot('base');
  for (const a of actions) {
    try { await evalJs(a.js); await sleep(a.waitMs || 600); await shot(a.name);
      if (a.closeJs) { await evalJs(a.closeJs); await sleep(300); } }
    catch (e) { process.stderr.write(`action ${a.name} err: ${e.message}\n`); }
  }
  ws.close(); chrome.kill();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  process.exit(0);
}
main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

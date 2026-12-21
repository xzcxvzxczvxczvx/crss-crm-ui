// Screenshot helper: logs in, navigates to a route, screenshots full page in light+dark.
// Usage: node _audit/shot.mjs <route> <outPrefix>
import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:5273';
const route = process.argv[2] || '/scripts';
const outPrefix = process.argv[3] || '_audit/shot';
const VW = 1440, VH = 900;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shot-chrome-'));
const port = 9500 + Math.floor((Date.now() % 200));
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
  await S('Page.enable'); await S('Runtime.enable');
  await S('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: false });
  await S('Page.addScriptToEvaluateOnNewDocument', {
    source: `try{localStorage.setItem('crss.token', ${JSON.stringify(token)});` +
      `localStorage.setItem('crss.user','{"id":1,"username":"admin","name":"Local Admin","is_admin":true}');}catch(e){}`,
  });
  const nav = async (url) => {
    const loaded = new Promise((r) => on((m) => m.method === 'Page.loadEventFired' && r()));
    await S('Page.navigate', { url }); await loaded; await sleep(1800);
  };
  const setTheme = async (t) => { await S('Runtime.evaluate', { expression:
    `document.documentElement.setAttribute('data-theme','${t}');localStorage.setItem('crss.theme','${t}')` }); await sleep(400); };
  const shot = async (file) => {
    const { data } = await S('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log('wrote', file);
  };
  await nav(BASE + route);
  for (const theme of ['light', 'dark']) {
    await setTheme(theme);
    await shot(`${outPrefix}_${theme}.png`);
  }
  ws.close(); chrome.kill();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  process.exit(0);
}
main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

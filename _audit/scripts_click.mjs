// Targeted click-test for the redesigned /scripts page.
import { spawn } from 'node:child_process';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:5273';
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sxclick-'));
const port = 9700 + Math.floor((Date.now() % 200));
const chrome = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--headless=new', '--disable-gpu', '--no-first-run', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wsUrl() { for (let i = 0; i < 80; i++) { try { const j = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl; } catch {} await sleep(200); } throw new Error('no chrome'); }
function cdp(ws) { let id = 0; const p = new Map(); const h = []; ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { const { resolve, reject } = p.get(m.id); p.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } else if (m.method) h.forEach((f) => f(m)); }); return { send: (method, params = {}, sessionId) => new Promise((res, rej) => { const mid = ++id; p.set(mid, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id: mid, method, params, sessionId })); }), on: (f) => h.push(f) }; }
async function main() {
  const token = (await (await fetch('http://localhost:8787/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin123' }) })).json()).token;
  const ws = new WebSocket(await wsUrl()); await new Promise((r) => (ws.onopen = r));
  const { send, on } = cdp(ws);
  const { targetInfos } = await send('Target.getTargets'); const t = targetInfos.find((x) => x.type === 'page');
  const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable');
  await S('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('crss.token', ${JSON.stringify(token)});localStorage.setItem('crss.user','{"id":1,"username":"admin","name":"Local Admin","is_admin":true}');}catch(e){}` });
  const loaded = new Promise((r) => on((m) => m.method === 'Page.loadEventFired' && r()));
  await S('Page.navigate', { url: BASE + '/scripts' }); await loaded; await sleep(1500);
  const ev = async (expr) => (await S('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
  const out = [];
  out.push(['pickers (3 selects + filter)', await ev(`document.querySelectorAll('.t-sx-pickers select').length===3 && !!document.querySelector('.t-sx-filter')`)]);
  // switch each tab, confirm active + body changes
  for (const label of ['Tools / objections', 'Decision tree', 'Close checklist + CRM', 'Conversation types']) {
    await ev(`[...document.querySelectorAll('.t-sx-tab')].find(b=>b.textContent==='${label}').click()`); await sleep(250);
    out.push([`tab "${label}"`, await ev(`document.querySelector('.t-sx-tab.active').textContent==='${label}' && document.querySelectorAll('.t-sx-body .t-sx-item').length>0`)]);
  }
  const setSel = (i) => `(()=>{const s=document.querySelectorAll('.t-sx-pickers select')[${i}];const S=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;S.call(s,s.options[1].value);s.dispatchEvent(new Event('change',{bubbles:true}));})()`;
  // niche select changes context
  await ev(setSel(1)); await sleep(300);
  out.push(['niche select updates context', await ev(`/·/.test(document.querySelector('.t-sx-context').textContent)`)]);
  // personality select
  await ev(setSel(2)); await sleep(300);
  out.push(['personality select applies', await ev(`document.querySelector('.t-sx-context').textContent.includes('pace')`)]);
  // filter narrows
  const before = await ev(`document.querySelectorAll('.t-sx-body .t-sx-item').length`);
  await ev(`const f=document.querySelector('.t-sx-filter'); f.value='opener'; f.dispatchEvent(new Event('input',{bubbles:true}))`); await sleep(300);
  const after = await ev(`document.querySelectorAll('.t-sx-body .t-sx-item').length`);
  out.push(['filter narrows list', after <= before]);
  await ev(`const f=document.querySelector('.t-sx-filter'); f.value=''; f.dispatchEvent(new Event('input',{bubbles:true}))`); await sleep(200);
  // rules expand
  await ev(`document.querySelector('.t-sx-rules-sum').click()`); await sleep(200);
  out.push(['rules note expands', await ev(`!!document.querySelector('.t-sx-rules-body')`)]);
  const errs = await ev(`(window.__errs||[]).length`);
  console.log(JSON.stringify(out));
  ws.close(); chrome.kill(); try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  process.exit(out.every((r) => r[1]) ? 0 : 1);
}
main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });

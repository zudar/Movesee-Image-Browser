'use strict';
/* 自测：多主题 + 外观滑杆（预览 / 保存 / 取消回滚 / 跟随主题） */
const PORT = Number(process.env.CDP_PORT || 9333);
(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let s = 0; const p = new Map(); const errs = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { const q = p.get(m.id); p.delete(m.id); m.error ? q.j(m.error) : q.r(m.result); return; } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const send = (mm, pp) => new Promise((r, j) => { const id = ++s; p.set(id, { r, j }); ws.send(JSON.stringify({ id, method: mm, params: pp })); });
  const ev = async (b) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{const A=window.__app,state=A.state,sleep=(ms)=>new Promise(r=>setTimeout(r,ms));${b}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text)); return r.result.value; };
  await send('Runtime.enable');
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  await send('Page.bringToFront').catch(() => {});

  const vars = `(() => { const cs = getComputedStyle(document.documentElement); return { theme: document.documentElement.dataset.theme, panelA: cs.getPropertyValue('--panel-a').trim(), bg: cs.getPropertyValue('--panel-bg').trim(), blur: cs.getPropertyValue('--panel-blur').trim(), ctlA: cs.getPropertyValue('--ctl-a').trim(), radius: cs.getPropertyValue('--radius').trim(), accent: cs.getPropertyValue('--accent').trim() }; })()`;

  // 1) 主题切换：六个主题的 --accent / --panel-rgb 都不同
  const themes = [];
  for (const k of ['dark', 'light', 'night', 'graphite', 'moss', 'violet']) {
    themes.push(await ev(`const r = await A.api.setConfig({ theme: '${k}', appearance: { panelAlpha: null, blur: null, ctlAlpha: null, radius: null } }); state.cfg = r.config; A.applyTheme('${k}'); A.applyAppearance(); return ${vars};`));
  }
  console.log('themes', JSON.stringify(themes, null, 0));

  // 2) 设置页：拖滑杆 → 立即生效（预览）
  const live = await ev(`
    const r0 = await A.api.setConfig({ theme: 'dark', appearance: { panelAlpha: null, blur: null, ctlAlpha: null, radius: null } });
    state.cfg = r0.config; A.applyTheme('dark'); A.applyAppearance();
    document.getElementById('btnSettings').click(); await sleep(500);
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('setPanelAlpha', 55); set('setBlur', 34); set('setCtlAlpha', 20); set('setRadius', 22);
    await sleep(200);
    return { vars: ${vars}, labels: [...document.querySelectorAll('.range-val')].map(e => e.textContent), follow: document.getElementById('btnLookTheme').classList.contains('active') };
  `);
  console.log('live-preview', JSON.stringify(live));

  // 3) 取消 → 回到主题默认
  const cancel = await ev(`
    document.getElementById('btnSetCancel').click(); await sleep(300);
    return ${vars};
  `);
  console.log('after-cancel', JSON.stringify(cancel));

  // 4) 保存自定义 → 落盘并生效
  const saved = await ev(`
    document.getElementById('btnSettings').click(); await sleep(400);
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('setPanelAlpha', 70); set('setBlur', 26); set('setCtlAlpha', 18); set('setRadius', 10);
    document.getElementById('btnSetSave').click(); await sleep(600);
    const cfg = (await A.api.getConfig()).config;
    return { vars: ${vars}, cfgAppearance: cfg.appearance, cfgTheme: cfg.theme };
  `);
  console.log('after-save', JSON.stringify(saved));

  // 5) 跟随主题 → 保存后 appearance 全为 null
  const follow = await ev(`
    document.getElementById('btnSettings').click(); await sleep(400);
    document.getElementById('btnLookTheme').click(); await sleep(150);
    document.getElementById('btnSetSave').click(); await sleep(600);
    const cfg = (await A.api.getConfig()).config;
    return { vars: ${vars}, cfgAppearance: cfg.appearance };
  `);
  console.log('after-follow', JSON.stringify(follow));

  // 6) 切主题后跟随模式自动刷新滑杆（设置页里选夜间）
  const themeLive = await ev(`
    document.getElementById('btnSettings').click(); await sleep(400);
    const sel = document.getElementById('setTheme'); sel.value = 'night'; sel.dispatchEvent(new Event('change', { bubbles: true })); await sleep(200);
    return { vars: ${vars}, labels: [...document.querySelectorAll('.range-val')].map(e => e.textContent) };
  `);
  console.log('theme-live', JSON.stringify(themeLive));
  await ev(`document.getElementById('btnSetCancel').click(); await sleep(200); return 1;`);

  // 7) 重启后的恢复能力：确认 cfg 里 theme/appearance 能持久
  console.log('errors', errs.length ? JSON.stringify(errs) : 'none');
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

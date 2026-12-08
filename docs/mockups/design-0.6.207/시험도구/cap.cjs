const { chromium } = require('playwright');
const fs = require('fs');
const OUT = '/tmp/tdui/shots';
const sizes = [['노트북150', 1280, 640], ['24FHD', 1920, 960]];
const measure = () => {
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
  const fonts = {}, small = [], radii = {}, shadows = {}, btn = {}, colors = {};
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n; const seen = new Set();
  while ((n = walker.nextNode())) {
    const t = n.textContent.trim(); if (!t) continue;
    const e = n.parentElement; if (!e || seen.has(e) || !vis(e)) continue; seen.add(e);
    const s = getComputedStyle(e); const fs_ = Math.round(parseFloat(s.fontSize) * 10) / 10;
    fonts[fs_] = (fonts[fs_] || 0) + 1;
    colors[s.color] = (colors[s.color] || 0) + 1;
    if (fs_ < 13) small.push(`${fs_}px ${e.tagName.toLowerCase()}.${[...e.classList].join('.')} "${t.slice(0, 24)}"`);
  }
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e)) continue; const s = getComputedStyle(e);
    if (s.borderRadius !== '0px' && (s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.borderStyle !== 'none')) radii[s.borderRadius] = (radii[s.borderRadius] || 0) + 1;
    if (s.boxShadow !== 'none') shadows[s.boxShadow.slice(0, 60)] = (shadows[s.boxShadow.slice(0, 60)] || 0) + 1;
    if (e.tagName === 'BUTTON') { const r = e.getBoundingClientRect(); const k = `h${Math.round(r.height)} bg${s.backgroundColor} r${s.borderRadius} f${s.fontSize}`; btn[k] = (btn[k] || 0) + 1; }
  }
  const sc = document.scrollingElement;
  const hscroll = [];
  for (const e of document.querySelectorAll('#editor *, #side *, #dock *')) { if (vis(e) && e.scrollWidth > e.clientWidth + 4 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX)) hscroll.push(`${e.tagName.toLowerCase()}.${[...e.classList].slice(0,2).join('.')} ${e.scrollWidth}>${e.clientWidth}`); }
  const tabs = [...document.querySelectorAll('#tab-list > *')].filter(vis).map(e => e.textContent.trim().slice(0, 30));
  const inner = [...document.querySelectorAll('#editor [role=tab], #editor .tabs button, #editor .subtabs button, #editor .seg button')].filter(vis).map(e => e.textContent.trim().slice(0, 20));
  const sideVisible = vis(document.getElementById('side'));
  const sideTitle = document.getElementById('side-title')?.textContent;
  const headings = [...document.querySelectorAll('#editor h1, #editor h2, #editor h3, #editor .card-title, #editor .card h3')].filter(vis).slice(0, 15).map(e => `${e.tagName}:${getComputedStyle(e).fontSize}:${e.textContent.trim().slice(0, 20)}`);
  return { fonts, smallCount: small.length, small: small.slice(0, 25), radii, shadows, btnKinds: Object.keys(btn).length, btn, colorsN: Object.keys(colors).length, pageHScroll: sc.scrollWidth > sc.clientWidth, pageVScroll: sc.scrollHeight > sc.clientHeight, hscroll: hscroll.slice(0, 10), tabs, inner, sideVisible, sideTitle, headings };
};
(async () => {
  const b = await chromium.launch();
  const report = {};
  for (const [name, w, h] of sizes) {
    fs.mkdirSync(`${OUT}/${name}`, { recursive: true });
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date('2026-12-04T10:55:00+09:00'));
    p.setDefaultTimeout(8000);
    const errs = [];
    p.on('pageerror', e => errs.push('ERR ' + e.message));
    p.on('console', m => m.type() === 'error' && errs.push('CONSOLE ' + m.text().slice(0, 150)));
    await p.route('**/*', r => r.request().url().startsWith('http://127.0.0.1') ? r.continue() : r.abort());
    await p.goto('http://127.0.0.1:8851/');
    await p.waitForTimeout(2500);
    const menus = await p.$$eval('#activity-top button.act', bs => bs.filter(b => b.offsetParent).map(b => ({ id: b.dataset.view, label: b.textContent.trim() })));
    report[name] = { menus, views: {} };
    let i = 0;
    for (const m of menus) {
      i++;
      await p.evaluate(async id => (await import('/js/shell.js')).showView(id, true), m.id);
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${OUT}/${name}/${String(i).padStart(2, '0')}_${m.id}.png` });
      report[name].views[m.id] = await p.evaluate(measure);
    }
    report[name].errors = errs;
    await ctx.close();
  }
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
  await b.close();
})();

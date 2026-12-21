// P1 전후 찍기: node cap_p1.cjs <폴더> [장면들] [크기들]  (가짜 자료 앱 http://127.0.0.1:8851)
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.argv[2]; fs.mkdirSync(OUT, { recursive: true });
const only = (process.argv[3] || '').split(',').filter(Boolean);
const sizes = (process.argv[4] || 'fhd,lap').split(',');
const SIZES = [[1920, 1080, 'fhd'], [1280, 640, 'lap']].filter(s => sizes.includes(s[2]));
(async () => {
  const b = await chromium.launch();
  for (const [W, H, sz] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date('2026-12-04T10:55:00+09:00'));
    p.setDefaultTimeout(4000);
    p.on('dialog', d => d.dismiss());
    p.on('pageerror', e => console.log('ERR', e.message.slice(0, 100)));
    await p.route('**/*', r => r.request().url().startsWith('http://127.0.0.1') ? r.continue() : r.abort());
    const show = v => p.evaluate(async v => (await import('/js/shell.js')).showView(v, true), v);
    const prep = async () => {
      await p.goto('http://127.0.0.1:8851/'); await p.waitForTimeout(2300);
      await p.evaluate(() => {
        const pin = document.querySelector('#mdock .dock-pin[aria-pressed="true"]'); if (pin) pin.click();
        for (const w of document.querySelectorAll('.dw')) { const x = [...w.querySelectorAll('.dw-head button')].find(bt => /닫기/.test(bt.title || bt.getAttribute('aria-label') || '')); if (x) x.click(); }
      });
      await p.waitForTimeout(600); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    };
    const scenes = {
      brief: async () => {},
      msg: async () => { await show('messenger'); await p.waitForTimeout(1600); },
      settings: async () => { await show('settings'); await p.waitForTimeout(1600); },
      folder: async () => { await p.evaluate(async () => (await import('/js/lazyviews.js')).openFolderWin()); await p.waitForTimeout(2000); },
      item: async () => { await p.locator('text=겨울방학 학생 안전교육 실시 계획 >> visible=true').first().click(); await p.waitForTimeout(1500); },
    };
    for (const [name, open] of Object.entries(scenes)) {
      if (only.length && !only.includes(name)) continue;
      try { await prep(); await open(); await p.screenshot({ path: `${OUT}/${name}_${sz}.png` }); console.log(name, sz); }
      catch (e) { console.log('FAIL', name, sz, e.message.slice(0, 120)); }
    }
    await ctx.close();
  }
  await b.close();
})();

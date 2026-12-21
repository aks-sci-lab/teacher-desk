// B안 덧씌워 찍기 (가짜 자료 앱이 http://127.0.0.1:8851 에 켜져 있어야 함 — docs/mockups/design-0.6.207/시험도구/run.py)
// 쓰는 법: node cap_b.cjs [찍을 곳 폴더(기본 ./shots)] [장면 brief,msg,settings,folder] [크기 fhd,lap] [판 0,B]
// 0 = 지금 앱 그대로, B = 이 폴더의 시안 css·js 를 덧씌운 모습. 시안 파일은 앱에 그대로 넣지 않음(DESIGN.md '하지 말 것').
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, OUT = process.argv[2] || './shots';
fs.mkdirSync(OUT, { recursive: true });
const rd = f => fs.readFileSync(S + '/' + f, 'utf8');
const BASE = rd('redesign.css') + '\n' + rd('layout.css');
const TH = { B: rd('themeB.css') };
const JS1 = rd('redesign.js'), JS2 = rd('layout.js');
const only = (process.argv[3] || '').split(',').filter(Boolean);
const sizes = (process.argv[4] || 'fhd,lap').split(',');
const SIZES = [[1920, 1080, 'fhd'], [1280, 640, 'lap']].filter(s => sizes.includes(s[2]));
const vers = (process.argv[5] || '0,B').split(',');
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
    };
    for (const [name, open] of Object.entries(scenes)) {
      if (only.length && !only.includes(name)) continue;
      for (const v of vers) {
        try {
          await prep(); await open();
          if (v !== '0') {
            await p.addStyleTag({ content: BASE + '\n' + TH[v] });
            await p.evaluate(JS1);
            if (name !== 'settings') { await show('today').catch(() => {}); await p.waitForTimeout(200); }
            await p.evaluate(JS2);
            if (name === 'settings') { await p.evaluate(JS2); }
            await p.waitForTimeout(500);
          }
          await p.screenshot({ path: `${OUT}/${name}_${sz}_${v}.png` });
          console.log(name, sz, v);
        } catch (e) { console.log('FAIL', name, sz, v, e.message.slice(0, 120)); }
      }
    }
    await ctx.close();
  }
  await b.close();
})();

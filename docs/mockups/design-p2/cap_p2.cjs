// P2 전후 찍기: node cap_p2.cjs <폴더> [장면들] [크기들]  (가짜 자료 앱 http://127.0.0.1:8851)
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
    const prep = async () => {
      await p.goto('http://127.0.0.1:8851/'); await p.waitForTimeout(2300);
      await p.evaluate(() => { const pin = document.querySelector('#mdock .dock-pin[aria-pressed="true"]'); if (pin) pin.click(); });
      await p.waitForTimeout(400); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    };
    const scenes = {
      stack: async () => {
        await p.evaluate(async () => (await import('/js/views/timetable.js')).openTimetable()); await p.waitForTimeout(1500);
        await p.locator('.modal button:has-text("진도표") >> visible=true').first().click(); await p.waitForTimeout(1500);
        await p.locator('.modal button:has-text("과목") >> visible=true').first().click(); await p.waitForTimeout(800);
      },
      cal: async () => {
        await p.evaluate(async () => (await import('/js/views/calendar.js')).openCalendar()); await p.waitForTimeout(1500);
        await p.evaluate(async () => (await import('/js/views/calendar.js')).openEventForm({})); await p.waitForTimeout(900);
      },
      confirm: async () => {
        p.evaluate(async () => { (await import('/js/ui.js')).askConfirm('이 메모를 지울까요?', { title: '메모 지우기', ok: '지우기', danger: true }); }).catch(() => {});
        await p.waitForTimeout(900);
      },
      toast: async () => {
        await p.evaluate(async () => (await import('/js/shell.js')).showView('edufine', true)); await p.waitForTimeout(1500);
        await p.locator('button:has-text("담기")').first().click(); await p.waitForTimeout(250);
        await p.locator('button:has-text("새 품의")').first().click(); await p.waitForTimeout(500);
      },
      folder: async () => { await p.evaluate(async () => (await import('/js/lazyviews.js')).openFolderWin()); await p.waitForTimeout(2000); },
    };
    for (const [name, open] of Object.entries(scenes)) {
      if (only.length && !only.includes(name)) continue;
      try { await prep(); await open(); await p.screenshot({ path: `${OUT}/${name}_${sz}.png` });
        const info = await p.evaluate(() => ({ modals: [...document.querySelectorAll('.modal-back')].map(b => (b.querySelector('.modal-head h2')?.textContent || '') + (b.classList.contains('under') ? '(숨김)' : '')), pop: !!document.querySelector('.pop-card') }));
        console.log(name, sz, JSON.stringify(info)); }
      catch (e) { console.log('FAIL', name, sz, e.message.slice(0, 160)); }
    }
    await ctx.close();
  }
  await b.close();
})();

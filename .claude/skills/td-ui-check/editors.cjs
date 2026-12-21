// 한글·엑셀 편집기 회귀 그물 (D1~D4 전후 비교용). 같은 장면을 늘 같은 차례로 찍어 OUT 폴더에 PNG 와 errors.json 을 남긴다.
// 쓰는 법 (앱은 SKILL.md 1번처럼 가짜 설정으로 켜 둠, RHWP_DIR = @rhwp/core 패키지 폴더 — CDN 이 막힌 세션이라 엔진을 로컬에서 줌):
//   BASE=http://127.0.0.1:8833 OUT=/tmp/x/before RHWP_DIR=/tmp/rp2/package W=1280 H=720 node editors.cjs
//   비교: python3 editors_diff.py /tmp/x/before /tmp/x/after   (장면마다 바뀐 점 비율, 0 이 아니면 사진을 Read 로 본다)
// 가짜 자료만(김가온·이하늘). 자동 저장을 끄고 저장은 하지 않음(만든 문서 폴더를 더럽히지 않게).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://127.0.0.1:8833';
const OUT = process.env.OUT || '/tmp/editors-shots';
const RHWP = process.env.RHWP_DIR;
const W = Number(process.env.W || 1280), H = Number(process.env.H || 720);
if (!RHWP) { console.error('RHWP_DIR 가 필요해요 (한글 엔진 rhwp_bg.wasm 이 든 폴더)'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

(async () => {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
    await p.route('**/rhwp_bg.wasm', r => r.fulfill({ body: fs.readFileSync(path.join(RHWP, 'rhwp_bg.wasm')), contentType: 'application/wasm' }));
    await p.route('**/*', r => { const u = r.request().url(); return u.startsWith(BASE) || u.includes('rhwp_bg.wasm') ? r.fallback() : r.abort(); });
    // 막대 자리·단축키 목록 펼침을 늘 같게
    await p.addInitScript(() => { try { localStorage.setItem('desk.hwp.bar', 'left'); localStorage.setItem('hwpAutoSave', 'off'); localStorage.setItem('desk.editor.fold', 'off'); } catch { /* 없음 */ } });
    await p.goto(BASE + '/'); await p.waitForTimeout(2500);
    for (let i = 0; i < 3; i++) if (await p.$('.modal-back')) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
    // 깜빡이는 커서·움직임은 사진마다 달라지므로 끔
    await p.addStyleTag({ content: '*{animation:none!important;transition:none!important;caret-color:transparent!important} .hwp-caret{visibility:hidden!important} #toasts{display:none!important}' });
    const shot = async n => { await p.waitForTimeout(350); await p.screenshot({ path: `${OUT}/${n}.png` }); console.log('찍음', n); };
    const esc = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(250); };
    const box = async sel => (await p.$(sel))?.boundingBox();

    // ---------- 한글 편집기: 빈 문서 → 글 두 줄 → 2×3 표 ----------
    await p.evaluate(async () => (await import('/js/views/hwpedit.js')).openBlank());
    await p.waitForSelector('.hwp-hit', { state: 'attached', timeout: 60000 }); await p.waitForTimeout(1200);
    const page = await box('.hwp-page');
    await p.mouse.click(page.x + page.width / 2, page.y + 120); await p.waitForTimeout(300);
    await p.keyboard.type('김가온 학생 발표 자료'); await p.keyboard.press('Enter');
    await p.keyboard.type('이하늘 학생 실험 보고서'); await p.keyboard.press('Enter');
    await p.evaluate(() => document.querySelector('.hwp-tool[aria-label="표 만들기"]')?.click()); await p.waitForTimeout(400);
    await p.evaluate(() => { const d = document.querySelector('.ed-dlg-box'); const ok = d && [...d.querySelectorAll('.modal-foot button')].find(x => /만들기|넣기|설정/.test(x.textContent)); ok?.click(); });
    await p.waitForTimeout(900);
    // 표를 만들면 커서가 첫 칸에 있음 → 그 자리를 표 칸으로 씀
    const cellAt = await p.evaluate(() => { const c = document.querySelector('.hwp-caret'); const r = c?.getBoundingClientRect(); return r && r.height ? { x: r.x + 6, y: r.y + r.height / 2 } : null; });
    await shot('h01_open');
    // 첫 줄 글자 위 오른쪽 클릭
    const lines = await p.$$eval('.hwp-hit', xs => xs.filter(x => x.offsetParent).map(x => { const r = x.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, t: x.textContent }; }));
    const l1 = lines.find(l => l.t.includes('김가온')) || lines[0];
    const l2 = lines.find(l => l.t.includes('이하늘')) || l1;
    await p.mouse.click(l1.x + 20, l1.y + l1.h / 2); await p.waitForTimeout(250);
    await p.mouse.click(l1.x + 20, l1.y + l1.h / 2, { button: 'right' }); await shot('h02_ctx_text'); await esc();
    // 표 칸 (표는 글 두 줄 아래 첫 칸)
    const cx = cellAt ? cellAt.x : l2.x + 20, cy = cellAt ? cellAt.y : l2.y + l2.h * 2.2;
    await p.mouse.click(cx, cy); await p.waitForTimeout(400); await shot('h03_cell_bar');
    await p.mouse.click(cx, cy, { button: 'right' }); await shot('h04_ctx_cell'); await esc();
    await p.mouse.click(l1.x + 20, l1.y + l1.h / 2); await p.waitForTimeout(250);
    await p.keyboard.press('Alt+L'); await p.waitForTimeout(400); await shot('h05_char_dlg'); await esc();
    await p.keyboard.press('Alt+T'); await p.waitForTimeout(400); await shot('h06_para_dlg'); await esc();
    await p.keyboard.press('F2'); await p.waitForTimeout(400); await shot('h07_find'); await esc();
    await p.keyboard.press('Control+F2'); await p.waitForTimeout(400); await shot('h08_replace'); await esc();
    await p.evaluate(() => document.querySelector('.hwp-tool[aria-label="글자 색"]')?.click()); await shot('h09_color'); await esc();
    await p.evaluate(() => document.querySelector('.hwp-tool[aria-label="형광펜"]')?.click()); await shot('h09b_mark'); await esc();   // D3 같은 색 판
    await p.keyboard.press('F7'); await p.waitForTimeout(400); await shot('h09c_page'); await esc();   // K3 쪽 모양 창 (편집 용지·쪽 번호·머리말)
    await p.evaluate(() => { const k = document.querySelector('.hwp-panel details.hwp-keys'); if (k) { k.open = true; k.scrollIntoView(); } }); await shot('h10_keys');
    await p.evaluate(() => { const k = document.querySelector('.hwp-panel details.hwp-keys'); if (k) k.open = false; document.querySelector('.hwp-panel')?.scrollTo(0, 0); });
    await p.evaluate(() => document.querySelector('.hwp-seg [data-place="top"]')?.click()); await p.waitForTimeout(500); await shot('h11_bar_top');
    await p.evaluate(() => document.querySelector('.hwp-seg [data-place="left"]')?.click()); await p.waitForTimeout(300);
    // D2 막대 접기(파일 머리 «) → 가는 띠(») → 다시 폄
    if (await p.$('.hwp-panel .hwp-fold')) {
        await p.evaluate(() => document.querySelector('.hwp-panel .hwp-fold').click()); await shot('h12_bar_fold');
        await p.evaluate(() => document.querySelector('.hwp-panel .hwp-unfold').click()); await p.waitForTimeout(300);
    }

    // ---------- 엑셀 편집기: 새 엑셀 → 가짜 성적 몇 칸 ----------
    await p.evaluate(async () => (await import('/js/views/xlsxedit.js')).openBlankXlsx());
    await p.waitForSelector('.xlsx-pane td', { timeout: 30000 }); await p.waitForTimeout(800);
    const tdAt = (r, c) => p.evaluate(([r, c]) => { const td = document.querySelector(`.xlsx-pane td[data-r="${r}"][data-c="${c}"]`); const b = td.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; }, [r, c]);
    const rows = [['이름', '국어', '수학'], ['김가온', '90', '85'], ['이하늘', '78', '92']];
    for (let r = 0; r < rows.length; r++) {
        const t = await tdAt(r, 0); await p.mouse.click(t.x, t.y);
        for (const v of rows[r]) { await p.keyboard.type(v); await p.keyboard.press('Tab'); }
    }
    await p.keyboard.press('Escape');
    const first = await tdAt(0, 0);
    await p.waitForTimeout(400);
    await p.mouse.click(first.x, first.y + first.h); await p.waitForTimeout(250);
    await shot('x01_open');
    await p.mouse.click(first.x, first.y + first.h, { button: 'right' }); await shot('x02_ctx_cell'); await esc();
    const colHead = await p.evaluate(() => { const th = [...document.querySelectorAll('.xlsx-pane thead th[data-c]')].find(x => x.offsetParent); const r = th.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await p.mouse.click(colHead.x, colHead.y, { button: 'right' }); await shot('x03_ctx_col'); await esc();
    await p.mouse.click(first.x, first.y + first.h); await p.waitForTimeout(200);
    await p.keyboard.press('Control+1'); await p.waitForTimeout(400); await shot('x04_fmt_dlg'); await esc();
    await p.keyboard.press('Control+h'); await p.waitForTimeout(400); await shot('x05_find'); await esc();
    for (const [lbl, n] of [['글자 색', 'x06_color'], ['채우기', 'x06_fill']]) {   // D3: 한글과 같은 색 고르기 팝오버
        await p.evaluate(l => [...document.querySelectorAll('.xlsx-panel .hwp-tool')].find(x => x.getAttribute('aria-label') === l)?.click(), lbl); await shot(n); await esc();
    }
    await p.evaluate(() => { const k = document.querySelector('.xlsx-panel details.hwp-keys'); if (k) { k.open = true; k.scrollIntoView(); } }); await shot('x07_keys');

    // 위쪽 탭 오른쪽 클릭(⧉ 떠 있는 창으로) → 떠 있는 창 머리 오른쪽 클릭 (docwin 메뉴)
    const tabHead = await box('#tabs .tab.on, #tabs [aria-selected="true"]');
    if (tabHead) {
        await p.mouse.click(tabHead.x + tabHead.width / 2, tabHead.y + tabHead.height / 2, { button: 'right' }); await shot('x08_ctx_tab');
        await p.evaluate(() => [...document.querySelectorAll('.ctx-menu button, .ctx-menu [role=menuitem]')].find(x => x.textContent.includes('떠 있는 창'))?.click());
        await p.waitForTimeout(800);
        const handle = await box('.dw-handle');
        if (handle) { await p.mouse.click(handle.x + handle.width / 2, handle.y + handle.height / 2, { button: 'right' }); await shot('x09_ctx_win'); await esc(); }
    }
    fs.writeFileSync(`${OUT}/errors.json`, JSON.stringify(errs, null, 1));
    console.log('오류', errs.length ? errs : '없음');
    await b.close();
})().catch(e => { console.error(e); process.exit(1); });

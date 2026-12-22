// 교육과정의 모든 '파일 올리기' 칸에 추천 창이 붙는지 (선생님 2026-12-22 "교육과정 전체에서 마찬가지")
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const view = read('web/js/views/curriculum.js');
const table = [...view.slice(view.indexOf('CUR_UPLOADS = ['), view.indexOf('];', view.indexOf('CUR_UPLOADS = ['))).matchAll(/\[\/(.+?)\/, '([a-z-]+)', '(.+?)'\]/g)]
    .map(([, re, kind, title]) => ({ re: new RegExp(re), kind, title }));

test('교육과정의 파일 칸은 모두 추천 표에 있음', () => {
    const ids = [];
    for (const f of readdirSync(new URL('web/curriculum/', root)).filter(n => /\.(js|html)$/.test(n))) {
        for (const [tag] of read(`web/curriculum/${f}`).matchAll(/<input\b[^>]*type="file"[^>]*>/g)) {
            const id = tag.match(/\bid="([^"]+)"/)?.[1];
            assert.ok(id, `${f}: id 없는 파일 칸 ${tag}`);
            ids.push(id.replace(/\$\{.*$/, ''));
        }
    }
    assert.ok(ids.length >= 12);
    for (const id of ids) assert.equal(table.filter(r => r.re.test(id)).length, 1, `${id} 추천 종류`);
});

test('추천 종류는 서버에도 있음 (되살리기는 이 PC 백업 목록)', () => {
    const server = read('desk/uploadsuggest.py');
    for (const { kind } of table) if (kind !== 'cur-backup') assert.ok(server.includes(`"${kind}": (`), kind);
});

// 창 안 스크립트: 말을 주고받아 고른 파일을 원래 칸에 넣는지 (가짜 창)
function frame({ top = false } = {}) {
    const on = { win: {}, doc: {} };
    const posted = [];
    const input = { tagName: 'INPUT', type: 'file', id: 'curriculumPlanInput', accept: '.xlsx', multiple: false, isConnected: true,
        events: [], clicks: 0, getBoundingClientRect: () => ({ width: 0 }), dispatchEvent(e) { this.events.push(e.type); }, click() { this.clicks++; } };
    const parent = { postMessage: (data, origin) => posted.push({ ...data, origin }) };
    const window = { addEventListener: (t, f) => { on.win[t] = f; } };
    window.parent = top ? window : parent;
    const document = { addEventListener: (t, f) => { on.doc[t] = f; }, getElementById: () => input, activeElement: null, body: {} };
    class DataTransfer { constructor() { this.files = []; this.items = { add: f => this.files.push(f) }; } }
    new Function('window', 'document', 'DataTransfer', 'state', read('web/curriculum/upload-pick.js'))(window, document, DataTransfer, { curriculumPlanType: 'cohort', curriculumCohortYear: '2026' });
    const say = (data, { source = parent, origin = 'https://desk' } = {}) => on.win.message({ source, origin, data });
    const click = () => { let stopped = false; on.doc.click({ target: input, preventDefault: () => { stopped = true; } }); return stopped; };
    return { on, posted, input, say, click };
}

test('인사를 받은 뒤에만 가로채고, 고른 파일을 원래 칸에 넣음', () => {
    const f = frame();
    assert.equal(f.click(), false);              // 인사 전: 원래 고르기 창
    f.say({ type: 'desk-upload-hello' });
    assert.equal(f.click(), true);
    const { type, id, year, n, origin } = f.posted.at(-1);
    assert.deepEqual([type, id, year, origin], ['desk-upload-open', 'curriculumPlanInput', '2026', 'https://desk']);
    f.say({ type: 'desk-upload-files', n, files: ['나쁜 파일'] }, { origin: 'https://other' });   // 다른 주소는 안 들음
    f.say({ type: 'desk-upload-files', n, files: ['나쁜 파일'] }, { source: {} });
    assert.deepEqual(f.input.events, []);
    f.say({ type: 'desk-upload-files', n, files: ['편제표'] });
    assert.deepEqual([f.input.files, f.input.events], [['편제표'], ['change']]);
    f.say({ type: 'desk-upload-files', n, files: ['또'] });   // 한 번만
    assert.deepEqual(f.input.files, ['편제표']);
});

test('추천을 못 띄우면 원래 고르기 창, 닫으면 cancel', () => {
    const f = frame();
    f.say({ type: 'desk-upload-hello' });
    f.click();
    f.say({ type: 'desk-upload-native', n: f.posted.at(-1).n });
    assert.equal(f.input.clicks, 1);
    assert.equal(f.click(), false);              // 다시 부른 누름은 가로채지 않음
    f.click();
    f.say({ type: 'desk-upload-cancel', n: f.posted.at(-1).n });
    assert.deepEqual(f.input.events, ['cancel']);
});

test('따로 연 창(바깥 창 없음)에서는 아무것도 안 함', () => {
    assert.deepEqual(frame({ top: true }).on, { win: {}, doc: {} });
});

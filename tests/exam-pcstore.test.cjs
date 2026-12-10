// M3-2: 채점 앱 저장 한 곳(tx)이 데스크 안에서는 PC(/store/*)로 가는지 — 가짜 두 번째 문으로 (실제 서버·브라우저 없이)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '00-pcstore.js'), 'utf8');
const TOKEN = 'n'.repeat(40);

// 가짜 두 번째 문: desk/examstore.py 와 같은 모양으로 답함
function fakeGate({ token = TOKEN } = {}) {
    const kv = new Map();   // 'db|store|key' → {json} | {blob: Buffer, type}
    const log = [];
    const html = `<html><head><script>window.EVALAI_DESKTOP={"token": "${token}", "base": "x", "store": true}</script>`;
    async function fetch(url, init = {}) {
        const u = new URL(url, 'http://127.0.0.1:9/');
        const auth = (init.headers || {}).Authorization;
        const res = (status, body, type) => ({ status, ok: status < 400, json: async () => body, text: async () => body,
            blob: async () => new Blob([body], { type }) });
        if (u.pathname === '/exam/index.html') return res(200, html);
        if (auth !== 'Bearer ' + token) { log.push('401'); return res(401, { error: { message: '암호' } }); }
        if (u.pathname === '/store/blob') {
            const v = kv.get([u.searchParams.get('db'), u.searchParams.get('store'), u.searchParams.get('key')].join('|'));
            return v && v.blob ? res(200, v.blob, v.type) : res(404, { error: 'none' });
        }
        const b = JSON.parse(init.body);
        const k = key => [b.db, b.store, key].join('|');
        if (u.pathname === '/store/tx') {
            log.push('tx:' + b.ops.map(o => o.op + (o.key ? ':' + o.key : '')).join(','));
            for (const o of b.ops) {
                if (o.op === 'clear') for (const x of [...kv.keys()]) { if (x.startsWith(b.db + '|' + b.store + '|')) kv.delete(x); }
                else if (o.op === 'delete') kv.delete(k(o.key));
                else kv.set(k(o.key), 'blob' in o ? { blob: Buffer.from(o.blob, 'base64'), type: o.type } : { json: o.value });
            }
            return res(200, { ok: true, n: b.ops.length });
        }
        const mine = [...kv.entries()].filter(([x]) => x.startsWith(b.db + '|' + b.store + '|')).sort();
        if (b.op === 'get') { const v = kv.get(k(b.key)); return res(200, !v ? { found: false, value: null } : v.blob ? { found: true, blob: true } : { found: true, value: v.json }); }
        if (b.op === 'all') return res(200, { values: mine.map(([x, v]) => v.blob ? { $blob: x.split('|')[2] } : v.json) });
        if (b.op === 'keys') return res(200, { keys: mine.map(([x]) => x.split('|')[2]) });
        return res(400, {});
    }
    return { kv, log, fetch };
}

class FileReader {
    readAsDataURL(b) { b.arrayBuffer().then(a => { this.result = 'data:' + (b.type || '') + ';base64,' + Buffer.from(a).toString('base64'); this.onload(); }); }
}

function load(gate, { desk = { token: TOKEN, base: 'http://127.0.0.1:9/v1', store: true }, ls = {} } = {}) {
    const ctx = { window: { EVALAI_DESKTOP: desk }, fetch: gate.fetch, Blob, FileReader, URLSearchParams, console,
        localStorage: ls, sessionStorage: {}, location: { reload() { ctx.reloaded = true; } }, setTimeout };
    vm.createContext(ctx);
    vm.runInContext(SRC + '\n;globalThis.PCS=PCS;', ctx);   // indexedDB 없음 → 옮길 브라우저 자료 없음
    return ctx;
}

test('데스크 밖(저장 주소 없음)에서는 꺼져 있음', () => {
    assert.equal(load(fakeGate(), { desk: null }).PCS.on, false);
    assert.equal(load(fakeGate(), { desk: { token: TOKEN, store: false } }).PCS.on, false);
});

test('넣기·읽기·지우기가 IndexedDB 와 같은 모양으로', async () => {
    const g = fakeGate();
    const { PCS } = load(g);
    assert.equal(PCS.on, true);
    await PCS.ready;
    const S = { qs: [{ id: 'q1' }], pages: [{ cls: '1반', stu: { name: '김가온' } }] };
    await PCS.tx('essay-grader-ws', 'k', 'readwrite', s => { s.put(S, 'S:w1'); s.put({ list: [] }, 'WS'); });
    S.qs.push({ id: 'q2' });   // 넣은 뒤 고쳐도 넣을 때 모습이 남음(IndexedDB 처럼)
    assert.deepEqual(await PCS.tx('essay-grader-ws', 'k', 'readonly', s => s.get('S:w1')), { qs: [{ id: 'q1' }], pages: [{ cls: '1반', stu: { name: '김가온' } }] });
    assert.equal(await PCS.tx('essay-grader-ws', 'k', 'readonly', s => s.get('없음')), undefined);
    assert.deepEqual(await PCS.tx('essay-grader-ws', 'k', 'readonly', s => s.getAllKeys()), ['S:w1', 'WS']);
    await PCS.tx('essay-grader-ws', 'k', 'readwrite', s => { s.delete('WS'); });
    assert.equal((await PCS.tx('essay-grader-ws', 'k', 'readonly', s => s.getAll())).length, 1);
    // 그림(Blob)
    await PCS.tx('essay-grader-ws', 'img', 'readwrite', s => { s.put(new Blob(['그림'], { type: 'image/jpeg' }), 'i1'); });
    const im = await PCS.tx('essay-grader-ws', 'img', 'readonly', s => s.get('i1'));
    assert.equal(await im.text(), '그림');
    assert.equal(im.type, 'image/jpeg');
    assert.equal(await PCS.tx('essay-grader-ws', 'img', 'readonly', s => s.get('없는그림')), undefined);
    await PCS.tx('essay-grader-ws', 'img', 'readwrite', s => { s.clear(); });
    assert.deepEqual(await PCS.tx('essay-grader-ws', 'img', 'readonly', s => s.getAllKeys()), []);
    // 읽기 거래에서 쓰기는 막음
    await assert.rejects(PCS.tx('essay-grader', 'k', 'readonly', s => { s.put(1, 'x'); }), /읽기 거래/);
});

test('한 거래의 쓰기는 요청 하나, 기다리지 않고 부른 쓰기도 차례대로', async () => {
    const g = fakeGate();
    const { PCS } = load(g);
    await PCS.ready;
    g.log.length = 0;
    await PCS.tx('essay-grader', 'k', 'readwrite', s => { s.put(1, 'a'); s.put(2, 'b'); s.delete('c'); });
    assert.deepEqual(g.log, ['tx:put:a,put:b,delete:c']);
    const big = new Blob([new Uint8Array(300000)]);
    PCS.tx('essay-grader', 'img', 'readwrite', s => { s.put(big, 'o'); });       // 느린 것(그림 읽기)이 먼저
    PCS.tx('essay-grader', 'k', 'readwrite', s => { s.put({ v: 1 }, 'O'); });
    await PCS.tx('essay-grader', 'k', 'readwrite', s => { s.put({ v: 2 }, 'O'); });
    assert.deepEqual(await PCS.tx('essay-grader', 'k', 'readonly', s => s.get('O')), { v: 2 });
    assert.deepEqual(g.log.slice(1, 4), ['tx:put:o', 'tx:put:O', 'tx:put:O']);
});

test('데스크를 다시 켜 암호가 바뀌면(401) 화면 파일에서 새 암호를 읽고 한 번 더', async () => {
    const g = fakeGate({ token: 'm'.repeat(40) });
    const ctx = load(g);   // 화면은 옛 암호(TOKEN)를 들고 있음
    await ctx.PCS.ready;
    await ctx.PCS.tx('essay-grader', 'k', 'readwrite', s => { s.put(1, 'a'); });
    assert.equal(ctx.window.EVALAI_DESKTOP.token, 'm'.repeat(40));
    assert.equal(g.kv.get('essay-grader|k|a').json, 1);
});

test('채점 설정은 PC 에 한 벌(API 키 빼고), 빈 브라우저는 PC 설정을 받아 옴', async () => {
    const g = fakeGate();
    const a = load(g, { ls: { cfg3: JSON.stringify({ mode: 'perf', key: 'sk-비밀', key2: 'x' }) } });
    await a.PCS.ready;
    await new Promise(r => setTimeout(r, 30));
    for (let i = 0; i < 20 && !g.kv.has('essay-grader|k|CFG3'); i++) await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(g.kv.get('essay-grader|k|CFG3').json, { mode: 'perf' });
    const b = load(g, { ls: {} });
    await b.PCS.ready;
    for (let i = 0; i < 20 && !b.reloaded; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(b.reloaded, true);
    assert.equal(JSON.parse(b.localStorage.cfg3).mode, 'perf');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    SESSION_KEY,
    MAX_SAVED_TABS,
    toSessionEntry,
    entryKey,
    entryToSrc,
    entryAfterSave,
    loadSession,
    saveSession,
} from '../web/js/hwp/session.js';

function makeStorage() {
    const map = new Map();
    return {
        getItem: k => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); },
        removeItem: k => { map.delete(k); },
        has: k => map.has(k),
    };
}

test('toSessionEntry · entryKey · entryToSrc 는 업무 폴더·만든 문서만 직렬화하고 빈 문서·바이트는 건너뜀', () => {
    const p = toSessionEntry({ path: '2026학년도/계획서.hwpx', name: '계획서.hwpx' });
    assert.deepEqual(p, { kind: 'path', path: '2026학년도/계획서.hwpx', name: '계획서.hwpx', copy: false });
    assert.equal(entryKey(p), 'p:2026학년도/계획서.hwpx:false');
    assert.deepEqual(entryToSrc(p), { path: '2026학년도/계획서.hwpx', name: '계획서.hwpx', copy: false });

    const copy = toSessionEntry({ path: '양식/안내장.hwpx', copy: true });
    assert.deepEqual(copy, { kind: 'path', path: '양식/안내장.hwpx', name: '안내장.hwpx', copy: true });
    assert.equal(entryKey(copy), 'p:양식/안내장.hwpx:true');

    const out = toSessionEntry({ output: '새 회의록.hwpx' });
    assert.deepEqual(out, { kind: 'output', output: '새 회의록.hwpx', name: '새 회의록.hwpx' });
    assert.equal(entryKey(out), 'o:새 회의록.hwpx');
    assert.deepEqual(entryToSrc(out), { output: '새 회의록.hwpx', name: '새 회의록.hwpx' });

    assert.equal(toSessionEntry({ blank: true, name: '새 문서.hwpx' }), null);
    assert.equal(toSessionEntry({ bytes: new Uint8Array([1, 2]), name: '로컬.hwpx' }), null);
});

test('entryAfterSave 는 저장된 위치(folder _고침 / outputs 만든 문서)로 복원 대상을 갱신', () => {
    assert.deepEqual(
        entryAfterSave({ ok: true, where: 'folder', path: '2026학년도/계획서_고침.hwpx', name: '계획서_고침.hwpx', doc: 'a1b2' }),
        { kind: 'path', path: '2026학년도/계획서_고침.hwpx', name: '계획서_고침.hwpx', copy: false },
    );
    assert.deepEqual(
        entryAfterSave({ ok: true, where: 'outputs', path: '가정통신문.hwpx', name: '가정통신문.hwpx', doc: 'c3d4' }),
        { kind: 'output', output: '가정통신문.hwpx', name: '가정통신문.hwpx' },
    );
    assert.equal(entryAfterSave({ ok: true, where: 'form', path: '양식/서식.hwpx', name: '서식.hwpx' }), null);
});

test('saveSession · loadSession 은 탭 순서·활성 탭·중복 제거·빈 목록 정리를 유지', () => {
    const st = makeStorage();
    const a = toSessionEntry({ path: '2026학년도/계획서.hwpx', name: '계획서.hwpx' });
    const b = toSessionEntry({ output: '회의록_고침.hwpx', name: '회의록_고침.hwpx' });
    saveSession(st, [a, b, a], entryKey(b));

    const loaded = loadSession(st);
    assert.equal(loaded.tabs.length, 2);
    assert.deepEqual(loaded.tabs, [a, b]);
    assert.equal(loaded.active, 'o:회의록_고침.hwpx');

    // 문서 작성 홈 탭으로 돌아갔을 때(active=null)는 탭 목록만 유지
    saveSession(st, [a, b], null);
    assert.equal(loadSession(st).active, null);
    assert.equal(loadSession(st).tabs.length, 2);

    // 모든 탭을 닫으면 저장소에서 항목 제거
    saveSession(st, [], null);
    assert.equal(st.has(SESSION_KEY), false);
    assert.deepEqual(loadSession(st), { tabs: [], active: null });
});

test('loadSession 은 깨진 JSON·없는 active 키·최대 개수 초과를 안전하게 처리', () => {
    const st = makeStorage();
    st.setItem(SESSION_KEY, '{broken json');
    assert.deepEqual(loadSession(st), { tabs: [], active: null });

    const many = Array.from({ length: MAX_SAVED_TABS + 5 }, (_, i) => ({ output: `문서${i}.hwpx` }));
    saveSession(st, many, 'o:없는문서.hwpx');
    const loaded = loadSession(st);
    assert.equal(loaded.tabs.length, MAX_SAVED_TABS);
    assert.equal(loaded.active, null);
});

// 12-11 화면 안정(하루 종일 켜 두는 학교 노트북): 듣기가 쌓이거나 같은 요청이 겹치지 않게 한 자리 지킴이
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../web/js/${f}`, import.meta.url), 'utf8');

test('평가 작업대: 창 듣기는 signal 로 달고 destroy 로 거둠, 평가 탭이 닫히거나 다시 그려지면 destroy', () => {
    const wb = read('views/evalwb.js');
    const found = [...wb.matchAll(/window\.addEventListener\('(\w+)'[\s\S]*?\n {4,8}\}(, \{ signal: life\.signal \})?\);/g)];
    assert.deepEqual(found.map(m => m[1]), ['message', 'keydown']);
    for (const m of found) assert.ok(m[2], `window '${m[1]}' 듣기에 signal 이 없음`);
    assert.match(wb, /destroy\(\) \{ life\.abort\(\); sizeWatch\?\.disconnect\(\); \}/);
    const exam = read('views/exam.js');
    assert.match(exam, /wb\?\.destroy\(\)/);
    assert.match(exam, /if \(wb\) \{ wb\.flush\(\); wb\.destroy\(\); \}/);
});

test('한글 조합 중 Enter 는 건너뜀: 할 일·메모·학급 항목 더하기', () => {
    const todo = read('views/today-todo.js');
    assert.equal((todo.match(/e\.key === 'Enter' && !e\.isComposing && e\.keyCode !== 229\) submitOnce/g) || []).length, 2);
    assert.match(todo, /sending\.has\(key\)/);   // 보내는 동안 한 번만
    assert.match(read('views/classrecords.js'), /e\.key === 'Enter' && !e\.isComposing && e\.keyCode !== 229\) add\(\)/);
});

test('15초 상태 읽기: 겹치지 않게·숨은 창은 1분에 한 번·기록 칸은 펼칠 때만', () => {
    const main = read('main.js');
    assert.match(main, /if \(ticking \|\| \(document\.hidden && Date\.now\(\) - lastTick < 60000\)\) return;/);
    assert.match(main, /loadState\(10000\)/);
    assert.match(main, /if \(logsShown\(\)\) pollLogs\(\);/);
    assert.equal((main.match(/emit\('data-changed'\)/g) || []).length, 2);   // 상태 읽기 한 번에 한 번 + 창 다시 쓰기
});

test('브리핑: 1분마다는 받아 둔 자료로, 늦은 응답은 버림', () => {
    const t = read('views/today.js');
    assert.match(t, /if \(soft && last && last\.day === todayIso\(\)\) return drawToday\(pane, last\);/);
    assert.match(t, /if \(my !== seq \|\| !pane\.isConnected \|\| !findTab\('today'\)\) return;/);
    assert.match(t, /setInterval\(\(\) => refreshToday\(true\), 60000\)/);
});

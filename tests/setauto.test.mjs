// 저절로 정하는 설정 칸(web/js/setauto.js): 다르게 쓰던 칸만 창에 남고, 없어진 칸은 찾기가 알려 줌
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AUTO, kept, classOnly } from '../web/js/setauto.js';
import { ROWS, findRows } from '../web/js/setrows.js';

const read = name => fs.readFileSync(new URL(`../web/js/views/${name}`, import.meta.url), 'utf8');
const src = fs.readdirSync(new URL('../web/js/views/', import.meta.url)).filter(f => /^(settings.*|setfields|cloud)\.js$/.test(f)).map(read).join('\n');

test('저절로 값이면 안 보이고, 다르게 쓰던 값이면 남음', () => {
    for (const key of Object.keys(AUTO)) assert.equal(kept({ ...AUTO }, key), false, key);
    assert.equal(kept({}, 'watch_enabled'), false);
    assert.equal(kept({ watch_enabled: false }, 'watch_enabled'), true);
    assert.equal(kept({ collect_times: ['08:30'] }, 'collect_times'), true);
    assert.equal(kept({ gdrive_pc_name: '교무실 PC' }, 'gdrive_pc_name'), true);
});

test('미리 요약하는 때: 예전에 저장된 켬·끔이 저절로와 같은 일을 하면 묻지 않음', () => {
    const cli = v => ({ ai_auto_class_only: v, ai_work_provider: 'claude_cli' });
    const local = v => ({ ai_auto_class_only: v, ai_work_provider: 'local' });
    assert.deepEqual([classOnly(cli('auto')), classOnly(local('auto')), classOnly({ ...cli('auto'), ai_local_guard: true })], [false, true, true]);
    assert.deepEqual([kept(cli(true), 'ai_auto_class_only'), kept(cli(false), 'ai_auto_class_only')], [true, false]);
    assert.deepEqual([kept(local(true), 'ai_auto_class_only'), kept(local(false), 'ai_auto_class_only')], [false, true]);
});

test('저절로 정하는 칸마다 다르게 쓰던 선생님이 볼 자리가 있음', () => {
    for (const key of Object.keys(AUTO)) {
        assert.ok(new RegExp(`\\['${key}', \\(\\) => |kept\\(store\\.settings, '${key}'\\)`).test(src), key);
    }
});

test('뺀 칸을 예전 이름으로 찾으면 그 창과 함께 알려 줌', () => {
    for (const q of ['하루 수집 시각', '실시간 감시 새 쪽지', '금요일마다', '전용 창', '나이스 인증키', '학생 공유 페이지', '이 PC 이름']) {
        const hit = findRows(q).find(h => h.gone);
        assert.ok(hit && ROWS[hit.row], q);
        assert.equal(hit.mark, hit.title);
    }
});

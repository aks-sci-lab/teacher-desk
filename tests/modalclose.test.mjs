// modal() 은 함수가 아니라 { close, box, … } 를 돌려줌. 받은 것을 함수처럼 부르면 단추가 모두 안 눌림
// (12-24 엑셀 '저장하지 않은 내용이 있어요' 창: 계속 고치기·저장 안 하고 닫기·저장하고 닫기 셋 다 멈춰 있었음)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../web/js/', import.meta.url);

test('팝업이 돌려준 것을 함수처럼 부르지 않음', () => {
    const bad = [];
    for (const f of readdirSync(root, { recursive: true }).filter(f => String(f).endsWith('.js'))) {
        const src = readFileSync(new URL(String(f).replaceAll('\\', '/'), root), 'utf8');
        for (const m of src.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*modal\(/g)) {
            const rest = src.slice(m.index, m.index + 4000);
            if (new RegExp(`(?<![\\w.])${m[1]}\\(\\)`).test(rest)) bad.push(`${f}: ${m[1]}() → const { close } = modal(…)`);
        }
    }
    assert.deepEqual(bad, []);
});

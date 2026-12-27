// 평가 브리핑 반 칸 높이: 칩이 겹쳐도 반 이름이 안 잘리게(점검 153). 화면 코드의 줄 높이 글이 CSS 를 덮으므로 그 글을 봄
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');

test('반 칸 줄과 과목 줄은 내용보다 낮아지지 않는다', () => {
    const src = read('js/views/evaldash.js');
    assert.match(src, /grid-template-rows:repeat\(\$\{depthN\}, minmax\(max-content, 1fr\)\)/);
    assert.match(src, /return `minmax\(max-content, \$\{/);
    assert.match(read('css/evaldash.css'), /\.eb-grid \{ flex: 1 0 auto;/);   // 줄어들면 셋째 반이 과목 칸 밖으로 잘림
});

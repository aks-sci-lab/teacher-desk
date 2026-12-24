// 엑셀로 여는 CSV: 학생 글이 수식으로 돌지 않게 (데스크·자기 평가서 웹앱이 같은 규칙)
import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, csvBlob } from '../web/js/csv.js';
import { toCsv } from '../pass/self/js/core.js';

test('= + - @ 로 시작한 글은 앞에 작은따옴표, 숫자는 그대로', async () => {
    assert.equal(csvCell('=1+1'), "'=1+1");
    assert.equal(csvCell('=HYPERLINK("a","b")'), '"\'=HYPERLINK(""a"",""b"")"');
    assert.deepEqual(['-3', '+2.5', 7, null, '가=나', '- 항목'].map(csvCell), ['-3', '+2.5', '7', '', '가=나', "'- 항목"]);
    const bytes = new Uint8Array(await csvBlob([['답'], ['@x']]).arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF]);
    assert.equal(toCsv(['답'], [['=1+1'], ['-3'], ['그냥 글']]), "\uFEFF답\r\n'=1+1\r\n-3\r\n그냥 글");
});

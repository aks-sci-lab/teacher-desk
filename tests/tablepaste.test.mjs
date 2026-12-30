// 진도표에 붙여 넣은 HTML 표 → 탭 글 (web/js/views/tablepaste.js). 합친 칸·칸 안 여러 줄
import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToTabbed } from '../web/js/views/tablepaste.js';

const n = (tag, ...kids) => ({ nodeType: 1, tagName: tag, childNodes: kids.map(k => (typeof k === 'string' ? { nodeType: 3, data: k } : k)) });
const p = t => n('P', n('SPAN', t));
const td = (kids, rowSpan = 1, colSpan = 1) => ({ ...n('TD', ...[kids].flat()), rowSpan, colSpan });
const table = (...rows) => {
    const trs = rows.map(cells => ({ ...n('TR', ...cells), cells }));
    return { ...n('TABLE', n('TBODY', ...trs)), rows: trs };
};
const read = (...kids) => htmlToTabbed({ body: n('BODY', ...kids) });

test('cells with several paragraphs and merged cells stay in one row', () => {
    const t = table([td(p('날짜')), td(p('시간')), td(p('단원')), td(p('학습\n내용'))],
        [td(p('3.2')), td(p('09:00'), 2), td(p('역학'), 2), td([p('속도 소개'), '\n', p('문제\u00a0해결')])],
        [td(p('3.3')), td([p('간섭,'), p('회절'), p('(실험)')])]);
    assert.equal(read(n('STYLE', 'p{}'), t), '날짜\t시간\t단원\t학습 내용\n3.2\t09:00\t역학\t속도 소개 / 문제 해결\n3.3\t\t\t간섭, 회절 (실험)');
});

test('text around the table is kept, and a page without a real table is left to the browser', () => {
    assert.equal(read(p('1학기'), table([td('1'), td('속도')], [td('2'), td('힘')])), '1학기\n1\t속도\n2\t힘');
    assert.equal(read(p('속도'), p('힘')), '');
    assert.equal(read(table([td([p('속도'), p('힘')])])), '');
});

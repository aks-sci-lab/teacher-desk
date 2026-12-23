// 표 열에 안 맞는 글·이름 칸 덮어쓰기 살피기, '셀 영역' 표의 칸 번호 (2026-12-24 2차 점검 B1·B2·B3). 가짜 자료만.
// 엔진 시험은 RHWP_DIR 이 있을 때만.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { heads, misfit, checkColumns, doubtNote, isNumber } from '../web/js/hwp/tablecols.js';
import { fixBoxes, guardBoxes } from '../web/js/hwp/cellboxes.js';
import { docMap, mapText } from '../web/js/hwp/tableplan.js';
import { pageSlots } from '../web/js/hwp/core.js';

const table = (name, grid, from = 1) => {
    const cells = grid.flatMap((r, i) => r.map((text, j) => ({ id: from + i * r.length + j, table: name, row: i, col: j, rowSpan: 1, colSpan: 1, text })));
    return { name, rows: grid.length, cols: grid[0].length, cells };
};
const TODO = table('T1', [['할 일', '담당', '기한'], ['1.', '', ''], ['2.', '', '']]);
const dm = { tables: [TODO], entries: [...TODO.cells, { id: 10, text: '작성자:' }] };
const rows = items => items.map(([id, text, kind = 'blank']) => ({ id, text, said: kind, kind, on: true, cell: dm.entries[id - 1] }));

test('표 머리: 번호 표·빈 표는 열 이름을, 이름|값 양식은 아님', () => {
    assert.deepEqual(heads(TODO), ['할 일', '담당', '기한']);
    assert.deepEqual(heads(table('T', [['안건', '내용', '결정'], ['', '', '']])), ['안건', '내용', '결정']);
    assert.equal(heads(table('T', [['성명', '김가온', '소속', '과학과'], ['연락처', '', '담당', '']])), null);
    assert.equal(heads(table('T', [['항목', '내용'], ['일시', '']])), null);
    assert.ok(['1.', '(2)', '③', '가.'].every(isNumber) && !['1학년', '10.5%', '할 일'].some(isNumber));
});

test('맞는 답은 그대로 켜 둠', () => {
    const r = rows([[4, '1. 실험 소모품 구입 요청'], [5, '정나래'], [6, '12. 23.(수)'], [7, '2. 견적서 제출'], [8, '(확인 필요)'], [9, '12. 30.(수)까지'], [10, '작성자: 박하람']]);
    assert.equal(checkColumns(dm, r, [{ table: 'T1', op: 'write', row: 4, col: 3, text: '2027. 1. 6.' }]), 0);
    assert.ok(r.every(x => x.on));
    for (const v of ['수시', '1월 중', '방학 전까지', '매주 월요일']) assert.equal(misfit(heads(TODO), 2, v), '', v);
    assert.equal(misfit(heads(TODO), 1, '과학과 교사 전원'), '');
});

test('칸이 밀린 줄은 모두 끄고 까닭을 적음, 이름 칸 덮어쓰기도', () => {
    const r = rows([[5, '실험 소모품 구입 요청 접수'], [6, '정나래'], [7, '12. 23.(수)'], [8, '박하람'], [10, '12. 30.(수)']]);
    const ops = [{ table: 'T1', op: 'write', row: 4, col: 3, text: '윤도현' }];
    assert.equal(checkColumns(dm, r, ops), 6);
    assert.ok(r.every(x => !x.on && x.why));
    assert.match(r[0].why, /할 일|날짜가 아닌/);
    assert.match(r[4].why, /작성자:/);
    assert.equal(ops[0].on, false);
    const shown = rows([[10, '12. 30.(수)']]);
    shown[0].kind = 'edit';   // 카드가 '고칠 글'로 바꿔 보여도 AI 가 붙인 종류로 봄
    checkColumns(dm, shown, []);
    assert.ok(!shown[0].on);
    const head = rows([[2, '덮어쓴 글']]);
    checkColumns(dm, head, []);
    assert.match(head[0].why, /머리 칸/);
    const asked = rows([[2, '맡은 사람', 'edit']]);   // 부탁한 고침은 그대로
    checkColumns(dm, asked, []);
    assert.ok(asked[0].on);
});

test('AI 가 자리가 틀렸다고 적었으면 표에 넣을 것을 끔', () => {
    assert.ok(doubtNote('이 답의 id 32~38 배치는 지도와 맞지 않아 사용하지 마세요'));
    assert.ok(doubtNote('표 칸 배치에 문제가 있어 일부만 정확히 대응합니다'));
    assert.ok(!doubtNote('사진 자리는 채우지 않았습니다. 예산은 확인이 필요합니다.'));
    const r = rows([[5, '정나래'], [10, '작성자: 박하람']]);
    checkColumns(dm, r, [], '칸 배치가 맞지 않습니다');
    assert.deepEqual(r.map(x => x.on), [false, true]);
});

test('칸 번호가 1부터면 0부터로, 맞는 것은 그대로', () => {
    const box = ids => JSON.stringify(ids.map(cellIdx => ({ cellIdx, row: 0 })));
    assert.deepEqual(JSON.parse(fixBoxes(box([1, 2, 3, 3]))).map(c => c.cellIdx), [0, 1, 2, 2]);
    assert.equal(fixBoxes(box([0, 1, 2])), box([0, 1, 2]));
    assert.equal(fixBoxes(box([1, 5])), box([1, 5]));
    assert.equal(fixBoxes('[]'), '[]');
});

const dir = process.env.RHWP_DIR;
test("'셀 영역'이 있는 표도 칸 지도를 읽음 (엔진)", { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const make = zone => new Uint8Array(execFileSync('python3', ['-c', `
import io, sys, zipfile
from desk import docwrite
src = zipfile.ZipFile(io.BytesIO(docwrite.hwpx_bytes("할 일 목록\\n\\n| 할 일 | 담당 | 기한 |\\n|---|---|---|\\n| 1. | | |\\n| 2. | | |")))
out = io.BytesIO()
z = zipfile.ZipFile(out, "w")
for n in src.namelist():
    b = src.read(n)
    if n.endswith("section0.xml") and ${zone ? 'True' : 'False'}:
        assert b"<hp:tr>" in b
        b = b.replace(b"<hp:tr>", b'<hp:cellzoneList><hp:cellzone startRowAddr="0" startColAddr="0" endRowAddr="0" endColAddr="1" borderFillIDRef="2"/></hp:cellzoneList><hp:tr>', 1)
    z.writestr(src.getinfo(n), b)
z.close()
sys.stdout.buffer.write(out.getvalue())`]));
    const maps = [false, true].map(zone => {
        const d = new HwpDocument(make(zone));
        const slots = Array.from({ length: d.pageCount() }, (_, p) => pageSlots(d, p)).flat();
        return mapText(docMap(d, slots));
    });
    assert.equal(maps[1], maps[0]);
    assert.match(maps[0], /1\. \(번호만 있음: '할 일' 값을 이 칸에 '1\. …'로\) \| #\d+ \(빈칸: 담당\) \| #\d+ \(빈칸: 기한\)/);
    guardBoxes(guardBoxes(HwpDocument));
    const d = new HwpDocument(make(true));
    for (let p = 0; p < d.getParagraphCount(0); p++) {
        let ids = null;
        try { ids = JSON.parse(d.getTableCellBboxesByPath(0, p, '[{"controlIndex":0,"cellIndex":0,"cellParaIndex":0}]')).map(c => c.cellIdx); } catch { continue; }
        if (ids.length === 9) assert.equal(Math.min(...ids), 0);
    }
});

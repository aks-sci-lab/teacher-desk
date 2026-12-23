// 12-10 가상 교사 점검(정할 것 마): AI 답을 빈 문서에 넣을 때 제목·본문만, 표는 진짜 표 (가짜 답, 엔진 시험은 RHWP_DIR 있을 때만)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { answerToDoc, writeBlocks, writeMany } from '../web/js/hwp/bodyput.js';
import { pageSlots } from '../web/js/hwp/core.js';

const ANSWER = `작년 계획서의 세 주 틀을 그대로 살려, 올해 방학 기간에 맞춰 초안을 썼어요.

# 2026학년도 겨울방학 생활 계획서

## 1. 목적
- **규칙적인** 생활 습관 기르기

| 주 | 할 일 |
|---|---|
| 1주 | 독서 |
| 2주 | 봉사 |

참고: 2025학년도 겨울방학 생활 계획서.hwp
- 학년부 쪽지(12/08)

필요하면 학생 이름 칸도 넣어 드릴게요.`;

test('머리말·참고 줄·맺음말은 빼고 제목·본문·표만', () => {
    const d = answerToDoc(ANSWER);
    assert.equal(d.title, '2026학년도 겨울방학 생활 계획서');
    assert.deepEqual(d.blocks.map(b => b.rows ? 'TABLE' : b.text),
        ['2026학년도 겨울방학 생활 계획서', '', '1. 목적', '• 규칙적인 생활 습관 기르기', '', 'TABLE']);
    assert.deepEqual(d.blocks.at(-1).rows, [['주', '할 일'], ['1주', '독서'], ['2주', '봉사']]);
});

test('제목이 없는 답은 첫 말이 머리말일 때만 뺌', () => {
    assert.equal(answerToDoc('업무 폴더의 활동지를 바탕으로 초안을 만들었어요.\n중화 반응 활동지\n1. 준비물').title, '중화 반응 활동지');
    assert.equal(answerToDoc('학부모 상담 주간 안내\n상담은 12월 15일부터입니다.').title, '학부모 상담 주간 안내');
    assert.equal(answerToDoc('AI 로 만든 초안입니다. 확인하세요.\n본문').blocks.length, 1);
});

test("'결론:' 첫 줄·'요청하신 …입니다'·끝의 '※ … 넣지 않았습니다'·끊김 안내는 문서 밖 (2차 점검 B4·B5)", () => {
    const body = '겨울 과학 캠프 안내\n학부모님께 안내드립니다.\n※ 준비물은 학교에서 제공합니다.';
    const same = d => assert.deepEqual(d.blocks.map(b => b.text), body.split('\n'));
    const a = answerToDoc(`결론: 계획서 그대로 작성했습니다. 다만 신청 기한은 확인이 필요합니다.\n\n${body}\n\n※ 예산은 계획서에 없어 넣지 않았습니다.`);
    same(a);
    assert.equal(a.title, '겨울 과학 캠프 안내');
    assert.deepEqual(a.said, ['계획서 그대로 작성했습니다. 다만 신청 기한은 확인이 필요합니다.', '예산은 계획서에 없어 넣지 않았습니다.']);
    same(answerToDoc(`요청하신 가정통신문입니다.\n${body}`));
    const c = answerToDoc(`${body}\n\n(※ 답변이 길어 출력 한도에서 멈췄습니다. "이어서 써 줘"라고 입력하면 계속 작성합니다.)`);
    same(c);
    assert.ok(c.cut && !a.cut);
});

const dir = process.env.RHWP_DIR;
test('빈 문서에 넣으면 표가 진짜 표 칸으로', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('', title=''))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    const s = pageSlots(doc, 0).find(x => x.kind === 'para');
    writeBlocks(doc, s, answerToDoc(ANSWER).blocks);
    const slots = pageSlots(doc, 0);
    assert.equal(slots[0].text, '2026학년도 겨울방학 생활 계획서');
    assert.deepEqual(slots.filter(x => x.kind === 'cell').map(x => x.text), ['주', '할 일', '1주', '독서', '2주', '봉사']);
    assert.ok(!slots.some(x => /참고|드릴게요|썼어요/.test(x.text)));
});

test('서식 여러 칸에 넣을 때 두 줄 글 뒤 칸이 밀리지 않음 (부장 점검 고-1)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const py = "import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes('가.\\n나.\\n붙임 1부. 끝.', title=''))";
    const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: path.resolve(import.meta.dirname, '..') })));
    const paras = pageSlots(doc, 0).filter(x => x.kind === 'para' && x.text.trim());
    const [a, b, c] = paras.slice(-3);
    writeMany(doc, [{ s: a, text: '가. 목적\n- 교원 역량 강화' }, { s: b, text: '나. 기간' }, { s: c, text: '다. 붙임 1부. 끝.' }]);
    const after = pageSlots(doc, 0).filter(x => x.kind === 'para').map(x => x.text);
    assert.deepEqual(after.slice(-4), ['가. 목적', '- 교원 역량 강화', '나. 기간', '다. 붙임 1부. 끝.']);
});

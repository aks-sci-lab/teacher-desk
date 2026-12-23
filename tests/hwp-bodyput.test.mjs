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
assert.deepEqual(a.edges.map(e => [e.on, e.text.slice(0, 9)]), [[false, '결론: 계획서 그'], [true, '겨울 과학 캠프 '], [true, '※ 준비물은 학교'], [false, '※ 예산은 계획서']]);
    same(answerToDoc(`요청하신 가정통신문입니다.\n${body}`));
    const c = answerToDoc(`${body}\n\n(※ 답변이 길어 출력 한도에서 멈췄습니다. "이어서 써 줘"라고 입력하면 계속 작성합니다.)`);
    same(c);
    assert.ok(c.cut && !a.cut);
});

const LETTER = '**가온 과학탐구대회 안내**\n\n학부모님께 안내드립니다.\n\n**1. 대회 개요**\n- 일시: 12/9(수)\n\n원하시면 신청서를 알려 주세요.';
const ends = s => { const d = answerToDoc(s), t = d.blocks.filter(b => b.text?.trim()); return [d.title, t.at(-1).text]; };

test('제목이 굵은 글씨든 그냥 글이든 그 앞의 AI 말은 빠지고, 끝의 진짜 줄은 남음 (3차 점검 A3)', () => {
    for (const hello of ['계획서 내용 그대로 썼지만, 대회일과 신청 기간은 시상 안내만 유효합니다.', '바뀐 것은 날짜뿐입니다.', '이대로 보내시면 됩니다.', '가정통신문 초안입니다.',
        '네, 아래와 같이 써 봤어요.', '아래는 학부모 안내용 가정통신문입니다.', '가정통신문은 아래와 같습니다.', '가정통신문을 작성했습니다.', '결론: 그대로 썼습니다.']) {
        for (const body of [LETTER, LETTER.replace(/\*\*/g, '')]) for (const bye of ['판단해', '정해', '봐']) {
            assert.deepEqual(ends(`${hello}\n\n${body}\n\n※ 예산은 계획서와 달라 선생님이 ${bye} 주세요.`), ['가온 과학탐구대회 안내', '원하시면 신청서를 알려 주세요.'], hello);
        }
    }
    assert.deepEqual(ends('# 안내\n본문\n\n---\n선생님께: 예산은 정해 주세요.\n- 날짜도'), ['안내', '본문']);
});

test('진짜 첫 줄·끝 줄은 그대로', () => {
    assert.deepEqual(ends('작년 결과를 바탕으로 올해 계획을 수립하였습니다.\n\n1. 목적\n궁금한 점은 확인해 보세요.'), ['작년 결과를 바탕으로 올해 계획을 수립하였습니다.', '궁금한 점은 확인해 보세요.']);
    assert.deepEqual(ends('안녕하십니까. 가온고등학교입니다.\n\n**1. 일정**\n우리 아이는 준비가 되었나요?'), ['안녕하십니까. 가온고등학교입니다.', '우리 아이는 준비가 되었나요?']);
    assert.deepEqual(ends('결론: 실험은 성공하였다.\n근거는 다음과 같다.\n끝'), ['결론: 실험은 성공하였다.', '끝']);
    assert.deepEqual(ends('가온고등학교\n**과학의 날 계획**\n본문이다.\n※ 신청서는 담임 선생님께 제출해 주세요.'), ['가온고등학교', '※ 신청서는 담임 선생님께 제출해 주세요.']);
});

test("'근거:'·'참고:' 줄은 글 가운데면 그대로, 맨 끝 파일 목록만 빼고 뺀 줄은 모두 보임 (4차 점검 2)", () => {
    const texts = s => answerToDoc(s).blocks.map(b => b.text).filter(Boolean);
    const offs = s => answerToDoc(s).edges.filter(e => !e.on).map(e => e.text);
    for (const mid of ['- 근거: 학교 규정 제5조\n- 하나\n- 둘\n- 셋', '**근거**: 과학교육 진흥법', '## 참고 사항\n- 실내화\n- 물통', '참고: 비가 오면 실내에서 합니다.\n- 강당\n- 교실', '출처: 과학관 안내문.pdf']) {
        const src = `# 현장 학습 계획\n${mid}\n마지막 줄`;
        assert.equal(texts(src).length, src.split('\n').length, mid);
        assert.deepEqual(offs(src), []);
    }
    assert.deepEqual(offs('# 계획\n본문\n\n참고: 비가 오면 실내에서 합니다.\n- 강당'), []);
    assert.deepEqual(offs('# 계획\n본문\n\n- 근거: 학교 규정 제5조'), []);
    for (const ref of ['참고: 작년 계획서.hwp\n- 학년부 쪽지(12/08)', '**참고한 파일**:\n- 작년 계획서\n- 예산표', '## 참고\n1. 작년 계획서.hwpx', '- 근거: 연간 계획.pdf', '출처: 과학관 누리집']) {
        assert.deepEqual(texts(`# 계획\n본문\n- 항목\n\n${ref}\n\n더 필요하면 써 드릴게요.`), ['계획', '본문', '• 항목'], ref);
        assert.equal(offs(`# 계획\n본문\n- 항목\n\n${ref}\n\n더 필요하면 써 드릴게요.`).length, ref.split('\n').length + 1, ref);
    }
    assert.deepEqual(offs('AI 로 만든 초안입니다. 확인하세요.\n본문'), ['AI 로 만든 초안입니다. 확인하세요.']);
});

test('카드에서 고른 대로 줄을 되살리거나 더 뺌', () => {
    const src = `이대로 보내시면 됩니다.\n\n${LETTER}`, a = answerToDoc(src);
    const back = new Set(a.off); back.delete(a.edges[0].i);
    assert.equal(answerToDoc(src, back).title, '이대로 보내시면 됩니다.');
    const less = new Set(a.off).add(a.edges.at(-1).i), b = answerToDoc(src, less);
    assert.deepEqual(b.edges.map(e => e.on), [false, true, true, false]);
    assert.equal(b.blocks.at(-1).text, '• 일시: 12/9(수)');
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

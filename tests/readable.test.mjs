// 12-08 받은 자료 읽기 좋게: 세로로 쪼개진 칸 글 합치기, 줄 종류, AI 요약 칸 읽기 (가짜 자료)
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinVertical, lineKind, parseSummary } from '../web/js/readable-parse.js';

test('한 글자씩 쪼개진 줄은 한 낱말로, 한 줄짜리는 그대로', () => {
    assert.deepEqual(joinVertical(['안건', '회', '의', '내', '용', '1. 순회교사 신청']), ['안건', '회의내용', '1. 순회교사 신청']);
    assert.deepEqual(joinVertical(['가', '나다']), ['가', '나다']);
});

test('줄 종류: 번호 제목·글머리·이름표·날짜 줄', () => {
    assert.equal(lineKind('1. 순회교사 신청').k, 'h1');
    assert.equal(lineKind('12. 15.(월) 협의회').k, 'p', '날짜로 시작하는 줄은 제목이 아님');
    assert.equal(lineKind('가. 신청 방법').k, 'h2');
    assert.deepEqual(lineKind('- 일본어 3학점 신청'), { k: 'li', mark: '•', t: '일본어 3학점 신청' });
    assert.equal(lineKind('○ 대상: 2학년').mark, '○');
    assert.equal(lineKind('참석자', '김가온, 이하늘(간사), 박보라').k, 'label');
    assert.equal(lineKind('참석자', '끝').k, 'p', '다음 줄이 더 짧으면 이름표 아님');
    assert.deepEqual(lineKind('과목\t학점').cells, ['과목', '학점']);
});

test('AI 요약(공문): 핵심 한 줄·칸·세부', () => {
    const s = parseSummary('한 줄 요약: 순회교사 신청 안내\n- 해야 할 일: 신청서 제출\n- 날짜·시간·장소: 12월 15일까지\n- 대상·제출 방법: 없음\n세부:\n- 19 초과 과목만 가능\n- 일본어 3학점\n(긴 자료라 2조각으로 나눠 읽고 합친 요약)');
    assert.equal(s.head, '순회교사 신청 안내');
    assert.deepEqual(s.rows.map(r => r.k), ['해야 할 일', '날짜·시간·장소']);
    assert.equal(s.rows[1].due, true);
    assert.deepEqual(s.details, ['19 초과 과목만 가능', '일본어 3학점']);
    assert.match(s.tail, /^\(긴 자료라/);
});

test('AI 요약(쪽지 여섯 줄): 업무 내용이 핵심, 긴급·답장은 표시로, 없음 칸은 뺌', () => {
    const s = parseSummary('보낸 사람: 교무부 김가온\n업무 내용: 시간표 변경 확인\n마감 기한: 오늘 16시\n첨부파일: 없음\n긴급 여부: 긴급\n답장 필요: 예');
    assert.equal(s.head, '시간표 변경 확인');
    assert.equal(s.urgent, true);
    assert.equal(s.reply, true);
    assert.deepEqual(s.rows.map(r => r.k), ['보낸 사람', '마감 기한']);
});

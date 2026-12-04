// 글 속 날짜 강조 자리 (0.6.134): 쿨메신저 답장·전달 머리줄의 날짜는 강조하지 않음 (가짜 이름)
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateRanges } from '../web/js/datemarks.js';

const marked = text => dateRanges(text).map(([a, b]) => text.slice(a, b).trim());

test('보통 날짜·시각은 강조', () => {
    assert.deepEqual(marked('12월 7일(월) 14:00 협의회, 서류는 2026.12.09.(수)까지'), ['12월 7일(월)', '14:00', '2026.12.09.(수)까지']);
});

test('답장 머리줄의 날짜는 빼고 위·아래 글의 날짜는 그대로', () => {
    const text = '12/8(화) 까지 보내 주세요\n\n이하늘님이 보낸글 >> 2026/12/04 16:33:31 (금)\n혹시 12월 9일 협의회 오시나요';
    assert.deepEqual(marked(text), ['12/8(화) 까지', '12월 9일']);
});

test('전달 머리줄도 같음', () => {
    assert.deepEqual(marked('김가온님의 보낸 메시지 전달 >>2026/11/24 09:10:00 (화)'), []);
});

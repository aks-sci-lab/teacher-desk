// 브리핑 정리 규칙: 한 가지 일은 한 칸에만 (0.6.113, 가짜 자료)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAi, mergeAi, arrange, restWord, whenToDate, ddayOf, rowKey, alike, nameWidths } from '../web/js/views/today-merge.js';

const TODAY = '2026-12-04';
const AI = `### 꼭 할 일
- 12/07(월) · 겨울방학 생활지도 자료 제출 [3]
- 12/09(수) · 기말 성적 확인 서명 [1]
- 12/11(금) · 연수 이수증 내기 [6]
### 다가오는 행사·회의
- 12/04(금) 16:40 · 교육과정 편성 협의회 [2]
- 12/08(화) 14:00 · 교원 정보보안 연수
- 12/12(토) · 동아리 발표회 [7]
### 알아 둘 내용
- 12월 급식비 가정통신문 배부 [4]
- 실험실 열쇠 위치 바뀜 [8]`;
const IDS = [11, 12, 13, 14, 15, 16, 17, 18];

const ev = (id, date, text, more = {}) => ({ id, date, end_date: null, time: null, kind: 'event', category: '회의', text, item_id: null, item_title: null, ...more });

function fake() {
    return {
        overdue: [ev(1, '2026-12-02', '학교폭력 예방교육 결과 보고', { kind: 'deadline', item_id: 15 })],
        due_today: [ev(2, TODAY, '행발 입력 마감', { kind: 'deadline', time: '16:00' })],
        today: [ev(3, TODAY, '학년 협의회', { time: '15:30' }), ev(4, TODAY, '교육과정 편성 협의회', { time: '16:40', item_id: 12 }),
                ev(5, TODAY, '진로 체험 주간', { end_date: '2026-12-08', category: '학사' })],
        week_deadlines: [ev(6, '2026-12-07', '겨울방학 생활지도 자료 제출', { kind: 'deadline', item_id: 13 }),
                         ev(7, '2026-12-09', '기말 성적 확인 서명', { kind: 'deadline', item_id: 11 })],
        week_events: [ev(8, '2026-12-08', '교원 정보보안 연수', { time: '14:00', category: '연수' })],
        passes: [{ id: 1, kind: 'early', student_name: '김가온', time_out: '11:20', status: 'issued' },
                 { id: 2, kind: 'out', student_name: '이하늘', time_out: '13:00', time_return: '14:30', status: 'issued' }],
        lessons: [{ p: 1, cls: '2-3', subj: '물리', start: '08:40', end: '09:30' }, { p: 4, cls: '2-5', subj: '물리', start: '11:40', end: '12:30' },
                  { p: 6, cls: '2-3', subj: '물리', start: '14:30', end: '15:20' }],
        new_items: [{ id: 11, title: '[교무부] 기말 성적 확인 안내' }, { id: 14, title: '[행정실] 급식비 안내' }, { id: 13, title: '[학생부] 생활지도 자료' }],
    };
}
const todos = [{ id: 1, text: '겨울방학 생활지도 자료 제출', date: '2026-12-07', item_id: 13, origin: 'item', done: 0 },
               { id: 2, text: '수행평가 채점표 정리', date: null, origin: 'manual', done: 0 }];

test('요약 글을 칸으로 나누고 참고 번호를 자료 번호로', () => {
    const ai = mergeAi([{ text: AI, ids: IDS }], TODAY);
    assert.equal(ai.todo.length, 3);
    assert.deepEqual(ai.todo[0].itemIds, [13]);
    assert.equal(ai.event[0].date, TODAY);
    assert.equal(ai.event[0].time, '16:40');
    assert.equal(ai.event[0].key, rowKey('event', parseAi(AI)[1].rows[0]));
    assert.equal(mergeAi([{ text: '그냥 글', ids: [] }], TODAY), null);
});

test('끝낸 자료의 줄(서버가 알려 준 이름표)은 빠지고, 모두 끝나도 요약은 있는 것으로', () => {
    const all = mergeAi([{ text: AI, ids: IDS }], TODAY);
    const ai = mergeAi([{ text: AI, ids: IDS }], TODAY, [all.todo[0].key]);
    assert.deepEqual(ai.todo.map(r => r.key), all.todo.slice(1).map(r => r.key));
    assert.deepEqual(ai.event, all.event);
    const none = mergeAi([{ text: AI, ids: IDS }], TODAY, [...all.todo, ...all.event, ...all.note].map(r => r.key));
    assert.deepEqual(none, { todo: [], event: [], note: [] });
});

test('같은 일은 한 칸에만: 할 일로 옮긴 자료·일정이 있는 AI 줄과 마감은 빠짐', () => {
    const r = arrange(fake(), todos, mergeAi([{ text: AI, ids: IDS }], TODAY), [], '12:10', TODAY);
    // 할 일: 내 목록 2 + 7일 안 마감(기말 성적) + AI 가 찾은 새 할 일(연수 이수증)
    const up = r.upcoming.map(u => u.type === 'ev' ? u.ev.text : u.ai.text);
    assert.deepEqual(up, ['기말 성적 확인 서명', '연수 이수증 내기']);   // 생활지도 자료는 내 목록에만, AI 줄 '기말 성적'은 마감과 같은 자료라 한 번만
    // 오늘 칸 맨 위: 지난 마감 + 오늘 마감
    assert.deepEqual(r.must.map(m => m.ev.id), [1, 2]);
    // AI 의 오늘 협의회는 같은 자료의 일정이 있으니 시간순에 두 번 들어가지 않음
    assert.equal(r.timeline.filter(x => x.type === 'ai').length, 0);
    assert.equal(r.timeline.filter(x => x.ev?.id === 4).length, 1);
    // 다가오는 일정: 정보보안 연수는 일정 하나만, 동아리 발표회(12/12, D-8)는 '7일 안'을 넘어 빠짐 (12-10 점검 고-12)
    assert.deepEqual(r.later.map(u => u.type === 'ev' ? u.ev.id : u.ai.text), [8]);
    // 받은 자료: 할 일로 옮긴 자료(13)는 빠지고, AI 알아 둘 내용은 그 자료 밑 한 줄로
    assert.deepEqual(r.inbox.map(x => x.item.id), [11, 14]);
    assert.equal(r.inbox[1].line, '12월 급식비 가정통신문 배부');
    assert.equal(r.inbox[0].where, '할 일');
    assert.deepEqual(r.notes.map(n => n.text), ['실험실 열쇠 위치 바뀜']);   // 안 읽은 자료에 없는 것만 따로
});

test('오늘 시간순: 지난 것·지금·다음 수업, 기간 일정은 하루 종일', () => {
    const r = arrange(fake(), [], null, [], '12:10', TODAY);
    assert.deepEqual(r.timeline.map(x => x.at), ['08:40', '11:20', '11:40', '13:00', '14:30', '15:30', '16:40']);
    assert.ok(r.timeline[0].past);
    assert.equal(r.nextLesson.lesson.p, 6);
    assert.equal(r.timeline[r.nowAt].at, '13:00');
    assert.equal(r.allDay[0].ev.id, 5);
    assert.ok(!r.timeline[3].past);   // 아직 복귀 안 한 외출은 지난 것으로 흐리지 않음
    const during = arrange(fake(), [], null, [], '11:50', TODAY);
    assert.equal(during.curLesson.lesson.p, 4);
});

test('숨긴 AI 줄은 세기만 하고 보이지 않음', () => {
    const ai = mergeAi([{ text: AI, ids: IDS }], TODAY);
    const key = ai.todo.find(r => r.text === '연수 이수증 내기').key;
    const r = arrange(fake(), todos, ai, [key], '12:10', TODAY);
    assert.equal(r.hiddenCount, 1);
    assert.ok(!r.upcoming.some(u => u.ai?.key === key));
});

test('날짜 셈', () => {
    assert.deepEqual(whenToDate('1/05(화) 9:00', TODAY), { date: '2027-01-05', time: '09:00' });
    assert.equal(ddayOf('2026-12-05', TODAY).label, '내일');
    assert.equal(ddayOf('2026-12-02', TODAY).label, '지남');
});

// 0.6.132 선생님 "눈에 잘 들어오고 정보를 놓치지 않게"
const AI2 = `### 꼭 할 일
- 12/04(금) · 6교시 창체 안내자료 배부 [1]
- 12/03(목) · 출석부 서명 [1]
- 12/08(화) · 가산점 신청서 제출 [2]
- 책자 폐기 시 세절 [3]
- 부재 시 출입문 잠금 [3]
- 퇴근 시 PC 전원 끄기 [3]
- 이하늘 선생님께 회신 [2]
### 알아 둘 내용
- 전환일은 2027. 3. 1. [4]
- 근무는 주 15~25시간 [4]
- 공제급여 결정 통보 [5]`;

test('오늘까지 할 일은 출처와 상관없이 오늘 칸 한 상자에 (달력 마감·AI·내 할 일)', () => {
    const s = { ...fake(), new_items: [{ id: 31, title: '창체 안내' }, { id: 32, title: '가산점 안내' }] };
    const mine = [{ id: 7, text: '가정통신문 걷기', date: TODAY, origin: 'manual', done: 0 },
                  { id: 8, text: '지난주 회의록', date: '2026-12-01', origin: 'manual', done: 0 },
                  { id: 9, text: '채점표 정리', date: null, origin: 'manual', done: 0 }];
    const r = arrange(s, mine, mergeAi([{ text: AI2, ids: [31, 32, 33, 34, 35] }], TODAY), [], '12:10', TODAY);
    const name = m => (m.type === 'ev' ? m.ev.text : m.type === 'ai' ? m.ai.text : m.todo.text);
    // 지난 것(날짜순) 먼저, 그다음 오늘 것
    assert.deepEqual(r.must.map(name), ['지난주 회의록', '학교폭력 예방교육 결과 보고', '출석부 서명', '행발 입력 마감', '6교시 창체 안내자료 배부', '가정통신문 걷기']);
    assert.deepEqual(r.must.filter(m => m.over).length, 3);
    // 내 목록에는 날짜가 오늘·지난 것을 빼고, 할 일 칸의 마감은 내일 이후만
    assert.deepEqual(r.mine.map(t => t.id), [9]);
    assert.ok(r.soon.every(u => u.date > TODAY));
    assert.ok(r.soon.some(u => u.ai?.text === '가산점 신청서 제출'));
    assert.equal(r.inbox.find(x => x.item.id === 31).where, '오늘');
});

test('같은 자료에서 나온 날짜 없는 AI 할 일이 3개 넘으면 한 묶음 (이름은 자료 제목)', () => {
    const s = { ...fake(), new_items: [], since_visit: { items: [{ id: 33, title: '[정보부] 연말 보안점검 안내' }, { id: 34, title: '시간선택제 전환 안내' }] } };
    const r = arrange(s, [], mergeAi([{ text: AI2, ids: [31, 32, 33, 34, 35] }], TODAY), [], '12:10', TODAY);
    const groups = r.checks.filter(c => c.type === 'group');
    assert.equal(groups.length, 1);
    assert.equal(groups[0].title, '[정보부] 연말 보안점검 안내');
    assert.deepEqual(groups[0].rows.map(x => x.text), ['책자 폐기 시 세절', '부재 시 출입문 잠금', '퇴근 시 PC 전원 끄기']);
    // 두 줄 이하인 자료는 줄 그대로
    assert.deepEqual(r.checks.filter(c => c.type === 'ai').map(c => c.ai.text), ['이하늘 선생님께 회신']);
    // 개수(할 일 칸 숫자)에는 묶음 안 줄도 셈
    assert.equal(r.upcoming.filter(u => !u.date).length, 4);
    // 읽은 자료의 AI 메모는 자료별로 묶음 (제목을 모르는 자료는 첫 줄 글)
    assert.deepEqual(r.noteGroups.map(g => [g.title, g.rows.length]), [['시간선택제 전환 안내', 2], ['공제급여 결정 통보', 1]]);
});

test('12-10 점검: 쪽지를 일정에 넣어도 그 쪽지의 AI 할 일은 남고, 같은 날 비슷한 줄은 하나로', () => {
    const ai = mergeAi([{ text: `### 꼭 할 일
- 12/04(금) · 5교시 교과 선생님께 알리기 [1]
- 12/07(월) · 겨울방학 생활 계획서 학년부 제출 [2]
### 다가오는 행사·회의
- 12/04(금) · 위클래스 상담 [1]`, ids: [21, 22] }], TODAY);
    const s = { ...fake(), today: [ev(9, TODAY, '위클래스 상담', { item_id: 21 })],
        week_deadlines: [ev(10, '2026-12-07', '겨울방학 계획서 제출', { kind: 'deadline' })] };
    const r = arrange(s, [], ai, [], '08:20', TODAY);
    assert.deepEqual(r.must.filter(m => m.type === 'ai').map(m => m.ai.text), ['5교시 교과 선생님께 알리기']);
    assert.equal(r.timeline.filter(x => x.type === 'ai').length, 0);   // 상담 일정은 한 번만
    assert.deepEqual(r.soon.map(u => u.type === 'ev' ? u.ev.text : u.ai.text), ['겨울방학 계획서 제출']);
    assert.ok(alike('겨울방학 계획서 제출', '겨울방학 생활 계획서 학년부 제출'));
    assert.ok(!alike('기말고사 감독', '기말 성적 확인'));
});

test('12-24 검증 B2: 날짜 없는 할 일은 그 자료의 마감을 가리지 않고, 할 일보다 이른 마감도 남는다', () => {
    const s = { ...fake(), overdue: [], due_today: [], week_deadlines: [ev(6, '2026-12-07', '생활지도 자료 제출', { kind: 'deadline', item_id: 13 })] };
    const shown = date => arrange(s, [{ id: 1, text: '옮긴 쪽지', date, item_id: 13, origin: 'item', done: 0 }], null, [], '12:10', TODAY)
        .soon.filter(u => u.type === 'ev').length;
    assert.equal(shown(null), 1);
    assert.equal(shown('2026-12-09'), 1);
    assert.equal(shown('2026-12-07'), 0);   // 같은 날이면 할 일 한 줄만
});

test('쉬는 날 수업은 지금·다음으로 안 나오고 까닭을 말함 (12-25 점검 3)', () => {
    const off = { level: 'off', text: '추석' };
    const l = (p, start, end, note) => ({ p, cls: '2-3', subj: '물리', start, end, note });
    const run = lessons => arrange({ ...fake(), lessons }, [], null, [], '09:00', TODAY);
    const all = [l(1, '08:40', '09:30', off), l(2, '09:40', '10:30', off)];
    assert.equal(run(all).curLesson, undefined);
    assert.equal(run(all).nextLesson, undefined);
    assert.equal(restWord(all), '오늘 수업 없음 · 추석');
    const some = [l(1, '08:40', '09:30', off), l(2, '09:40', '10:30', { level: 'maybe', text: '체육대회' })];
    assert.equal(run(some).nextLesson.lesson.p, 2);
    assert.equal(restWord(some), '오늘 수업 끝');
    assert.equal(restWord([]), '오늘 수업 없음');
});

test('기간으로 적힌 할 일은 끝나는 날이 마감, 일정은 시작하는 날 (12-28 점검 B6)', () => {
    assert.equal(whenToDate('12/7(월)~12/16(수)', TODAY, true).date.slice(5), '12-16');
    assert.equal(whenToDate('12/7(월)~12/16(수)', TODAY).date.slice(5), '12-07');
    assert.equal(whenToDate('12/7(월) 16:30', TODAY, true).time, '16:30');
});

test('오늘 수업 카드 글자: 가장 긴 이름이 폭을 정하고, 두 줄로 나누면 더 좁음 (12-28)', () => {
    const [one, two] = nameWidths(['1-5 통과', '2-4 융합과학 탐구']);
    assert.ok(one > nameWidths(['1-5 통과'])[0], '긴 이름이 있으면 한 줄 폭이 커짐');
    assert.ok(two < one, '띄어쓴 곳에서 두 줄로 나눔');
    assert.deepEqual(nameWidths([' 과학탐구실험']), [5.4, 5.4], '한 낱말은 나누지 않음, 반이 없어 앞이 비어도 됨');
    assert.deepEqual(nameWidths([]), [3, 3], '수업이 없는 날');
});

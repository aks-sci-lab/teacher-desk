// AI 채팅창의 날짜 줄·말풍선 시각 (선생님 2026-12-28 "채팅창에 날짜와 시간도 표시되도록"). 스마트폰 메신저처럼 날이 바뀌는 곳에 한 줄, 말풍선 아래에 시각.
// 저장한 대화는 저장된 때(답이 온 때)만 앎 → 답에만 시각을 붙이고 질문 시각은 지어내지 않음.
import { el, todayIso, nowHm, parseIso } from './ui.js';

// '12월 28일 월요일', 다른 해는 앞에 해를
export function dayLine(iso) {
    const d = parseIso(iso);
    return `${iso.slice(0, 4) === todayIso().slice(0, 4) ? '' : `${d.getFullYear()}년 `}${d.getMonth() + 1}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일`;
}

function dayBefore(log, node, day) {
    const lines = [...log.querySelectorAll('.dock-day')];
    if (lines.length && lines[lines.length - 1].dataset.day === day) return;
    const line = el('div.dock-day', { role: 'separator' }, dayLine(day));
    line.dataset.day = day;
    log.insertBefore(line, node);
}

// log 에 막 붙인 말풍선에 시각을. at: 저장된 때 'YYYY-MM-DD HH:MM:SS', 안 주면 지금, null 이면 시각 없이
export function stamp(log, node, at) {
    if (at === null) return;
    for (const t of log.querySelectorAll('.dock-time')) delete t.dataset.live;
    const [day, hm] = at === undefined ? [todayIso(), nowHm()] : [String(at).slice(0, 10), String(at).slice(11, 16)];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    dayBefore(log, node, day);
    if (!/^\d{2}:\d{2}$/.test(hm)) return;
    const time = el('div.dock-time', hm);
    if (at === undefined) time.dataset.live = '1';
    node.append(time);
}

// 기다리던 답이 다 옴: '답을 만드는 중…' 을 띄운 때가 아니라 답이 온 때로
export function settle(log) {
    for (const t of log.querySelectorAll('.dock-time')) {
        if (!t.dataset.live) continue;
        delete t.dataset.live;
        t.textContent = nowHm();
        dayBefore(log, t.parentNode, todayIso());
    }
}

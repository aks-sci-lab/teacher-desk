// 💬 쪽지 빠른 답 (12-08 사용성 점검 ④, 선생님 '묶음 1 작게 바로'): 폰 문자 앱의 '추천 답장'처럼 답장 칸 위에 칩 몇 개.
// 칩은 서버(desk/quickreply.py)가 고름: 그 쪽지에 마감 날짜가 있으면 '네, 12/11(금)까지 하겠습니다.', 그다음 선생님이 자주 보낸 짧은 답,
// 모자라면 기본 '확인했습니다.' 등. 설정 칸 없음. 누르면 칸에 채우기만 하고 보내기는 선생님이 (쿨메신저 쪽지는 보낸 뒤 못 거둠).
import { api } from '../api.js';
import { el, clear } from '../ui.js';

export const QUICK_DEFAULTS = ['확인했습니다.', '네, 알겠습니다.', '감사합니다.'];

// 칩 한 줄 (처음엔 기본 칩, 서버 답이 오면 바꿈). onPick(글)
export function quickRow(itemId, onPick) {
    const row = el('div.mc-quick', { role: 'group', 'aria-label': '빠른 답' });
    const paint = list => clear(row, list.map(t => el('button.mc-qchip', {
        type: 'button', title: '답장 칸에 채웁니다 (보내기는 Enter 또는 [보내기])', onclick: () => onPick(t) }, t)));
    paint(QUICK_DEFAULTS);
    api.post('/api/messenger/quick', { item_id: itemId })
        .then(r => { if (Array.isArray(r?.replies) && r.replies.length) paint(r.replies); })
        .catch(() => { /* 기본 칩 그대로 */ });
    return row;
}

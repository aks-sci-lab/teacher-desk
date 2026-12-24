// 새 시간표와 안 맞는 수업 교체 보여 주기 (2026-12-24) — 서버 desk/ttswaps.py 의 swap_check {kept, off}
// 시간표를 다시 불러와도 교체 기록은 지워지지 않음. 맞는 것은 그대로 옮겨졌고, 안 맞는 것만 여기서 지울지 고름(그냥 닫으면 모두 남음)
import { api } from './api.js';
import { el, toast, guarded, modal } from './ui.js';

// 시간표를 불러온 뒤 알림에 붙일 말
export const keptText = check => (check?.kept ? ` 적어 둔 교체 ${check.kept}건도 그대로 옮겼어요.` : '');

// onDone: 지운 것이 있을 때 부름
export function askOldSwaps(check, onDone) {
    const off = check?.off || [];
    if (!off.length) return;
    const boxes = off.map(() => el('input', { type: 'checkbox', onchange: () => draw() }));
    const picked = () => off.filter((_, i) => boxes[i].checked);
    const drop = el('button.btn.danger', { type: 'button', onclick: guarded(async () => {
        const list = picked();
        for (const s of list) await api.del(`/api/timetable/swaps/${s.id}`);
        box.close();
        toast(`교체 기록 ${list.length}건을 지웠어요`);
        onDone?.();
    }) });
    const draw = () => {
        const n = picked().length;
        drop.disabled = !n;
        drop.textContent = n ? `고른 ${n}건 지우기` : '고른 것 지우기';
    };
    const box = modal({
        title: `새 시간표와 안 맞는 교체 ${off.length}건`,
        guard: false,
        body: el('div.tt-old-swaps',
            el('p', `${check.kept ? `다른 교체 ${check.kept}건은 그대로 옮겼어요. ` : ''}아래 교체는 시간표에서만 빠지고 기록과 달력 일정은 남아 있어요. 이제 안 하는 교체만 골라 지우세요. 달력 일정도 함께 지워지고 되돌릴 수 없어요.`),
            el('ul.list', off.map((s, i) => el('li', el('label.check', boxes[i], el('span',
                el('b', `${s.from} → ${s.to}`), ` ${s.what} · ${s.names.join(', ')}`,
                el('span.hint', s.why))))))),
        foot: [drop, el('button.btn.primary', { type: 'button', onclick: () => box.close() }, '모두 남겨 두기')],
    });
    draw();
}

// ↩ 되돌리기 기록 하나 (F5, 2026-12-08 '파일 정리 한 곳'): 정리 도우미 아래 '최근 정리 기록'(한꺼번에 옮긴 것만)을
// 정리 기록·자동 정리·삭제(격리)·이름 바꾸기·쪽지 첨부 분류까지 한 목록으로 (서버 desk/tidyhist.py).
// 그 뒤 다시 옮겨진 파일은 '되돌릴 수 없음' 과 까닭을 보여 줌. F3 '🧹 정리' 팝업도 이 칸을 그대로 씀.
// 12-16 선생님 "파일 정리가 저절로 되는데 윈도우에서 정리된 파일을 찾기가 어려워서": 한 파일 줄마다 [폴더에서 보기](윈도우 탐색기가
// 옮겨 간 자리에서 그 파일을 골라 보여 줌), 머리에 [📌 탐색기에서 최근 정리된 파일 보기](업무 폴더 맨 위 바로 가기 폴더, desk/recentlinks.py).
import { api } from '../api.js';
import { el, clear, guarded, toast, whenLabel } from '../ui.js';
import { emit } from '../shell.js';
import { fileIcon } from '../fileicon.js';

const SHOW = 6;
const KIND = { org: '폴더 정리', auto: '자동 정리', attach: '쪽지 첨부' };

const place = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '업무 폴더 맨 위').replace(/\//g, ' › ');

function metaText(e) {
    const f = e.files[0];
    if (e.count === 1 && f) return e.undone ? `원래 자리(${place(f.src)})로 되돌림` : `${place(f.src)} → ${place(f.dst)}`;
    const names = e.files.slice(0, 3).map(x => x.name).join(', ');
    return e.count > 3 ? `${names} 외 ${e.count - 3}개` : names;
}

// onChange: 되돌린 뒤 (정리 도우미 숫자 다시 읽기). 돌려주는 칸의 reload() 로 목록을 읽음 (처음에도 불러야 보임)
export function historyPanel({ onChange } = {}) {
    const box = el('div.card.td-card.td-hist', { hidden: true });
    let items = [];
    let all = false;
    let canOpen = false;
    let recent = { on: false, n: 0 };

    const load = guarded(async () => {
        const r = await api.get('/api/tidy/history');
        items = r.items || [];
        canOpen = !!r.can_open;
        recent = r.recent || { on: false, n: 0 };
        draw();
    });

    const inFolder = path => guarded(async ev => {
        ev.stopPropagation();
        await api.post('/api/tidy/open', { path, select: true });
        toast('윈도우 탐색기에서 이 파일을 골라 두었어요');
    });
    const openRecent = guarded(async () => {
        await api.post('/api/tidy/recent/open', {});
        toast(`윈도우 탐색기로 '${recent.name || '_최근 정리된 파일'}' 폴더를 열었어요`);
    });

    const undo = e => guarded(async ev => {
        ev.currentTarget.disabled = true;
        const r = await api.post('/api/tidy/history/undo', { id: e.id });
        toast(r.skipped
            ? `${r.restored}개를 제자리로 돌렸습니다 (${r.skipped}개는 못 함${r.why ? `: ${r.why}` : ''})`
            : `${r.restored}개를 제자리로 돌렸습니다`);
        emit('tidy-changed', {});   // 폴더 창의 목록·숫자 (12-28)
        if (onChange) onChange();
        else await load();
    });

    const row = e => {
        // F3: 선생님이 직접 옮긴 것(🧹 정리 팝업 끌어 놓기·칩)은 '자동 정리 · 직접 옮김' 이 아니라 '직접 옮김' 하나로
        const label = e.kind === 'group' || e.how === '직접 옮김' ? e.how : `${e.what || KIND[e.kind] || ''} · ${e.how}`;
        const act = e.undone ? el('span.td-old', '되돌림')
            : e.can_undo ? el('button.btn.small', { onclick: undo(e) }, e.undoable < e.count ? `↩ ${e.undoable}개 되돌리기` : '↩ 되돌리기')
            : el('span.td-old', '되돌릴 수 없음');
        // 한 파일이고 지금 옮긴 자리에 있으면(되돌릴 수 있음 = 그 자리에 있음) 윈도우 탐색기에서 바로 찾기
        const dst = e.count === 1 && !e.undone && e.can_undo && e.kind !== 'group' ? e.files[0]?.dst : '';
        const find = canOpen && dst ? el('button.btn.small', { type: 'button', title: '윈도우 탐색기에서 옮겨 간 자리를 열고 이 파일을 골라 보여 줌', onclick: inFolder(dst) }, '폴더에서 보기') : null;
        return el(`div.td-hrow${e.undone ? '.dim' : ''}`,
            e.count === 1 ? fileIcon(e.files[0]?.name || e.title) : el('span.td-hicon', { 'aria-hidden': 'true' }, '🗂'),
            el('div.td-hbody',
                el('div.td-htitle', el('b', e.title), el('span.td-how', label)),
                el('div.fx-meta', `${whenLabel(e.at)} · ${metaText(e)}`),
                e.why && el('div.td-hwhy', e.why)),
            el('div.td-hacts', find, act));
    };

    function draw() {
        box.hidden = !items.length;
        const list = all ? items : items.slice(0, SHOW);
        clear(box,
            el('div.td-hhead', el('h4', '↩ 되돌리기 기록'),
                el('span.muted', '폴더 정리·자동 정리·직접 옮김·삭제·쪽지 첨부 분류를 한곳에 (최근 30일, 많이 옮긴 정리는 1년)'),
                canOpen && recent.on && recent.n ? el('button.btn.small.td-hrecent', { type: 'button', onclick: openRecent,
                    title: `업무 폴더 맨 위 '${recent.name || '_최근 정리된 파일'}' 폴더(최근 7일 저절로 옮긴 파일 ${recent.n}개의 바로 가기)를 윈도우 탐색기로 엶` },
                '📌 탐색기에서 최근 정리된 파일 보기') : null),
            list.map(row),
            items.length > SHOW && el('button.btn.small.td-hmore', { onclick: () => { all = !all; draw(); } },
                all ? '접기' : `기록 ${items.length}개 모두 보기`));
    }

    box.reload = load;   // 처음 읽기도 부르는 쪽이 (정리 도우미는 숫자를 읽은 뒤 한 번)
    return box;
}

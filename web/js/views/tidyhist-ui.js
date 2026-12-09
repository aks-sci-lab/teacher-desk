// ↩ 되돌리기 기록 하나 (F5, 2026-12-08 '파일 정리 한 곳'): 정리 도우미 아래 '최근 정리 기록'(한꺼번에 옮긴 것만)을
// 정리 기록·자동 정리·삭제(격리)·이름 바꾸기·쪽지 첨부 분류까지 한 목록으로 (서버 desk/tidyhist.py).
// 그 뒤 다시 옮겨진 파일은 '되돌릴 수 없음' 과 까닭을 보여 줌. F3 '🧹 정리' 팝업도 이 칸을 그대로 씀.
import { api } from '../api.js';
import { el, clear, guarded, toast, whenLabel } from '../ui.js';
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

    const load = guarded(async () => {
        items = (await api.get('/api/tidy/history')).items || [];
        draw();
    });

    const undo = e => guarded(async ev => {
        ev.currentTarget.disabled = true;
        const r = await api.post('/api/tidy/history/undo', { id: e.id });
        toast(r.skipped
            ? `${r.restored}개를 제자리로 돌렸습니다 (${r.skipped}개는 못 함${r.why ? `: ${r.why}` : ''})`
            : `${r.restored}개를 제자리로 돌렸습니다`);
        if (onChange) onChange();
        else await load();
    });

    const row = e => {
        // F3: 선생님이 직접 옮긴 것(🧹 정리 팝업 끌어 놓기·칩)은 '자동 정리 · 직접 옮김' 이 아니라 '직접 옮김' 하나로
        const label = e.kind === 'group' || e.how === '직접 옮김' ? e.how : `${e.what || KIND[e.kind] || ''} · ${e.how}`;
        const act = e.undone ? el('span.td-old', '되돌림')
            : e.can_undo ? el('button.btn.small', { onclick: undo(e) }, e.undoable < e.count ? `↩ ${e.undoable}개 되돌리기` : '↩ 되돌리기')
            : el('span.td-old', '되돌릴 수 없음');
        return el(`div.td-hrow${e.undone ? '.dim' : ''}`,
            e.count === 1 ? fileIcon(e.files[0]?.name || e.title) : el('span.td-hicon', { 'aria-hidden': 'true' }, '🗂'),
            el('div.td-hbody',
                el('div.td-htitle', el('b', e.title), el('span.td-how', label)),
                el('div.fx-meta', `${whenLabel(e.at)} · ${metaText(e)}`),
                e.why && el('div.td-hwhy', e.why)),
            act);
    };

    function draw() {
        box.hidden = !items.length;
        const list = all ? items : items.slice(0, SHOW);
        clear(box,
            el('div.td-hhead', el('h4', '↩ 되돌리기 기록'),
                el('span.muted', '폴더 정리·자동 정리·직접 옮김·삭제·쪽지 첨부 분류를 한곳에 (최근 30일, 많이 옮긴 정리는 1년)')),
            list.map(row),
            items.length > SHOW && el('button.btn.small.td-hmore', { onclick: () => { all = !all; draw(); } },
                all ? '접기' : `기록 ${items.length}개 모두 보기`));
    }

    box.reload = load;   // 처음 읽기도 부르는 쪽이 (정리 도우미는 숫자를 읽은 뒤 한 번)
    return box;
}

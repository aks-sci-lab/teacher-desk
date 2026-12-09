// 🧩 화면 배치 모드 (0.6.136 shell.js 가 600줄을 넘어 따로 뺌, 동작은 그대로)
import { askText } from './appdialog.js';
import { el, clear, toast } from './ui.js';
import { getLayout, setLayout, applyLayout, DEFAULT_LAYOUT, viewOrderInfo } from './shell.js';

const $ = id => document.getElementById(id);

// 위쪽 메뉴가 폭 안에 다 들어가면 오른쪽 흐림(더 있음 표시)을 끔 (0.6.20 → 0.6.42 위 메뉴)
const menuFits = () => { const t = $('activity-top'); if (t) t.classList.toggle('fits', t.scrollWidth <= t.clientWidth + 1); };
window.addEventListener('resize', menuFits);
setTimeout(menuFits, 0);
new MutationObserver(menuFits).observe($('activity-top'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

// 🧩 화면 배치 모드: 영역마다 번호 표시 + 설정 패널 + "배치 설명 복사"
export function describeLayout(l = getLayout()) {
    return [
        '[업무 데스크 화면 배치]',
        `② 목록 패널: ${l.sidePosition === 'right' ? '오른쪽' : '왼쪽'}, 너비 ${l.sideWidth}px`,
        `⑤ 하단 패널: ${l.bottomVisible ? `보임, 높이 ${l.bottomHeight}px` : '숨김'}`,
        `⑦ AI 채팅: ${l.dockPinned ? '📌 고정(늘 붙어 있음)' : '오른쪽 끝에서 밀려나옴'}, 너비 ${l.dockWidth}px`,
        `① 활동 막대 글자: ${l.labels ? '보임' : '숨김'}`,
        `글자 크기: ${Math.round(l.fontScale * 100)}%, 간격: ${l.compact ? '촘촘하게' : '넉넉하게'}`,
        `메뉴 순서: ${viewOrderInfo(l.viewOrder).map(v => v.label).join(' → ')}`,
        `창 크기: ${window.innerWidth}×${window.innerHeight}`,
        '바라는 점: (여기에 적어 주세요. 예: ④ 작업 영역의 오늘 카드를 2줄로)',
    ].join('\n');
}

export function toggleLayoutMode() {
    const open = document.body.classList.toggle('layout-edit');
    $('layout-panel')?.remove();
    if (!open) return;
    const panel = el('div#layout-panel');
    const render = () => {
        const l = getLayout();
        const viewOrder = viewOrderInfo(l.viewOrder);
        const updateMenuLabel = (id, value) => {
            const menuLabels = { ...(getLayout().menuLabels || {}) };
            const text = value.trim().slice(0, 20);
            if (text) menuLabels[id] = text;
            else delete menuLabels[id];
            setLayout({ menuLabels });
        };
        const seg = (key, options) => el('div.seg', options.map(([v, label]) =>
            el('button', { className: l[key] === v ? 'on' : '', onclick: () => { setLayout({ [key]: v }); render(); } }, label)));
        const fontScaleLabel = el('output', `${Math.round(l.fontScale * 100)}%`);
        const menuRows = viewOrder.map(({ id, defaultLabel }) => {
            const view = { label: defaultLabel };
            return el('div.layout-menu-row',
                el('label', { className: 'layout-menu-name' },
                    el('span', view.label),
                    el('input', {
                        type: 'text', maxlength: 20, value: l.menuLabels?.[id] || '',
                        placeholder: view.label, 'aria-label': `${view.label} 메뉴 이름`,
                        oninput: e => updateMenuLabel(id, e.target.value),
                    })));
        });
        clear(panel,
            el('h3', '화면 배치'),
            el('p.small.muted', '점선 영역의 번호(①~⑥)로 부르면 바꾸고 싶은 곳을 정확히 전달할 수 있습니다. 경계선을 끌어 크기를 조절하세요.'),
            el('div.field', el('span', '② 목록 패널 위치'), seg('sidePosition', [['left', '왼쪽'], ['right', '오른쪽']])),
            el('div.field', el('span', '⑤ 하단 패널(기록)'), seg('bottomVisible', [[true, '보이기'], [false, '숨기기']])),
            el('div.field', el('span', '① 활동 막대 글자'), seg('labels', [[true, '보이기'], [false, '아이콘만']])),
            el('label.field.layout-font', el('span', '글자 크기'), fontScaleLabel,
                el('input', {
                    type: 'range', min: 0.8, max: 1.5, step: 0.05, value: l.fontScale,
                    'aria-label': '글자 크기',
                    oninput: e => {
                        const fontScale = Math.round(Number(e.target.value) * 100) / 100;
                        fontScaleLabel.value = `${Math.round(fontScale * 100)}%`;
                        fontScaleLabel.textContent = fontScaleLabel.value;
                        setLayout({ fontScale });
                    },
                })),
            el('div.field', el('span', '간격'), seg('compact', [[false, '넉넉하게'], [true, '촘촘하게']])),
            el('div.field.layout-menus', el('span', '메뉴 이름과 순서'),
                el('p.small.muted', '메뉴 순서는 왼쪽 메뉴를 같은 묶음 안에서 끌어 바꾸세요. 이름을 비우면 원래대로 돌아옵니다.'),
                ...menuRows),
            el('div.row',
                el('button.btn', { onclick: async () => {
                    const text = describeLayout();
                    try {
                        await navigator.clipboard.writeText(text);
                        toast('배치 설명을 복사했습니다. Claude Code 에게 붙여넣고 바라는 점을 적어 주세요.');
                    } catch (e) {
                        askText({ title: '배치 설명 복사', value: text, copyOnly: true });
                    }
                } }, '배치 설명 복사'),
                el('button.btn', { onclick: () => { applyLayout(DEFAULT_LAYOUT); render(); } }, '처음대로'),
                el('button.btn.primary', { onclick: toggleLayoutMode }, '완료')));
    };
    render();
    document.body.append(panel);
}
document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('layout-edit')) toggleLayoutMode();
});

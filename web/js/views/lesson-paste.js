// 진도표 [차시 넣기] 칸 (desk/lessonpaste.py). 차시가 없으면 화면 가운데, 있으면 작은 창 안에 — lessons.js 가 부름.
// 두 줄부터는 넣기 전에 어떻게 읽었는지 바로 아래에 보여 주고, 표의 단원 칸·내용 칸을 잘못 짐작했으면 거기서 바꾼다.
// 넣은 뒤에는 알림의 [되돌리기] 로 방금 넣은 것을 한꺼번에 뺀다.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded } from '../ui.js';
import { closePopover, replacePopover } from '../popover.js';
import { htmlToTabbed } from './tablepaste.js';

const WAIT = 250;

// c: 과목, draft: 쓰다 만 글, keep(글): 쓰다 만 글 기억, load(): 진도표 다시 그리기
export function pasteBox(c, { draft = '', keep, load }) {
    let cols = null, turn = 0, timer = null;
    const rows0 = 7;
    const view = el('div.lp-pv', { 'aria-live': 'polite' });
    const ta = el('textarea.lp-paste', { rows: rows0, value: draft,
        oninput: () => { keep(ta.value); cols = null; clearTimeout(timer); timer = setTimeout(look, WAIT); },
        placeholder: c.steps.length
            ? '한 줄에 차시 하나. 엑셀·한글 진도 계획표를 그대로 붙여 넣어도 돼요. 맨 아래에 이어서 들어가요.'
            : '진도 계획을 붙여 넣으세요. 한 줄에 차시 하나, 단원은 "# 단원 이름" 이나 "Ⅰ. 단원" 줄로.\n엑셀·한글 진도 계획표를 그대로 붙여 넣어도 돼요.' });

    // 한글·워드 표는 글로만 붙이면 칸이 줄로 흩어지므로, 함께 온 표 모양(HTML)을 탭 글로 바꿔 넣음. 엑셀은 원래 글이 탭이라 그대로
    ta.addEventListener('paste', e => {
        const html = e.clipboardData?.getData('text/html') || '';
        if (!/<table/i.test(html) || /office:excel|google-sheets-html-origin/i.test(html)) return;
        const text = htmlToTabbed(new DOMParser().parseFromString(html, 'text/html'));
        if (!text) return;
        e.preventDefault();
        // Ctrl+Z 가 되게 브라우저의 글 넣기로. 안 되면 직접
        if (!document.execCommand('insertText', false, text)) {
            ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
            ta.dispatchEvent(new Event('input'));
        }
    });

    // 읽은 모습 보여 주기. 한 줄은 보이는 그대로라 안 보여 줌
    async function look() {
        const mine = ++turn, text = ta.value;
        let r = null;
        if (/[\t\n]/.test(text.trim())) {
            try { r = await api.post('/api/lessons/paste', { text, cols }); } catch (e) { r = { error: e.message }; }
        }
        if (mine !== turn || !ta.isConnected) return;
        ta.rows = r ? 3 : rows0;
        clear(view, r && (r.error ? el('p.muted', r.error) : preview(r)));
        if (view.closest('.pop-card')) replacePopover();
    }

    function preview(r) {
        const pick = (label, key, none) => el('label', label, el('select', { 'aria-label': `${label}으로 쓸 칸`,
            onchange: e => { cols = { unit: r.unit, body: r.body, [key]: e.target.value === '' ? null : Number(e.target.value) }; look(); } },
            none && el('option', { value: '', selected: r[key] == null }, '없음'),
            r.cols.map(x => el('option', { value: x.i, selected: r[key] === x.i }, x.name))));
        let prev = null;
        return [
            el('div.lp-pv-cols', el('b', r.rows.length ? `이렇게 넣어요 · 차시 ${r.rows.length}개` : '차시로 읽을 줄이 없어요'),
                r.cols.length > 0 && [pick('단원 칸', 'unit', true), pick('내용 칸', 'body', false)]),
            r.rows.length > 0 && el('div.lp-pv-rows', { tabIndex: 0 }, el('table', el('tbody', r.rows.map((x, i) => {
                const same = x.unit === prev;
                prev = x.unit;
                return el('tr', el('td', c.steps.length + i + 1), el('td', same ? '' : x.unit), el('td', x.title || el('span.muted', '(내용 없음)')));
            })))),
        ];
    }

    const go = guarded(async () => {
        if (!ta.value.trim()) return ta.focus();
        const { ids } = await api.post(`/api/lessons/courses/${c.id}/steps`, { text: ta.value, cols });
        const text = ta.value;
        keep('');
        closePopover();
        toast(`차시 ${ids.length}개를 넣었어요`, 'info', 10000, { action: { label: '되돌리기', onClick: guarded(async () => {
            await api.post(`/api/lessons/courses/${c.id}/unpaste`, { ids });
            keep(text);   // 다시 고쳐 넣을 수 있게 붙인 글은 남김
            load();
        }) } });
        load();
    });
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
    if (draft) timer = setTimeout(look, 0);
    return el('div.lp-addbox', ta, view, el('button.btn.primary', { type: 'button', onclick: go, title: 'Ctrl+Enter' }, icon('plus'), '차시 넣기'));
}

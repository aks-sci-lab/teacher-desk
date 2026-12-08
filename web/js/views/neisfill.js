// ✍ 나이스 입력 (시험 단계 · 0.6.81 진단·연습 모드):
// 확장 프로그램이 보낸 나이스(또는 가짜 연습 화면)의 입력 칸 구조(값 없음)에 값을 정해
// [🧪 연습 (위치만 확인)](값 안 바꿈) 또는 [나이스에 채우기]를 실행. 저장·제출 단추는 절대 누르지 않음.
import { api } from '../api.js';
import { helperPage } from '../desk-link.js';
import { el, clear, guarded, toast, askConfirm } from '../ui.js';
import { registerView, openTab } from '../shell.js';

let selected = null;                 // 고른 양식 id
const drafts = {};                   // 양식별로 입력 중인 값 (화면을 다시 그려도 남게)
const STATUS = { pending: '확장 프로그램이 가져가기를 기다리는 중', taken: '화면에서 확인을 기다리는 중', done: '완료', failed: '실패/취소' };

function fieldInput(f, values) {
    const v = values[f.key] ?? '';
    const set = val => { values[f.key] = val; };
    if (f.type === 'select') {
        return el('select', { onchange: e => set(e.target.value) },
            el('option', { value: '' }, '(그대로 둠)'),
            f.options.map(o => el('option', { value: o, selected: o === v }, o)));
    }
    if (f.type === 'checkbox' || f.type === 'radio') {
        return el('select', { onchange: e => set(e.target.value) },
            [['', '(그대로 둠)'], ['선택', '선택'], ['해제', '해제']].map(([val, l]) => el('option', { value: val, selected: val === v }, l)));
    }
    if (f.type === 'textarea' || f.type === 'editable') {
        return el('textarea', { rows: 3, value: v, oninput: e => set(e.target.value) });
    }
    return el('input', { type: f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text', value: v, oninput: e => set(e.target.value) });
}

function jobLine(j) {
    const r = j.result;
    const isDry = !!(j.dry_run || r?.dry_run);
    const doneTxt = r ? (isDry ? ` · ${r.filled}칸 위치 확인 (값 안 바꿈)` : ` · ${r.filled}칸 채움`) : '';
    const statusLabel = j.status === 'done' ? (isDry ? '위치 확인됨' : '채움') : (STATUS[j.status] || j.status);
    return el('li',
        el('span.ttl', isDry ? '[연습] ' : '', `${j.created_at.slice(5)} · ${j.title} · ${j.entries.length}칸`),
        el('span.meta',
            el('b', { style: `color: var(${j.status === 'done' ? '--ok' : j.status === 'failed' ? '--danger' : '--warn'})` }, statusLabel),
            doneTxt,
            r && r.missing.length ? ` · 못 찾음: ${r.missing.join(', ')}` : '',
            r && r.error ? ` · ${r.error}` : ''));
}

function renderNeis(pane, tab) {
    guarded(async () => {
        const st = await api.get('/api/neis-fill');
        clear(pane);
        const form = st.forms.find(f => f.id === selected) || st.forms[0];
        selected = form?.id || null;
        const busy = st.jobs.some(j => j.status === 'pending' || j.status === 'taken');
        if (busy) setTimeout(() => { if (tab.pane.isConnected) tab.rerender(); }, 3000);   // 결과가 오면 바로 보이게
        pane.append(...[
            el('div.row', { style: 'align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 6px' },
                el('h1', { style: 'margin: 0' }, '나이스 입력'),
                el('button.btn.primary', {
                    type: 'button',
                    onclick: () => window.open(helperPage('/neis-practice.html'), '_blank'),   // 확장 프로그램은 이 PC 주소의 연습 화면만 읽음(웹 화면이어도)
                }, '🧪 가짜 나이스 연습 화면 열기')),
            el('p.sub', '시험 단계 · 먼저 가짜 연습 화면이나 [🧪 연습 (위치만 확인)]으로 안전하게 확인한 뒤 사용하세요. 저장·제출 단추는 절대 누르지 않으니 나이스에서 확인하고 직접 저장하세요.'),
            el('section.card', { style: 'padding: 12px 16px; margin-bottom: 12px' },
                el('h3', { style: 'margin: 0 0 6px' }, '안전 테스트 4단계'),
                el('ol.small', { style: 'margin: 0; padding-left: 1.3em; line-height: 1.65' },
                    el('li', '확장 프로그램(0.3.2 이상)을 브라우저에서 새로고침하고, 위 [🧪 가짜 나이스 연습 화면 열기]를 누릅니다.'),
                    el('li', '연습 화면(또는 실제 나이스 화면)에서 확장 프로그램 아이콘 → [입력 칸 구조 보내기 (값 없음)]을 누릅니다.'),
                    el('li', '여기로 돌아와 값을 넣은 뒤 먼저 [🧪 연습 (위치만 확인)]으로 초록 점선 위치가 맞는지 확인합니다(값은 바뀌지 않음).'),
                    el('li', '실제 나이스 화면 구조를 분석할 때는 확장 프로그램 팝업 → [나이스 구조 진단 복사 (개인정보 없음)]을 눌러 전달해 주세요.'))),
            st.forms.length > 0 && el('div.row', { style: 'flex-wrap: wrap; gap: 6px; margin-bottom: 12px' },
                st.forms.map(f => el('button', { className: `btn small${f.id === selected ? ' primary' : ''}`, onclick: () => { selected = f.id; tab.rerender(); } },
                    `${f.practice ? '🧪 ' : ''}${f.title} (${f.fields.length}칸)`))),
            form && formBox(form, tab),
            st.jobs.length > 0 && el('section.card', { style: 'padding: 12px 16px; margin-top: 16px' },
                el('h3', '최근 실행 기록'), el('ul.list.compact', st.jobs.slice(0, 8).map(jobLine))),
        ].filter(Boolean));
    })();
}

function formBox(form, tab) {
    const values = drafts[form.id] || (drafts[form.id] = {});
    const send = dryRun => guarded(async () => {
        const v = {};
        for (const [k, val] of Object.entries(values)) {
            if (val === '' || val == null) continue;
            v[k] = val === '선택' ? true : val === '해제' ? false : val;
        }
        await api.post('/api/neis-fill/jobs', { form_id: form.id, values: v, dry_run: !!dryRun });
        toast(dryRun
            ? '연습(위치 확인) 요청을 보냈습니다. 대상 화면에서 확인 창이 뜨면 [확인]을 누르세요 (값은 바뀌지 않음 · 바로 하려면 Alt+Shift+F)'
            : '채우기 요청을 보냈습니다. 대상 화면에 확인 창이 뜨면 [확인]을 누르세요 (30초 안쪽, 바로 하려면 Alt+Shift+F)', 'info', 8000);
        tab.rerender();
    });
    return el('section.card', { style: 'padding: 12px 16px' },
        el('div.row', el('h3', { style: 'margin: 0' }, form.practice ? `🧪 ${form.title} (연습)` : form.title), el('span.spacer'),
            el('span.small.muted', `${form.host}${form.frame_path} · 구조 받은 때 ${form.captured_at}`),
            el('button.btn.small.danger', { onclick: guarded(async () => {
                if (!(await askConfirm('이 양식을 지울까요? (화면에서 구조를 다시 보내면 다시 생깁니다)', { title: '양식 지우기', ok: '지우기', danger: true }))) return;
                await api.del(`/api/neis-fill/forms/${form.id}`);
                selected = null;
                tab.rerender();
            }) }, '양식 지우기')),
        el('p.small.muted', '비워 둔 칸은 그대로 둡니다. 먼저 [🧪 연습 (위치만 확인)]으로 초록 점선 위치를 확인한 뒤 [나이스에 채우기]를 쓰면 안전합니다.'),
        el('table.tbl', el('tbody', form.fields.map(f => el('tr',
            el('th', { style: 'width: 34%' }, f.label, el('div.small.muted', { style: 'font-weight: 400; word-break: break-all' }, `${f.type} · ${f.key}`)),
            el('td', fieldInput(f, values)))))),
        el('div.row', { style: 'margin-top: 12px; gap: 8px; flex-wrap: wrap' },
            el('button.btn.primary', { type: 'button', onclick: send(true) }, '🧪 연습 (위치만 확인)'),
            el('button.btn', { type: 'button', onclick: send(false) }, '나이스에 채우기'),
            el('button.btn', { type: 'button', onclick: () => { drafts[form.id] = {}; tab.rerender(); } }, '값 비우기')));
}

export function openNeisFill() {
    openTab({ id: 'neis-fill', title: '나이스 입력', menu: true, wide: true, refresh: true, render: renderNeis });
}

registerView({ id: 'neis-fill', icon: '✍', label: '나이스 입력', dev: true, noSide: true, renderSide() {}, open: openNeisFill });

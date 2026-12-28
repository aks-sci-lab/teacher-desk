// 미제출 명단 창 (선생님 2026-12-28 "자기평가서와 수행평가 미제출자 명단을 반별로 뽑을 수 있도록, 제출 안함과 아예 작성 안함 내용도 표시되도록").
// 평가 브리핑 위 한 줄 [미제출 명단](이 학기 평가를 골라 봄)과 평가 화면 ② 진행의 [미제출 명단](그 평가, 보던 반) 이 같은 창을 씀.
// 반 칩·상태 칩으로 고른 것만 보이고, 보이는 그대로 [복사][엑셀로 저장][인쇄]. 자료는 GET /api/evalmissing (desk/evalmissing.py).
// 따로 만든 자기 평가서 웹페이지(공통 QR, 학번·이름)로 받은 답도 평가 고르기 아래쪽 묶음에서 고름(GET /api/evalmissing/web, desk/evalmissingweb.py).
// 학생 이름은 이 PC 화면·인쇄·파일에만.
import { api } from '../api.js';
import { el, clear, toast, guarded, modal, download, errorState, loadingState, dayLabel, todayIso, nowHm } from '../ui.js';
import { csvBlob } from '../csv.js';

export const STATE = {
    unsent: { label: '제출 안 함', hint: '쓴 글은 있는데 [제출]을 누르지 않음' },
    blank: { label: '작성 안 함', hint: '들어오지 않았거나 한 글자도 안 씀' },
    paper: { label: '답안 없음', hint: '종이로 본 평가: 결시했거나 답안지가 없음' },
};
const ORDER = Object.keys(STATE);
const whoText = s => `${s.no ? `${s.no}번 ` : ''}${s.name}`;

// 고른 반·상태만 남긴 반 목록. cls 가 비면 모든 반, state 가 비면 모든 상태
export function pickRows(data, { cls = '', state = '' } = {}) {
    return data.classes.filter(c => !cls || c.cls === cls)
        .map(c => ({ ...c, students: c.students.filter(s => !state || s.state === state) }));
}

// 반 한 줄 설명
export function classLine(c) {
    if (c.state === 'draft') return '아직 학생에게 열지 않았어요';
    if (c.state === 'grading') return '채점을 마치면 답안지가 없는 학생도 보여요';
    return `${c.total}명 중 ${c.sent}명 냄${c.state === 'open' ? ' · 지금 받는 중' : ''}`;
}

// 반에 알릴 글(복사): 반마다 한 묶음
export function copyText(title, classes, at, notes = true) {
    return classes.filter(c => c.students.length).map(c => [`[${c.cls}] ${title} 안 낸 학생 ${c.students.length}명 (${at} 기준)`,
        ...ORDER.map(k => [k, c.students.filter(s => s.state === k)]).filter(([, l]) => l.length)
            .map(([k, l]) => `- ${STATE[k].label} ${l.length}명: ${l.map(s => whoText(s) + (notes && s.note ? `(${s.note})` : '')).join(', ')}`)].join('\n')).join('\n\n');
}

export function tableRows(title, classes, notes = true) {
    return [['평가', '반', '번호', '이름', '상태', ...(notes ? ['비고'] : [])],
        ...classes.flatMap(c => c.students.map(s => [title, c.cls, s.no ?? '', s.name, STATE[s.state].label, ...(notes ? [s.note] : [])]))];
}

function printSheet(title, classes, at, notes) {
    const area = document.getElementById('print-area');
    clear(area, el('div.em-print', classes.filter(c => c.students.length).map(c => el('section',
        el('h2', `${c.cls} 미제출 명단`),
        el('p', `${title} · ${classLine(c)} · 안 낸 학생 ${c.students.length}명 · ${at} 기준`),
        el('table', el('thead', el('tr', ['번호', '이름', '상태', notes ? '비고' : null].filter(Boolean).map(h => el('th', h)))),
            el('tbody', c.students.map(s => el('tr', el('td', String(s.no ?? '')), el('td', s.name), el('td', STATE[s.state].label), notes ? el('td', s.note) : null))))))));
    window.print();
}

// 자기 평가서 웹페이지 서식 → 고를 줄
export const webEval = f => ({ web: f.id, label: `${f.title}${f.day ? ` · ${dayLabel(f.day, false)}` : ''}${f.status === 'open' ? '' : ' (마감)'}` });

// evals: [{ label, draft } 또는 { label, area }] — 웹페이지로 받은 자기 평가서는 창이 스스로 더함. pick: 처음 볼 차례, cls: 처음 볼 반, onDone: 답을 새로 받았으면 닫을 때 부름
export function openMissing({ evals: given = [], pick = 0, cls = '', onDone = null }) {
    const evals = [...given];
    const st = { i: pick, cls, state: '', notes: true, data: null, at: '', busy: false, got: false, warn: '', webErr: '', webBusy: true, seq: 0 };
    const bar = el('div.em-bar');
    const body = el('div.em-body');
    const foot = el('span.foot-left');
    const shown = () => pickRows(st.data, st);
    const any = () => !!st.data && shown().some(c => c.students.length);
    const act = (label, fn, primary = false) => el(`button.btn${primary ? '.primary' : ''}`, { type: 'button', disabled: true, onclick: guarded(async () => fn()) }, label);
    const acts = [
        act('복사', async () => { await navigator.clipboard.writeText(copyText(st.data.title, shown(), st.at, st.notes)); toast('명단을 복사했어요. 붙여 넣으면 돼요.'); }),
        act('엑셀로 저장', () => download(csvBlob(tableRows(st.data.title, shown(), st.notes)),
            `${`${st.data.title}_${st.cls ? `${st.cls}_` : ''}미제출 명단`.replace(/[\\/:*?"<>|]/g, '_')}.csv`)),
        act('인쇄', () => printSheet(st.data.title, shown(), st.at, st.notes), true),
    ];
    const notes = el('input', { type: 'checkbox', checked: true, 'data-autosave': '', onchange: () => { st.notes = notes.checked; paint(); } });
    clear(foot, el('label.row.small', { title: '끄면 비고(결시 등)를 빼고 복사·저장·인쇄해요' }, notes, '비고도 넣기'));
    modal({ title: '미제출 명단', wide: true, body: el('div.modal-pad.em', bar, body), foot: [foot, ...acts], onClose: () => { if (st.got) onDone?.(); } });

    async function load() {
        const seq = ++st.seq, ev = evals[st.i];
        const url = ev.web ? `/api/evalmissing/web?form=${ev.web}` : `/api/evalmissing?${ev.draft ? `draft=${ev.draft}` : `area=${ev.area}`}`;
        const set = data => {
            st.data = data;
            st.at = `${dayLabel(todayIso(), false)} ${nowHm()}`;   // 종이·쪽지로 나가므로 '오늘' 대신 날짜로
            if (st.cls && !data.classes.some(c => c.cls === st.cls)) st.cls = '';
        };
        st.data = null;
        st.warn = '';
        st.state = '';
        st.busy = true;
        paint();
        try {   // 먼저 이 PC 에 있는 기록으로 보이고, 이어서 클라우드에서 새로 받아 다시 그림
            const first = await api.get(url);
            if (seq !== st.seq) return;
            set(first);
            if (first.kind === 'tablet') {
                paint();
                const r = await api.get(`${url}&fresh=1`);
                if (seq !== st.seq) return;
                set(r);
                st.got = st.got || r.fresh;
                const bad = r.classes.filter(c => c.failed).map(c => c.cls);
                if (!r.fresh) st.warn = '평가 클라우드에 연결되어 있지 않아, 이 PC 에 마지막으로 받아 둔 기록으로 보여요.';
                else if (bad.length) st.warn = `${bad.join('·')}은 새로 받지 못해, 이 PC 에 마지막으로 받아 둔 기록으로 보여요.`;
            }
        } catch (e) {
            if (seq !== st.seq) return;
            if (st.data) st.warn = '새로 받지 못해, 이 PC 에 마지막으로 받아 둔 기록으로 보여요.';
            else { st.busy = false; paint(e.message || String(e)); return; }
        }
        st.busy = false;
        paint();
    }

    // 웹페이지로 받은 자기 평가서 목록: 창을 먼저 띄우고 뒤에 붙임(데스크 평가가 없으면 그 첫 줄을 바로 봄)
    async function loadWeb() {
        try { evals.push(...(await api.get('/api/evalmissing/web')).forms.map(webEval)); } catch (e) { st.webErr = `웹페이지로 받은 자기 평가서 목록은 불러오지 못했어요: ${e.message || e}`; }
        st.webBusy = false;
        if (!given.length && evals.length) load();
        else paint(st.error);
    }
    function picker() {
        const opt = (x, i) => el('option', { value: String(i), selected: i === st.i }, x.label);
        const n = given.length;
        return el('select', { ariaLabel: '평가 고르기', onchange: e => { st.i = Number(e.target.value); st.cls = ''; load(); } },
            evals.slice(0, n).map(opt), evals.length > n ? el('optgroup', { label: '웹페이지로 받은 자기 평가서' }, evals.slice(n).map((x, i) => opt(x, n + i))) : null);
    }

    const chip = (label, on, onclick, title = '') => el(`button.chip${on ? '.on' : ''}`, { type: 'button', ariaPressed: String(on), title, onclick }, label);
    function paint(error = '') {
        st.error = error;
        const d = st.data;
        const web = st.webErr ? el('p.small.wb-warn-line', st.webErr) : null;
        if (!evals.length) {
            clear(bar);
            clear(body, st.webBusy ? loadingState('평가 찾는 중…') : web || el('p.muted', '아직 학생에게 받은 평가나 자기 평가서가 없어요.'));
            return;
        }
        const all = d ? pickRows(d, { cls: st.cls }).flatMap(c => c.students) : [];
        clear(bar,
            evals.length > 1 ? picker() : el('b', evals[st.i].label),
            el('span.small.muted', !d ? '' : st.busy ? '새 답을 받는 중…' : `${st.at} 기준`),
            d && d.kind !== 'paper' ? el('button.btn.small', { type: 'button', disabled: st.busy, title: '학생 답을 클라우드에서 새로 받아 명단을 다시 만들어요', onclick: load }, '지금 다시 받아 오기') : null,
            d && d.classes.length > 1 ? el('div.em-chips', chip(`모든 반 ${d.classes.reduce((n, c) => n + c.students.length, 0)}`, !st.cls, () => { st.cls = ''; paint(); }),
                d.classes.map(c => chip(`${c.cls} ${c.state === 'draft' ? '–' : c.students.length}`, st.cls === c.cls, () => { st.cls = c.cls; paint(); }))) : null,
            d && d.kind !== 'paper' && d.classes.length ? el('div.em-chips', chip(`모두 ${all.length}`, !st.state, () => { st.state = ''; paint(); }),
                ['unsent', 'blank'].map(k => chip(`${STATE[k].label} ${all.filter(s => s.state === k).length}`, st.state === k, () => { st.state = k; paint(); }, STATE[k].hint))) : null);
        acts.forEach(b => { b.disabled = !any() || st.busy; });
        if (error) { clear(body, web, errorState(error, load)); return; }
        if (!d) { clear(body, loadingState('명단 불러오는 중…')); return; }
        if (!d.classes.length) { clear(body, web, el('p.muted', '아직 학생에게 올리거나 채점한 반이 없어요.')); return; }
        clear(body, web, st.warn ? el('p.small.wb-warn-line', st.warn) : null,
            d.kind === 'web' ? el('p.small.muted', '학생이 [저장하고 다음]을 누른 글까지 보여요. 끝까지 저장한 학생만 낸 것으로 세요.') : null,
            shown().map(section),
            d.odd?.length && !st.cls ? el('p.small.wb-warn-line', `이 자기 평가서 대상이 아닌 반의 답 ${d.odd.length}개: ${d.odd.join(', ')}`) : null);
    }
    function section(c) {
        const none = c.state !== 'draft' && !c.students.length;
        return el('section.em-cls',
            el('div.em-head', el('b', c.cls), el('span.small.muted', classLine(c))),
            c.roster ? null : el('p.small.wb-warn-line', '이 반 명렬이 없어 들어오지 않은 학생은 알 수 없어요. 학교 전체 명렬에 이 반을 넣어 주세요.'),
            none ? el('p.small.muted', st.state ? '이 상태인 학생이 없어요.' : c.roster && c.state !== 'grading' ? '모두 냈어요.' : '') : null,
            ORDER.map(k => [k, c.students.filter(s => s.state === k)]).filter(([, l]) => l.length).map(([k, l]) => el('div.em-row', { dataset: { st: k } },
                el('span.em-k', { title: STATE[k].hint }, `${STATE[k].label} ${l.length}`),
                el('div.em-names', l.map(s => el('span.em-name', el('small', s.no ? String(s.no) : ''), s.name, s.note ? el('small.em-note', s.note) : null))))),
            c.odd.length ? el('p.small.wb-warn-line', `누구인지 확인할 답 ${c.odd.length}개: ${c.odd.join(', ')}`) : null);
    }
    if (evals.length) load(); else paint();
    loadWeb();
}

// 평가 화면 ② 진행의 단추: 지금 평가, 지금 보는 반부터
export function missingButton(wb) {
    const cur = (wb.cur.classes || []).find(c => c.current) || {};
    return el('button.btn', { type: 'button', title: '아직 안 낸 학생을 반별로 — 제출 안 함·작성 안 함으로 나눠 보고 인쇄',
        onclick: () => openMissing({ evals: [{ label: wb.cur.title || '평가', draft: wb.cur.id }], cls: cur.key || cur.name || '' }) }, '미제출 명단');
}

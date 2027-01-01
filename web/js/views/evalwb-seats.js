// 수행평가 ③ 열기·④ 응시의 명렬·자리표 (0.6.158, D4).
// ③: 명렬 넣기 팝업(엑셀 붙여넣기·우리 반 명단) → 학생마다 인증코드 짝, 코드 쪽지 인쇄(이름·코드·QR), 📽 큰 QR(교실 화면).
// ④: 자리표 — 학생 카드마다 입장·쓰는 중·제출, 진행, AI 질문 수, '확인할 것'(참고 표시, 감점 근거 아님).
//     카드를 누르면 팝업 [기기 바꾸기][제출 다시 열기][질문 +2], 위쪽 줄 [⏱ 시간 늘리기][■ 마감][질문 더 주기(모두)]·답 받은 때(반 칩을 누르면 새로 받음, evalwb-pull.js)[📊 엑셀로 받기].
// 학생 이름은 이 PC 에만(desk.db) — 클라우드·쪽지 QR 에는 인증코드만 들어감. 서버는 desk/api/evalseats.py.
import { pullLine } from './evalwb-pull.js';
import { missingButton } from './evalmissing.js';
import { api } from '../api.js';
import { el, clear, toast, guarded, modal, download, askConfirm } from '../ui.js';
import { csvBlob } from '../csv.js';
import { qrDataUrl } from './passes.js';
import { openWholeRoster } from './roster.js';
import { openSettings } from '../lazyviews.js';
import { until as untilText, utcMs } from './evalwb-period.js';

const REFRESH_MS = 30000;   // 열려 있는 동안 자리표를 저절로 새로 고치는 간격(서버는 20초보다 자주 클라우드를 읽지 않음)
const LABEL = { new: '입장 전', in: '입장', writing: '쓰는 중', submitted: '제출' };
// 낸 뒤에 조금 고치고 [다시 제출]을 안 누른 학생: 학생 화면은 '제출했어요'이므로 여기서도 낸 것으로(점검 19)
const stLabel = x => (x.submitted_at && x.status !== 'submitted' ? '제출(고치는 중)' : LABEL[x.status] || x.status);
const ST = { open: '열림', closed: '닫힘', gone: '클라우드에서 지움' };
export const qrUrl = (url, code) => `${url}&c=${encodeURIComponent(code)}`;

// ---------------------------------------------------------------- ③ 명렬·쪽지
// 자리표를 새로 읽으면(30초마다) 이 카드도 같이 바뀌게 wb.paintRoster 를 둠(점검 20·72: 반 칩을 다시 눌러야 바뀌었음). 달라진 것이 있을 때만 다시 그림
export function rosterCard(wb) {
    let node = rosterBox(wb);
    const mark = () => JSON.stringify([wb.cur.seats.map(s => [s.code, s.label, s.status]), (wb.cur.class_roster || []).map(b => b.status)]);
    wb.paintRoster = m => {
        if (!node.isConnected) return;
        const was = mark();
        if (m.seats) wb.cur.seats = m.seats;
        if (m.class_roster) wb.cur.class_roster = m.class_roster;
        if (mark() === was) return;
        const next = rosterBox(wb);
        node.replaceWith(next);
        node = next;
    };
    return node;
}

function rosterBox(wb) {
    if (wb.cur.sheet?.mode === 'self') return commonCard(wb);
    const seats = wb.cur.seats;
    const url = wb.cur.cloud_eval.url;
    const named = seats.filter(s => s.label).length;
    return el('div.wb-card-box',
        el('div.wb-st', el('h3', `학생 ${named || seats.length}명`), el('span.small.muted', named ? '명렬에서 이름을 붙임' : '학교 전체 명렬에 이 반이 없어요')),
        el('div.row',
            el('button.btn.primary', { type: 'button', title: '학교 전체 명렬을 올리거나 바꾸면 아직 아무도 안 들어온 반을 다시 채워요', onclick: () => openWholeRoster({ onSaved: () => refill(wb) }) }, '📋 전체 명렬'),
            el('button.btn', { type: 'button', title: '학생마다 이름·인증코드·QR 이 든 쪽지(한 쪽에 12장)', onclick: guarded(() => printSlips(wb.cur.title, seats, url)) }, '🖨 코드 쪽지 인쇄'),
            el('button.btn', { type: 'button', title: '교실 화면에 크게 띄우기', onclick: guarded(() => bigQr(url)) }, '📽 큰 QR'),
            el('button.btn.small', { type: 'button', title: '전체 명렬에 없는 반(선택 과목 반 등)만 직접 붙여 넣기', onclick: () => openRoster(wb) }, '이 반만 따로 넣기')),
        el('p.small.muted', '반 학생은 학교 전체 명렬에서 저절로 읽어 와요. 이름은 이 PC 에만 있고 클라우드에는 올라가지 않아요.'),
        el('div.wb-codes', seats.map(s => el('span.wb-code', { dataset: { st: s.status }, title: s.entered ? '입장함' : '아직 입장 안 함' },
            s.label ? el('small', s.label) : null, s.code))));
}

// 설문(공통 QR, 2026-12-16 선생님 "일련번호 없애고 큐알코드 하나만으로 하고 자신의 이름과 학번을 입력하도록"):
// 인증코드·쪽지 없이 QR 하나. 들어온 학생은 답 새로 받기·자리표 새로 고침 때 학교 전체 명렬과 맞춰 이름이 붙음(이 PC 에서만).
function commonCard(wb) {
    const url = wb.cur.common_url || wb.cur.cloud_eval.url;   // 모든 반이 같은 QR·주소(학번으로 반을 정함)
    const cur = (wb.cur.classes || []).find(c => c.current) || {};
    const seats = wb.cur.seats;
    const board = wb.cur.class_roster || [];   // 전체 명렬에서 바로 읽은 이 반 학생(2026-12-16 "설문에서도 학급 명렬 바로 불러오는 기능")
    const came = board.filter(b => b.status !== 'none').length, sent = board.filter(b => b.status === 'submitted').length;
    const reload = guarded(async () => {   // 클라우드에서 들어온 학생을 새로 읽고 명렬과 다시 맞춤
        if (!board.length) { openWholeRoster({ onSaved: () => wb.reload() }); return; }
        await api.get(`/api/evalwb/${wb.cur.id}/seatmap`).catch(() => null);
        await wb.reload();
        toast('학급 명렬을 새로 불러왔어요.');
    });
    const odd = seats.filter(s => /\((명렬에 없음|이름이 명렬과 달라요)\)| 반( \(다시 들어옴\))?$/.test(s.label || '')).length;
    const qr = el('img.wb-qr', { alt: '설문 들어가기 QR', width: 132, height: 132 });
    qrDataUrl(url).then(src => { if (src) qr.src = src; else qr.replaceWith(el('p.small.muted', 'QR 을 만들지 못했어요(인터넷 확인).')); });
    return el('div.wb-card-box',
        el('div.wb-st', el('h3', '모든 반 같은 QR 하나'),
            el('span.small.muted', board.length ? `${cur.name || '이 반'} 명렬 ${board.length}명 · 들어옴 ${came} · 제출 ${sent}` : `${seats.length}명 들어옴 · 학교 전체 명렬에 이 반이 없어요`)),
        el('div.row',
            qr,
            el('div.wb-qrtext',
                el('p.small', '어느 반이든 이 QR 하나만 보여 주면 돼요. 학생이 자기 학번(5자리)과 이름을 쓰면 학번으로 자기 반에 저절로 들어가요. 인증코드·쪽지는 없어요.'),
                el('p.small.muted', '클라우드에는 학번과 이름 지문만 가요(이름 자체는 안 감). 이름은 이 PC 에서 학교 전체 명렬과 맞춰 붙여요.'),
                wb.cur.rules_ok === false ? el('p.small.wb-warn-line', '평가 클라우드 규칙이 예전 판이라 학생 화면에 아직 인증코드 칸이 떠요. 규칙을 새 판(v4)으로 다시 게시한 뒤 위 [⟳ 고친 문항 다시 올리기]를 눌러 주세요. ',
                    el('button.btn.small', { type: 'button', onclick: () => openSettings('evalcloud') }, '⚙ 규칙 다시 게시하러 가기')) : null,
                odd ? el('p.small.wb-warn-line', `확인할 학생 ${odd}명: 명렬에 없거나 이름이 다르거나 다른 반이에요(아래 표에 표시).`) : null,
                el('div.row',
                    el('button.btn.primary', { type: 'button', title: '교실 화면에 크게 띄우기', onclick: guarded(() => bigQr(url, true)) }, '📽 큰 QR'),
                    el('button.btn', { type: 'button', title: '모든 반이 같은 주소예요', onclick: guarded(async () => { await navigator.clipboard.writeText(url); toast('학생 주소를 복사했어요. 모든 반이 같은 주소예요.'); }) }, '🔗 주소 복사'),
                    el('button.btn', { type: 'button', title: '교실에 붙이거나 나눠 줄 QR 한 장', onclick: guarded(() => printQr(wb.cur.title, url)) }, '🖨 QR 인쇄'),
                    el('button.btn', { type: 'button', title: '학교 전체 명렬에서 이 반 학생을 바로 불러와 들어왔는지 보여 줘요', onclick: reload }, '📋 학급 명렬 불러오기'),
                    el('button.btn.small', { type: 'button', title: '이름 맞춰 보기에 쓰는 학교 전체 명렬 올리기·바꾸기', onclick: () => openWholeRoster({ onSaved: () => wb.reload() }) }, '전체 명렬')))),
        board.length ? el('div.wb-codes', board.map(b => el('span.wb-code', { dataset: { st: b.status === 'none' ? 'new' : b.status }, title: LABEL[b.status] || '아직 안 들어옴' },
            el('small', `${b.no ?? ''}번`), b.name))) : null);
}

async function printQr(title, url) {
    const area = document.getElementById('print-area');
    clear(area);
    const src = await qrDataUrl(url);
    area.append(el('div.ev-bigqr', el('h2', title), src ? el('img', { src, alt: '' }) : null,
        el('p', 'QR 을 찍고 자기 학번(5자리)과 이름을 써요'), el('p.ev-bigqr-url', url)));
    await Promise.all([...area.querySelectorAll('img')].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
    window.print();
}

// 전체 명렬을 바꾼 뒤 이 평가의 반들을 다시 채움(아무도 안 들어온 반만)
async function refill(wb) {
    try {
        const r = await api.post(`/api/evalwb/${wb.cur.id}/classes`, { action: 'refill' });
        if (r.filled) toast(`${r.filled}개 반을 새 명렬로 채웠어요.`);
    } catch (e) { toast(e.message || '반을 다시 채우지 못했어요.', 'warn'); }
    await wb.reload();
}

function openRoster(wb) {
    const ta = el('textarea.wb-roster', { rows: 12, placeholder: '엑셀에서 번호·이름 두 칸을 복사해 붙여 넣어요\n예)\n1\t김가온\n2\t이하늘' });
    const save = guarded(async body => {
        const r = await api.post(`/api/evalwb/${wb.cur.id}/roster`, body);
        if (r.ask) { askWhose(r, picks => save({ ...body, picks: { ...body.picks, ...picks } })); return; }   // 누구 답인지 몰라 아직 아무것도 안 바뀜
        m.close();
        toast(body.clear ? '명렬 짝을 지웠어요. 인증코드는 그대로예요.'
            : `명렬 ${r.named}명과 인증코드를 짝지었어요.${r.gone ? ` 새 명렬에 없는 학생 ${r.gone}명의 답은 지우지 않고 자리표 끝에 남겨 두었어요.` : ''}`, 'info', r.gone ? 8000 : 4000);
        await wb.reload();
    });
    const came = wb.cur.seats.filter(s => s.entered || s.status !== 'new').length;
    const m = modal({ title: '👥 명렬 넣기', body: el('div.wb-form',
        el('p.small', '한 줄에 한 명씩 "번호 이름". 엑셀·나이스에서 복사해 그대로 붙여 넣으면 돼요. 자리가 모자라면 인증코드를 더 만들어요.'),
        ta,
        el('p.hint', '이름이 같으면 번호가 바뀌어도 원래 인증코드와 답이 그대로 따라가요. 누구 답인지 알 수 없을 때만 물어봐요.'),
        el('div.wb-foot',
            el('button.btn', { type: 'button', title: '채점 앱에 올린 학년 명렬·우리 반 명단에서 이 반 학생', onclick: () => save({ desk: true }) }, '📋 데스크 명렬로'),
            el('button.btn', { type: 'button', onclick: () => save({ class: true }) }, '🏫 우리 반 명단 그대로'),
            el('button.btn.ghost', { type: 'button', onclick: async () => { if (await askConfirm({ title: '명렬 지우기', message: `명렬 짝(번호·이름)을 모두 지울까요? 인증코드는 그대로예요.${came ? `\n이미 들어온 학생이 ${came}명 있어요. 지우면 그 답이 누구 것인지 알 수 없게 돼요.` : ''}`, ok: '명렬 지우기', danger: true })) save({ clear: true }); } }, '명렬 지우기'),
            el('span.grow'),
            el('button.btn.primary', { type: 'button', onclick: () => { if (ta.value.trim()) save({ text: ta.value }); else ta.focus(); } }, '짝 짓기'))) });
    ta.focus();
}

// 이미 들어온 학생의 답이 새 명렬의 누구 것인지 고르기(2026-12-24, 답이 다른 학생에게 붙던 고장). r = { ask, rows }, done({코드: 줄 번째|null})
function askWhose(r, done) {
    const picks = r.ask.map(a => ({ a, sel: el('select', { ariaLabel: `${a.label || a.code} 의 새 이름` },
        el('option', { value: '' }, '골라 주세요'),
        el('option', { value: 'gone' }, '명렬에 없는 학생 (답은 남겨 둠)'),
        r.rows.map(x => el('option', { value: String(x.i) }, x.label))) }));
    const go = () => {
        const empty = picks.find(p => !p.sel.value);
        if (empty) { empty.sel.focus(); toast('아직 고르지 않은 학생이 있어요.', 'warn'); return; }
        const used = picks.map(p => p.sel.value).filter(v => v !== 'gone');
        if (new Set(used).size < used.length) { toast('같은 학생을 두 번 골랐어요.', 'warn'); return; }
        m.close();
        done(Object.fromEntries(picks.map(p => [p.a.code, p.sel.value === 'gone' ? null : Number(p.sel.value)])));
    };
    const m = modal({ title: '누구의 답인가요?', body: el('div.wb-form',
        el('p.small', '이미 들어온 학생인데 새 명렬에서 누구인지 알 수 없어요. 고르기 전에는 아무것도 바뀌지 않아요.'),
        picks.map(({ a, sel }) => el('label',
            el('span', el('b', a.label || `이름 없음 (${a.code})`), ` · ${LABEL[a.status] || a.status}${a.same ? ' · 같은 이름이 둘 이상이에요' : ''}`), sel,
            a.text ? el('span.hint', `쓴 답: ${a.text}`) : null)),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: go }, '이대로 짝 짓기'))) });
}

// 코드 쪽지: 한 장에 일련번호·이름·인증코드·QR(평가 주소 + 코드 — 찍으면 코드가 채워진 입장 화면)
export async function printSlips(title, seats, url) {
    const area = document.getElementById('print-area');
    clear(area);
    const qrs = await Promise.all(seats.map(s => qrDataUrl(qrUrl(url, s.code))));
    if (qrs.some(q => !q)) toast('QR 을 만들지 못해 코드만 인쇄해요(인터넷 확인).', 'warn');
    area.append(el('div.ev-slips', seats.map((s, i) => el('div.ev-slip',
        el('div.ev-slip-head', el('b', s.label || (s.serial ? `${s.serial}번` : '이름: ________')), el('span', title)),
        el('div.ev-slip-body',
            qrs[i] ? el('img', { src: qrs[i], alt: '' }) : null,
            el('div', el('small', '인증코드'), el('strong', s.code), el('small', 'QR 을 찍거나 주소에 들어가 코드를 써요'))),
        el('div.ev-slip-url', url)))));
    await Promise.all([...area.querySelectorAll('img')].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
    window.print();
}

async function bigQr(url, common = false) {
    const src = await qrDataUrl(url);
    modal({ title: '📽 평가 들어가기', wide: true, body: el('div.ev-bigqr',
        src ? el('img', { src, alt: '평가 주소 QR' }) : el('p', 'QR 을 만들지 못했어요(인터넷 확인).'),
        el('p.ev-bigqr-url', url),
        el('p.small.muted', common ? '찍은 뒤 자기 학번(5자리)과 이름을 써요.' : '찍은 뒤 쪽지의 인증코드를 써요. 쪽지 QR 을 찍으면 코드가 미리 채워져요.')) });
}

// ---------------------------------------------------------------- ④ 자리표
// 학생이 낸 사진·그림: 작게 나란히, 누르면 크게(팝업). 그림은 이 PC 서버가 그때그때 줌
function figRow(id, code, a) {
    if (!a.figs?.length) return null;
    const row = el('span.ev-figs');
    a.figs.forEach(async (key, i) => {
        const name = `${a.item} ${a.figs.length > 1 ? `${i + 1}/${a.figs.length}` : ''}`.trim();
        const img = el('img', { alt: name });
        const b = el('button.ev-fig', { type: 'button', title: '크게 보기', ariaLabel: `${name} 크게 보기`, disabled: true,
            onclick: () => modal({ title: name, wide: true, body: el('div.ev-figbig', el('img', { src: img.src, alt: name })) }) }, img);
        row.append(b);
        try {
            const res = await api.get(`/api/evalwb/${id}/seatfig?code=${encodeURIComponent(code)}&key=${encodeURIComponent(key)}`);
            img.src = URL.createObjectURL(await res.blob());
            b.disabled = false;
        } catch (e) { b.replaceWith(el('small', { title: e.message || String(e) }, '그림을 불러오지 못했어요')); }
    });
    return row;
}

export function seatBoard(wb, take = null) {   // take: [📥 채점으로 넘기기](evalwb-take.js, 개발자 모드)
    const id = wb.cur.id;
    const root = el('div.ev-board');
    let data = null, timer = 0;
    const call = guarded(async (path, body, msg) => {
        data = await api.post(`/api/evalwb/${id}/${path}`, body);
        if (msg) toast(msg);
        // 마감·시간 늘리기는 위쪽(반 칩·열기 단추·학생 AI 줄)도 바뀌므로 진행 화면을 통째로 새로 그림
        if (path === 'class' && ['close', 'extend'].includes(body.action)) { await wb.reload(); return; }
        paint();
    });
    // 답 새로 받기: 자리표를 그리면 뒤에서 받고, 반 칩을 누르면 다시 (evalwb-pull.js). 칸은 한 번 만들어 paint 마다 다시 붙임
    const gone = wb.cur.cloud_eval?.status === 'gone';   // 클라우드에서 지운 평가: 받은 답 보기만(고치는 단추·새로 받기 없음)
    const pullNode = gone ? null : pullLine(wb.cur.eval_id, wb.cur.cloud_eval?.pulled_at, async () => {
        const r = await api.post(`/api/evalwb/${id}/class`, { action: 'pull' });
        data = r;
        paint();
        return r.pulled;
    });
    async function load(refresh = true) {
        try { data = await api.get(`/api/evalwb/${id}/seatmap${refresh ? '' : '?refresh=0'}`); } catch (e) { if (!data) throw e; return; }
        paint();
    }
    function tick() {
        clearTimeout(timer);
        if (!root.isConnected) return;   // 다른 단계·화면으로 가면 멈춤
        timer = setTimeout(async () => {
            if (root.isConnected && document.visibilityState === 'visible' && data?.status === 'open') await load().catch(() => {});
            tick();
        }, REFRESH_MS);
    }
    function paint() {
        const s = data.seats;
        wb.paintRoster?.(data);
        const n = k => s.filter(x => x.status === k).length;
        // 12-10 점검 고-4: 위쪽 반 칩의 '열림 · 제출 수'도 자리표를 새로 고칠 때 같이
        const chip = document.querySelector('.wb-class[aria-pressed="true"] span');
        if (chip) chip.textContent = `${data.status !== 'open' && wb.cur.cloud_eval?.opens_at ? '예약' : ST[data.status] || '준비'} · ${n('submitted')}/${s.length}`;
        const until = data.status === 'open' && data.closes_at ? ` · ${untilText(utcMs(data.closes_at))} 마감` : '';
        const ai = data.ai || {};
        clear(root,
            el('div.wb-card-box.ev-top',
                el('div.wb-st',
                    el('span.ecl-st', { dataset: { st: data.status } }, ST[data.status] || '준비 중'),
                    el('span.ev-count', `입장 ${s.filter(x => x.entered).length}/${s.length} · 쓰는 중 ${n('writing')} · 제출 ${n('submitted')}${until}`),
                    data.has_ai && !gone ? el('span.ev-aiq', { title: '학생 AI 질문 중 데스크 AI 가 아직 답하지 않은 수' },
                        `🤖 AI 대기 ${ai.waiting || 0}${ai.busy ? ` · 답하는 중 ${ai.busy}` : ''}`) : null),
                el('div.row',
                    gone ? null : el('button.btn', { type: 'button', onclick: () => askExtend(min => call('class', { action: 'extend', minutes: min }, `${min}분 늘렸어요.`)) }, '⏱ 시간 늘리기'),
                    data.status === 'open' ? el('button.btn', { type: 'button', onclick: async () => { if (await askConfirm({ title: '지금 마감', message: '학생은 더 쓸 수 없어요. 다시 쓰게 하려면 [⏱ 시간 늘리기]로 이 반을 먼저 열어 주세요.', ok: '마감하기' })) call('class', { action: 'close' }, '마감했어요.'); } }, '■ 마감') : null,
                    data.has_ai && !gone ? el('button.btn', { type: 'button', onclick: () => askMore('모두에게 AI 질문 더 주기', k => call('class', { action: 'more', k }, `모두에게 질문을 ${k}번 더 줬어요. 학생이 [🔄 질문 더 받았으면] 단추를 누르면 늘어나요.`)) }, '🤖 질문 더 주기(모두)') : null,
                    el('span.grow'),
                    gone ? null : el('button.btn', { type: 'button', title: '자리표를 지금 새로 고침', onclick: guarded(() => load()) }, '⟳'),
                    pullNode,
                    missingButton(wb),
                    ...csvButtons(id, wb.cur, wb.cur.title), take)),
            el('div.ev-seats', s.map(x => seatCard(x, data))),
            el('p.hint', (gone ? '카드를 누르면 그 학생이 쓴 답을 볼 수 있어요.' : '카드를 누르면 기기 바꾸기·제출 다시 열기·질문 더 주기.') + ' ⚑ 확인할 것은 참고 표시일 뿐 감점 근거가 아니에요.' +
                (data.status === 'open' ? ' 열려 있는 동안 30초마다 저절로 새로 고쳐요.' : '')));
        tick();
    }
    function seatCard(x) {
        const pct = x.total ? Math.round(x.done / x.total * 100) : 0;
        return el('button.ev-seat', { type: 'button', dataset: { st: x.status, in: x.entered ? '1' : '' }, onclick: () => seatPopup(x) },
            el('div.ev-seat-head', el('b', x.label || x.code), x.checks.length ? el('span.ev-flag', { title: `확인할 것(참고, 감점 근거 아님)\n${x.checks.join('\n')}` }, '⚑') : null),
            el('div.ev-seat-st', stLabel(x), x.total ? ` · ${x.done}/${x.total}` : ''),
            el('div.ev-bar', el('i', { style: `width:${pct}%` })),
            data.has_ai ? el('div.ev-seat-ai', { dataset: { out: x.asked >= x.limit ? '1' : '' } }, `🤖 ${x.asked}/${x.limit}`) : null,
            x.label ? el('small.ev-seat-code', x.code) : null);
    }
    function seatPopup(x) {
        const act = (action, extra, msg) => guarded(async () => { m.close(); await call('seat', { action, code: x.code, ...extra }, msg); })();
        const logBox = el('div.ev-logs', el('p.small.muted', '물은 것·쓴 답을 불러오는 중…'));
        const m = modal({ title: x.label || `인증코드 ${x.code}`, body: el('div.ev-pop',
            el('p', `인증코드 ${x.code} · ${stLabel(x)}${x.total ? ` · ${x.done}/${x.total}칸` : ''}${x.submitted_at ? ` · 제출 ${x.submitted_at.slice(11, 16)}` : ''}`),
            data.has_ai ? el('p', `🤖 AI 질문 ${x.asked}/${x.limit}번${x.extra ? ` (더 준 것 ${x.extra}번)` : ''}${x.rejected ? ` · 받지 않은 질문 ${x.rejected}개` : ''}`) : null,
            x.checks.length ? el('p.ev-checks', el('b', '⚑ 확인할 것 '), x.checks.join(' · '), el('small', ' — 참고 표시예요. 감점 근거가 아니에요.')) : null,
            gone ? null : el('div.ev-pop-acts',
                el('button.btn', { type: 'button', disabled: !x.entered, onclick: () => act('release', {}, '자리를 비웠어요. 새 기기에서 같은 코드로 들어오면 이어 써요.') },
                    '📱 기기 바꾸기', el('small', '태블릿이 꺼졌거나 바꿀 때')),
                el('button.btn', { type: 'button', disabled: x.status !== 'submitted', onclick: () => act('reopen', {}, '제출을 다시 열었어요. 학생에게 화면을 새로 고치라고 말해 주세요.') },
                    '↩ 제출 다시 열기', el('small', '실수로 낸 학생이 다시 쓰게')),
                data.has_ai ? el('button.btn', { type: 'button', onclick: () => act('more', { k: 2 }, '질문을 2번 더 줬어요. 학생이 [🔄 질문 더 받았으면] 단추를 누르면 늘어나요.') },
                    '🤖 질문 +2', el('small', '이 학생에게만')) : null),
            logBox) });
        loadLog(x.code, logBox);
    }
    // 12-10 가상 교사 정-사: 그 학생이 AI 에 물은 것·AI 답과 받아 온 답 (이 PC 안에서만)
    async function loadLog(code, box) {
        try {
            const r = await api.get(`/api/evalwb/${id}/seatlog?code=${encodeURIComponent(code)}`);
            clear(box,
                data.has_ai ? el('div.ev-log', el('b', `🤖 AI 에 물은 것 ${r.questions.filter(q => q.q).length}개`),
                    r.questions.length ? r.questions.map(q => el('div.ev-log-q', { dataset: { rej: q.q ? '' : '1' } }, el('p', el('small', `${q.q ? `Q${q.q}` : q.rej ? `받지 않음(${q.rej})` : '답 못 함'}${q.back ? ' · 횟수 안 셈' : ''} · ${q.item}`), ` ${q.text}`),
                        el('p.ev-log-a', q.answer || (q.st === 'failed' ? '(답 못 함)' : '(답 기다리는 중)'))))
                        : el('p.small.muted', '아직 물은 것이 없어요.')) : null,
                el('div.ev-log', el('b', '쓴 답'), r.answers.length ? r.answers.map(a => el('p', el('small', a.item), ` ${a.text}`, figRow(id, code, a)))
                    : el('p.small.muted', gone ? '받아 둔 답이 없어요.' : '받아 온 답이 없어요. 반 칩을 누르면 새로 받아 와요.')));
        } catch (e) { clear(box, el('p.small.muted', e.message || String(e))); }
    }
    load(true).catch(e => clear(root, el('div.wb-card-box', el('h3', '자리표를 불러오지 못했어요'), el('p.small', e.message || String(e)))));
    root.append(el('p.small.muted', '자리표를 불러오는 중…'));
    return root;
}

function askExtend(run) {
    const m = modal({ title: '⏱ 시간 늘리기', body: el('div.ev-pop',
        el('p.small', '지금 마감 시각에서 늘려요. 이미 닫았으면 지금부터 다시 열어요.'),
        el('div.row', [5, 10, 30, 60].map(min => el('button.btn.primary', { type: 'button', onclick: () => { m.close(); run(min); } }, `+${min}분`)))) });
}

function askMore(title, run) {
    const m = modal({ title, body: el('div.ev-pop',
        el('p.small', '이미 쓴 질문은 그대로이고, 남은 횟수만 늘어나요.'),
        el('div.row', [1, 2, 3, 5].map(k => el('button.btn.primary', { type: 'button', onclick: () => { m.close(); run(k); } }, `+${k}번`)))) });
}

// 엑셀로 받기: 받아 온 답을 CSV(엑셀이 한글을 바로 읽게 BOM)로. 답은 받아 온 것만(반 칩을 누르면 새로 받음).
// 반이 둘 이상이면 [📊 이 반 엑셀] + [📊 모든 반 엑셀](선생님 2026-12-16 "반별 내보내기 말고 전체 내보내기도")
export function csvButtons(id, d, title) {
    const many = (d.classes || []).length > 1;
    return [
        el('button.btn', { type: 'button', title: '받아 온 답을 학생마다 한 줄로(엑셀에서 열림)', onclick: guarded(() => saveCsv(id, title)) }, many ? '📊 이 반 엑셀' : '📊 엑셀로 받기'),
        many ? el('button.btn', { type: 'button', title: '모든 반 답을 엑셀 파일 하나로 — 맨 앞 \'전체\' 시트(반 열 포함) + 반마다 시트. 열린 반은 답을 먼저 받아 와요', onclick: guarded(() => saveAllXlsx(id, d.title)) }, '📊 모든 반 엑셀') : null,
    ];
}

export async function saveAllXlsx(id, title) {
    toast('모든 반 답을 받아 와서 엑셀로 만드는 중…', 'info', 3000);
    const res = await api.get(`/api/evalwb/${id}/answers-all`);
    download(new Blob([await res.arrayBuffer()], { type: res.headers.get('Content-Type') || 'application/octet-stream' }),
        `${(title || '평가').replace(/[\\/:*?"<>|]/g, '_')}_모든 반 답.xlsx`);
    const failed = Number(res.headers.get('X-Pull-Failed') || 0);
    toast(failed ? `반 ${failed}개는 클라우드에서 답을 받아 오지 못해 이 PC 에 있던 답으로 넣었어요.` : `${res.headers.get('X-Classes')}개 반 · 학생 ${res.headers.get('X-Students')}명을 엑셀 하나로 받았어요.`, failed ? 'warn' : 'info');
}

export async function saveCsv(id, title) {
    const t = await api.get(`/api/evalwb/${id}/answers`);
    download(csvBlob([t.heads, ...t.rows]), `${(title || t.title || '수행평가').replace(/[\\/:*?"<>|]/g, '_')}_답.csv`);
    if (!t.pulled_at) toast('아직 받아 온 답이 없어요. 위 반 칩을 눌러 새로 받아 주세요.', 'warn');
}

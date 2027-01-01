// 수행평가 '진행' 단계(V1, 예전 ③ 열기 · ④ 응시를 한 화면에) (0.6.144, D3): 평가 올리기(인증코드 자리 만들기) → 학생에게 열기/닫기 → 답 받아 오기.
// 동작은 서버(desk/api/evalwb.py 의 publish, desk/api/evalcloud.py 의 open·close). 명렬·QR 쪽지·자리표는 evalwb-seats.js(D4).
import { api } from '../api.js';
import { el, toast, guarded, modal } from '../ui.js';
import { openSettings } from '../lazyviews.js';   // 설정 화면은 처음 열 때 받음 (12-11)
import { checkSheet } from './evalwb-sheet.js';
import { aiStatusLine } from './evalwb-studentai.js';
import { rosterCard, seatBoard } from './evalwb-seats.js';
import { classChips, classPicker, liveInfo, liveConfirm } from './evalwb-classes.js';
import { openConnectPopup } from './evalcloud.js';
import { askPeriod, periodTarget, periodText, until, when } from './evalwb-period.js';

const aiState = () => api.get('/api/evalcloud/studentai');

const STATUS = { draft: '준비 중 (학생은 아직 못 들어와요)', open: '열림', closed: '닫힘' };
const copy = guarded(async (text, msg) => { await navigator.clipboard.writeText(text); toast(msg); });

// 연결은 이 화면 위 팝업에서(설정 화면으로 옮겨 가면 평가로 돌아오는 길이 없었음, 12-16 시뮬레이션). 연결되면 작업대를 다시 그림
function needCloud(wb) {
    return el('div.wb-card-box',
        el('h3', '평가 클라우드에 한 번 연결해 주세요'),
        el('p.small', '학생 태블릿으로 평가를 보내고 답을 받아 오는 길이에요. 선생님 계정을 한 번만 연결하면 돼요.'),
        el('div.row',
            el('button.btn.primary', { type: 'button', onclick: () => openConnectPopup(() => wb.reload()) }, '☁ 평가 클라우드 연결하기'),
            el('button.btn', { type: 'button', title: '학생 태블릿 평가 설정 창 열기(올린 평가 목록도 거기에)', onclick: () => openSettings('evalcloud') }, '⚙ 설정에서 열기')));
}

// picker: 처음 올릴 때 반 고르기(classPicker — 여럿 골라도 되고 비워도 됨, 2026-12-16)
// common: 설문 — 인증코드 없이 공통 QR 하나, 학생이 학번·이름을 써서 들어감(학생 수 칸 없음, 2026-12-16)
function askCount(title, def, run, picker = null, common = false) {
    const n = el('input', { type: 'number', min: 1, max: 120, value: def, style: 'width: 6em' });
    const m = modal({ title, wide: !!picker, body: el('div.wb-form',
        picker ? el('p.hint', common ? '반을 고르면 학생이 쓴 학번으로 자기 반에 저절로 들어가요. QR 은 하나만 보여 주면 돼요.' : '반을 여럿 고르면 반마다 인증코드·명렬·답이 따로 생겨요(문항은 같이 써요). 안 골라도 올릴 수 있어요.') : null,
        picker?.node,
        common ? null : el('label', el('span', picker ? '반마다 학생 수(인증코드 개수)' : '학생 수(인증코드 개수)'), n),
        el('p.hint', common ? '학생은 공통 QR 을 찍고 자기 학번·이름을 써요. 이름은 학교 전체 명렬과 이 PC 에서만 맞춰 봐요.' : '인증코드는 학생 한 명에 하나예요. 모자라면 나중에 더 만들 수 있어요.'),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: guarded(async () => { m.close(); await run(common ? 0 : Number(n.value) || 0, picker ? picker.names() : []); }) }, picker ? '올리기' : '만들기'))) });   // 12-10 점검 어-14: 제목과 같은 말
    if (!common) n.select();
}

// 클라우드에서 지운 평가(마감 반년 뒤 저절로, 또는 설정에서): 열기·명렬·QR 대신 안내 한 줄. 받은 답은 아래에 그대로 (2026-12-25)
const goneCard = () => el('div.wb-card-box',
    el('h3', '클라우드에서는 지운 평가예요'),
    el('p.small', '받아 둔 답은 이 PC 에 그대로 있어요. 학생은 더 들어올 수 없어요. 같은 문항으로 다시 하려면 위의 [+ 반 더하기]를 눌러 주세요.'));

// 진행 위쪽: 올리기·열기. wb: { cur, reload(), sheet() }
export function openStep(wb) {
    const d = wb.cur;
    if (d.cloud_eval?.status === 'gone') return el('div.wb-open', classChips(wb), goneCard());
    if (!d.cloud) return needCloud(wb);
    const warns = checkSheet(wb.sheet());
    const common = d.sheet?.mode === 'self';   // 설문: 공통 QR + 학번·이름
    const publish = (count, names = []) => guarded(async () => {
        const live = count ? null : liveInfo(d);   // 고친 문항 다시 올리기: 열린·답 받은 평가면 학생 화면이 바뀐다고 먼저 묻기 (2026-12-16)
        if (live && !(await liveConfirm(live, { publish: true }))) return;
        const r = await api.post(`/api/evalwb/${d.id}/publish`, { count, class_name: names[0] || '' });
        if (names.length > 1) {   // 나머지 반은 반 더하기로 한 번에(반마다 클라우드 평가 하나)
            try {
                await api.post(`/api/evalwb/${d.id}/classes`, { action: 'add', names: names.slice(1), count });
                await api.post(`/api/evalwb/${d.id}/classes`, { action: 'pick', eval_id: r.eval_id });   // 첫 반을 보며 시작
            } finally { await wb.reload(); }
            toast(common ? `반 ${names.length}개를 올렸어요. 공통 QR 하나로 모든 반이 들어와요.` : `반 ${names.length}개를 올렸어요. 명렬에 있는 반은 그 학생 수만큼, 없는 반은 ${count}개씩 인증코드를 만들었어요.`, 'info', 5000);
            return;
        }
        toast(common && !d.cloud_eval ? '올렸어요. 학생은 공통 QR 을 찍고 학번·이름을 써요.' : count ? `올렸어요. 인증코드 ${r.new_codes.length}개를 새로 만들었어요.` : '고친 문항을 다시 올렸어요.', 'info', 5000);
        await wb.reload();
    })();
    const warnBox = warns.length ? el('div.wb-warns', el('b', '올리기 전에 볼 것'), el('ul', warns.slice(0, 8).map(w => el('li', w)))) : null;
    const e = d.cloud_eval;
    if (!e) {
        return el('div.wb-card-box',
            el('h3', '☁ 평가 올리기'),
            el('p.small', common ? '문항을 평가 클라우드에 올려요. 인증코드 없이 공통 QR 하나로, 학생이 학번·이름을 써서 들어가요. 올린 뒤에도 [열기]를 누르기 전까지 못 들어와요.'
                : '문항을 평가 클라우드에 올리고 학생 수만큼 인증코드를 만들어요. 올린 뒤에도 학생은 [열기]를 누르기 전까지 못 들어와요.'),
            el('p.small.muted', '채점 기준표·정답·교사 메모는 올라가지 않아요(이 PC 에만). 학생 이름도 올라가지 않아요.'),
            warnBox,
            el('button.btn.primary', { type: 'button', onclick: () => askCount('평가 올리기', 30, publish, classPicker(d.stages?.class_names || []), common) }, '☁ 평가 올리기'));
    }
    // 2026-12-21 선생님 "화면 배치가 비효율적, 고친 문항 다시 올리기 부분의 빈공간을 없애": 위쪽 칸을 한 줄 막대로, QR·명렬 칸은 아래 전체 폭
    // also: 알림의 [나머지도 같이] 로 온 것 → 이제 모든 반이 같음
    const live = (d.classes || []).filter(c => c.status !== 'gone');   // 클라우드에서 지운 반은 열 수 없음
    const period = (opens, closes, ids, also = false) => guarded(async () => {
        let r = null;
        try {
            for (const id of ids) r = await api.post('/api/evalcloud', { action: 'open', eval_id: id, opens_at: opens, closes_at: closes });
        } finally { await wb.reload(); }
        const { who, rest } = periodTarget(live, also ? live.map(c => c.eval_id) : ids);
        const left = rest ? live.filter(c => !ids.includes(c.eval_id)).map(c => c.eval_id) : [];
        const n = who ? `${who} ` : '';
        toast(`${n}${r?.opens_at ? `${when(opens)}에 저절로 열게 예약했어요.` : `${until(closes)}까지 열었어요.`}${rest ? ` 나머지 ${rest}개 반은 그대로예요.` : ''}`, 'info', rest ? 10000 : 5000,
            rest ? { action: { label: '나머지도 같이', onClick: () => period(opens, closes, left, true) } } : {});
    })();
    const unsched = guarded(async () => {   // 이 평가의 예약된 반 모두
        const ids = (d.classes || []).filter(c => c.opens_at).map(c => c.eval_id);
        try { for (const id of ids.length ? ids : [e.eval_id]) await api.post('/api/evalcloud', { action: 'unsched', eval_id: id }); } finally { await wb.reload(); }
        toast('예약을 지웠어요.');
    });
    const open = e.status === 'open';
    const pText = periodText(e);
    return el('div.wb-open',
        classChips(wb),
        el('div.wb-bar',
            open || e.opens_at ? null : el('span.ecl-st', { dataset: { st: e.status } }, STATUS[e.status] || e.status),
            pText ? el('span.wb-bar-t', pText) : null,
            el('button.btn', { className: `btn${open || e.opens_at ? '' : ' primary'}`, type: 'button', title: '언제부터 언제까지 학생이 쓸 수 있는지 정해요(나중 시작은 예약)',
                onclick: () => askPeriod(live, e.eval_id, e, period) }, open ? '🗓 응답 기간 바꾸기' : e.opens_at ? '🗓 예약 바꾸기' : '▶ 학생에게 열기'),
            e.opens_at ? el('button.btn', { type: 'button', title: '이 평가의 예약된 반 모두', onclick: unsched }, '예약 지우기') : null,
            el('span.grow'),
            common ? null : el('button.btn', { type: 'button', onclick: () => copy(e.url, '학생 주소를 복사했어요.') }, '🔗 학생 주소 복사'),   // 설문은 아래 QR 카드에 하나만
            common ? null : el('button.btn', { type: 'button', onclick: () => askCount('인증코드 더 만들기', 5, publish) }, '+ 인증코드 더'),
            el('button.btn', { type: 'button', title: '블록을 고쳤으면 다시 올려야 학생 화면에 나와요(모든 반에 같이)', onclick: () => publish(0) }, '⟳ 고친 문항 다시 올리기')),
        warnBox,
        aiStatusLine(wb.sheet(), e.status, aiState, d.id),
        rosterCard(wb));
}

// 진행 아래쪽: 자리표(evalwb-seats.js) — 진행·질문 수·확인할 것, 시간 늘리기·마감·제출 다시 열기·질문 더 주기, 답 받아 오기·엑셀.
// 반 칩·학생 AI 한 줄은 위쪽(openStep)에 있어 여기서는 빼고 자리표만
export function runBoard(wb, take = null) {
    return seatBoard(wb, take);
}

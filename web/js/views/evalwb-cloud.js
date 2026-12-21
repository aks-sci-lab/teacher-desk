// 수행평가 '진행' 단계(V1, 예전 ③ 열기 · ④ 응시를 한 화면에) (0.6.144, D3): 평가 올리기(인증코드 자리 만들기) → 학생에게 열기/닫기 → 답 받아 오기.
// 동작은 서버(desk/api/evalwb.py 의 publish, desk/api/evalcloud.py 의 open·close). 명렬·QR 쪽지·자리표는 evalwb-seats.js(D4).
import { api } from '../api.js';
import { el, toast, guarded, modal } from '../ui.js';
import { openSettings } from '../lazyviews.js';   // 설정 화면은 처음 열 때 받음 (12-11)
import { showView } from '../shell.js';
import { checkSheet } from './evalwb-sheet.js';
import { aiStatusLine } from './evalwb-studentai.js';
import { rosterCard, seatBoard } from './evalwb-seats.js';
import { classChips, classPicker, liveInfo, liveConfirm } from './evalwb-classes.js';
import { openConnectPopup } from './evalcloud.js';

const aiState = () => api.get('/api/evalcloud/studentai');

const STATUS = { draft: '준비 중 (학생은 아직 못 들어와요)', open: '열림', closed: '닫힘' };
const clock = utc => new Date(`${utc.replace(' ', 'T')}Z`).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const copy = guarded(async (text, msg) => { await navigator.clipboard.writeText(text); toast(msg); });

// 연결은 이 화면 위 팝업에서(설정 화면으로 옮겨 가면 평가로 돌아오는 길이 없었음, 12-16 시뮬레이션). 연결되면 작업대를 다시 그림
function needCloud(wb) {
    return el('div.wb-card-box',
        el('h3', '평가 클라우드에 한 번 연결해 주세요'),
        el('p.small', '학생 태블릿으로 평가를 보내고 답을 받아 오는 길이에요. 선생님 계정을 한 번만 연결하면 돼요.'),
        el('div.row',
            el('button.btn.primary', { type: 'button', onclick: () => openConnectPopup(() => wb.reload()) }, '☁ 평가 클라우드 연결하기'),
            el('button.btn', { type: 'button', title: '설정 화면에서 열기(올린 평가 목록도 거기에)', onclick: () => { showView('settings'); openSettings('evalcloud'); } }, '⚙ 설정에서 열기')));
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

// classes: 이 평가의 반들 — 두 반 이상이면 열 반을 골라 한 번에(지금 반은 골라 둠, 2026-12-16). run(시간, [eval_id])
function askHours(classes, cur, run) {
    const shut = classes.filter(c => c.status !== 'open');
    const boxes = shut.length > 1 ? shut.map(c => el('input', { type: 'checkbox', value: c.eval_id, checked: !!c.current })) : [];
    const all = el('input', { type: 'checkbox', onchange: () => boxes.forEach(b => { b.checked = all.checked; }) });
    const pick = boxes.length ? el('div.wb-picker',
        el('label.wb-pick.all', all, el('span', '모든 반 같이 열기')),
        el('div.wb-picks', shut.map((c, i) => el('label.wb-pick', boxes[i], el('span', c.name || '이 반'))))) : null;
    const ids = () => (boxes.length ? boxes.filter(b => b.checked).map(b => b.value) : [cur]);
    const m = modal({ title: '얼마 동안 열어 둘까요?', body: el('div.wb-form',
        pick ? el('p.small', '열 반을 고르세요.') : null,
        pick,
        el('p.small', '정한 시간이 지나면 학생은 더 쓸 수 없어요(나중에 다시 열 수 있어요).'),
        el('div.row', [1, 2, 3, 24, 72, 168].map(h => el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
            const chosen = ids();
            if (!chosen.length) { toast('열 반을 하나 이상 골라 주세요.'); return; }
            m.close();
            await run(h, chosen);
        }) }, h >= 24 ? (h === 24 ? '하루' : `${h / 24}일`) : `${h}시간`)))) });   // 7일까지(2026-12-16 선생님)
}

// 진행 위쪽: 올리기·열기. wb: { cur, reload(), sheet() }
export function openStep(wb) {
    const d = wb.cur;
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
            toast(common ? `반 ${names.length}개를 올렸어요. 공통 QR 하나로 모든 반이 들어와요.` : `반 ${names.length}개를 올렸어요. 반마다 인증코드 ${count}개씩이에요.`, 'info', 5000);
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
    const until = e.status === 'open' && e.closes_at ? ` · ${clock(e.closes_at)}까지` : '';
    return el('div.wb-open',
        classChips(wb),
        el('div.wb-card-box',
            // 12-10 점검 고-4·어-15: 열려 있는 동안 상태·숫자·[■ 마감]은 아래 자리표 한 곳에서(30초마다 새로 고침) — 위에는 열기 전 상태만
            e.status === 'open' ? null : el('div.wb-st', el('span.ecl-st', { dataset: { st: e.status } }, STATUS[e.status] || e.status), el('span.small.muted', `입장 ${e.entered}/${e.seats} · 제출 ${e.submitted}${until}`)),
            el('div.row',
                e.status === 'open' ? null
                    : el('button.btn.primary', { type: 'button', onclick: () => askHours(d.classes || [], e.eval_id, async (h, ids) => { try { for (const id of ids) await api.post('/api/evalcloud', { action: 'open', eval_id: id, hours: h }); } finally { await wb.reload(); } toast(ids.length > 1 ? `반 ${ids.length}개를 ${h}시간 동안 열었어요.` : `${h}시간 동안 열었어요.`); }) }, '▶ 학생에게 열기'),
                common ? null : el('button.btn', { type: 'button', onclick: () => copy(e.url, '학생 주소를 복사했어요.') }, '🔗 학생 주소 복사'),   // 설문은 아래 QR 카드에 하나만
                el('button.btn', { type: 'button', title: '블록을 고쳤으면 다시 올려야 학생 화면에 나와요(모든 반에 같이)', onclick: () => publish(0) }, '⟳ 고친 문항 다시 올리기'),
                common ? null : el('button.btn', { type: 'button', onclick: () => askCount('인증코드 더 만들기', 5, publish) }, '+ 인증코드 더')),
            warnBox,
            aiStatusLine(wb.sheet(), e.status, aiState),
            common ? null : el('p.hint', `학생 주소: ${e.url}`)),
        rosterCard(wb));
}

// 진행 아래쪽: 자리표(evalwb-seats.js) — 진행·질문 수·확인할 것, 시간 늘리기·마감·제출 다시 열기·질문 더 주기, 답 받아 오기·엑셀.
// 반 칩·학생 AI 한 줄은 위쪽(openStep)에 있어 여기서는 빼고 자리표만
export function runBoard(wb) {
    return seatBoard(wb);
}

// 수행평가 작업대 ③ 열기 · ④ 응시 (0.6.144, D3): 평가 올리기(인증코드 자리 만들기) → 학생에게 열기/닫기 → 답 받아 오기.
// 동작은 서버(desk/api/evalwb.py 의 publish, desk/api/evalcloud.py 의 open·close). 명렬·QR 쪽지·④ 자리표는 evalwb-seats.js(D4).
import { api } from '../api.js';
import { el, toast, guarded, modal } from '../ui.js';
import { openSettings } from './settings.js';
import { showView } from '../shell.js';
import { checkSheet } from './evalwb-sheet.js';
import { aiStatusLine } from './evalwb-studentai.js';
import { rosterCard, seatBoard } from './evalwb-seats.js';
import { classChips } from './evalwb-classes.js';

const aiState = () => api.get('/api/evalcloud/studentai');

const STATUS = { draft: '준비 중 (학생은 아직 못 들어와요)', open: '열림', closed: '닫힘' };
const clock = utc => new Date(`${utc.replace(' ', 'T')}Z`).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const copy = guarded(async (text, msg) => { await navigator.clipboard.writeText(text); toast(msg); });

function needCloud() {
    return el('div.wb-card-box',
        el('h3', '평가 클라우드에 한 번 연결해 주세요'),
        el('p.small', '학생 태블릿으로 평가를 보내고 답을 받아 오는 길이에요. 선생님 계정을 한 번만 연결하면 돼요.'),
        el('button.btn.primary', { type: 'button', onclick: () => { showView('settings'); openSettings('evalcloud'); } }, '⚙ 설정 → 평가 클라우드 열기'));
}

// withClass: 처음 올릴 때 반 이름 칸(0.6.170 반 칩 — 비워도 됨)
function askCount(title, def, run, withClass = false) {
    const n = el('input', { type: 'number', min: 1, max: 120, value: def, style: 'width: 6em' });
    const cls = withClass ? el('input', { type: 'text', maxLength: 40, placeholder: '예) 1학년 3반 (비워도 돼요)' }) : null;
    const m = modal({ title, body: el('div.wb-form',
        cls ? el('label', el('span', '반 이름'), cls) : null,
        cls ? el('p.hint', '다른 반은 올린 뒤 [+ 반 더하기]로 — 문항은 같이 쓰고 인증코드·답은 반마다 따로예요.') : null,
        el('label', el('span', '학생 수(인증코드 개수)'), n),
        el('p.hint', '인증코드는 학생 한 명에 하나예요. 모자라면 나중에 더 만들 수 있어요.'),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: guarded(async () => { m.close(); await run(Number(n.value) || 0, cls?.value.trim() || ''); }) }, '만들기'))) });
    n.select();
}

function askHours(run) {
    const m = modal({ title: '얼마 동안 열어 둘까요?', body: el('div',
        el('p.small', '정한 시간이 지나면 학생은 더 쓸 수 없어요(나중에 다시 열 수 있어요).'),
        el('div.row', [1, 2, 3, 24].map(h => el('button.btn.primary', { type: 'button', onclick: guarded(async () => { m.close(); await run(h); }) }, h === 24 ? '하루' : `${h}시간`)))) });
}

// ③ 열기. wb: { cur, reload(), sheet() }
export function openStep(wb) {
    const d = wb.cur;
    if (!d.cloud) return needCloud();
    const warns = checkSheet(wb.sheet());
    const publish = (count, className = '') => guarded(async () => {
        const r = await api.post(`/api/evalwb/${d.id}/publish`, { count, class_name: className });
        toast(count ? `올렸어요. 인증코드 ${r.new_codes.length}개를 새로 만들었어요.` : '고친 문항을 다시 올렸어요.', 'info', 5000);
        await wb.reload();
    })();
    const warnBox = warns.length ? el('div.wb-warns', el('b', '올리기 전에 볼 것'), el('ul', warns.slice(0, 8).map(w => el('li', w)))) : null;
    const e = d.cloud_eval;
    if (!e) {
        return el('div.wb-card-box',
            el('h3', '☁ 평가 올리기'),
            el('p.small', '문항을 평가 클라우드에 올리고 학생 수만큼 인증코드를 만들어요. 올린 뒤에도 학생은 [열기]를 누르기 전까지 못 들어와요.'),
            el('p.small.muted', '채점 기준표·정답·교사 메모는 올라가지 않아요(이 PC 에만). 학생 이름도 올라가지 않아요.'),
            warnBox,
            el('button.btn.primary', { type: 'button', onclick: () => askCount('평가 올리기', 30, publish, true) }, '☁ 평가 올리기'));
    }
    const until = e.status === 'open' && e.closes_at ? ` · ${clock(e.closes_at)}까지` : '';
    const post = (action, extra = {}) => api.post('/api/evalcloud', { action, eval_id: e.eval_id, ...extra });
    return el('div.wb-open',
        classChips(wb),
        el('div.wb-card-box',
            el('div.wb-st', el('span.ecl-st', { dataset: { st: e.status } }, STATUS[e.status] || e.status), el('span.small.muted', `입장 ${e.entered}/${e.seats} · 제출 ${e.submitted}${until}`)),
            el('div.row',
                e.status === 'open'
                    ? el('button.btn.primary', { type: 'button', onclick: guarded(async () => { await post('close'); toast('닫았어요. 학생은 더 쓸 수 없어요.'); await wb.reload(); }) }, '■ 닫기')
                    : el('button.btn.primary', { type: 'button', onclick: () => askHours(async h => { await post('open', { hours: h }); toast(`${h}시간 동안 열었어요.`); await wb.reload(); }) }, '▶ 학생에게 열기'),
                el('button.btn', { type: 'button', onclick: () => copy(e.url, '학생 주소를 복사했어요.') }, '🔗 학생 주소 복사'),
                el('button.btn', { type: 'button', title: '블록을 고쳤으면 다시 올려야 학생 화면에 나와요(모든 반에 같이)', onclick: () => publish(0) }, '⟳ 고친 문항 다시 올리기'),
                el('button.btn', { type: 'button', onclick: () => askCount('인증코드 더 만들기', 5, publish) }, '+ 인증코드 더')),
            warnBox,
            aiStatusLine(wb.sheet(), e.status, aiState),
            el('p.hint', `학생 주소: ${e.url}`)),
        rosterCard(wb));
}

// ④ 응시: 자리표(evalwb-seats.js) — 진행·질문 수·확인할 것, 시간 늘리기·마감·제출 다시 열기·질문 더 주기, 답 받아 오기·엑셀
export function runStep(wb) {
    const d = wb.cur;
    if (!d.cloud) return needCloud();
    if (!d.cloud_eval) return el('div.wb-card-box', el('h3', '아직 올리지 않은 평가예요'), el('p.small', '③ 열기에서 [☁ 평가 올리기]를 먼저 눌러 주세요.'));
    return el('div', classChips(wb), seatBoard(wb), aiStatusLine(wb.sheet(), d.cloud_eval.status, aiState));
}

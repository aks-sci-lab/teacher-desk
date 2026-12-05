// 수행평가 작업대 ③ 열기 · ④ 응시 (0.6.144, D3): 평가 올리기(인증코드 자리 만들기) → 학생에게 열기/닫기 → 답 받아 오기.
// 동작은 서버(desk/api/evalwb.py 의 publish, desk/api/evalcloud.py 의 open·close·pull). 자리표·이름 짝·QR 쪽지는 D4.
import { api } from '../api.js';
import { el, toast, guarded, modal } from '../ui.js';
import { openSettings } from './settings.js';
import { showView } from '../shell.js';
import { checkSheet } from './evalwb-sheet.js';
import { aiStatusLine } from './evalwb-studentai.js';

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

function askCount(title, def, run) {
    const n = el('input', { type: 'number', min: 1, max: 120, value: def, style: 'width: 6em' });
    const m = modal({ title, body: el('div.wb-form',
        el('label', el('span', '학생 수(인증코드 개수)'), n),
        el('p.hint', '인증코드는 학생 한 명에 하나예요. 모자라면 나중에 더 만들 수 있어요.'),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: guarded(async () => { m.close(); await run(Number(n.value) || 0); }) }, '만들기'))) });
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
    const publish = count => guarded(async () => {
        const r = await api.post(`/api/evalwb/${d.id}/publish`, { count });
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
            el('button.btn.primary', { type: 'button', onclick: () => askCount('평가 올리기', 30, publish) }, '☁ 평가 올리기'));
    }
    const until = e.status === 'open' && e.closes_at ? ` · ${clock(e.closes_at)}까지` : '';
    const post = (action, extra = {}) => api.post('/api/evalcloud', { action, eval_id: e.eval_id, ...extra });
    return el('div.wb-open',
        el('div.wb-card-box',
            el('div.wb-st', el('span.ecl-st', { dataset: { st: e.status } }, STATUS[e.status] || e.status), el('span.small.muted', `입장 ${e.entered}/${e.seats} · 제출 ${e.submitted}${until}`)),
            el('div.row',
                e.status === 'open'
                    ? el('button.btn.primary', { type: 'button', onclick: guarded(async () => { await post('close'); toast('닫았어요. 학생은 더 쓸 수 없어요.'); await wb.reload(); }) }, '■ 닫기')
                    : el('button.btn.primary', { type: 'button', onclick: () => askHours(async h => { await post('open', { hours: h }); toast(`${h}시간 동안 열었어요.`); await wb.reload(); }) }, '▶ 학생에게 열기'),
                el('button.btn', { type: 'button', onclick: () => copy(e.url, '학생 주소를 복사했어요.') }, '🔗 학생 주소 복사'),
                el('button.btn', { type: 'button', title: '블록을 고쳤으면 다시 올려야 학생 화면에 나와요', onclick: () => publish(0) }, '⟳ 고친 문항 다시 올리기'),
                el('button.btn', { type: 'button', onclick: () => askCount('인증코드 더 만들기', 5, publish) }, '+ 인증코드 더')),
            warnBox,
            aiStatusLine(wb.sheet(), e.status, aiState),
            el('p.hint', `학생 주소: ${e.url}`)),
        el('div.wb-card-box',
            el('h3', `인증코드 ${wb.cur.seats.length}개`),
            el('p.small.muted', '학생 한 명에 하나씩 나눠 주세요. 이름과 짝 짓기·QR 쪽지 인쇄는 다음 단계에서 더해져요.'),
            el('div.wb-codes', wb.cur.seats.map(s => el('span.wb-code', { dataset: { st: s.status }, title: s.entered ? '입장함' : '아직 입장 안 함' }, s.code))),
            el('button.btn.small', { type: 'button', onclick: () => copy(wb.cur.seats.map(s => s.code).join('\n'), '인증코드를 복사했어요.') }, '인증코드 모두 복사')));
}

// ④ 응시: 진행 보기·답 받아 오기
export function runStep(wb) {
    const d = wb.cur;
    if (!d.cloud) return needCloud();
    const e = d.cloud_eval;
    if (!e) return el('div.wb-card-box', el('h3', '아직 올리지 않은 평가예요'), el('p.small', '③ 열기에서 [☁ 평가 올리기]를 먼저 눌러 주세요.'));
    const pull = guarded(async () => {
        const r = await api.post('/api/evalcloud', { action: 'pull', eval_id: e.eval_id });
        toast(`답 ${r.answers}개·AI 질문 ${r.questions}개를 받아 왔어요.`);
        await wb.reload();
    });
    const LABEL = { new: '입장 전', in: '입장', writing: '쓰는 중', submitted: '제출' };
    return el('div.wb-open',
        el('div.wb-card-box',
            el('div.wb-st', el('span.ecl-st', { dataset: { st: e.status } }, STATUS[e.status] || e.status),
                el('span.small.muted', `입장 ${e.entered}/${e.seats} · 제출 ${e.submitted}${e.pulled_at ? ` · 받아 온 시각 ${e.pulled_at.slice(5, 16)}` : ''}`)),
            el('div.row', el('button.btn.primary', { type: 'button', onclick: pull }, '⬇ 답 받아 오기')),
            aiStatusLine(wb.sheet(), e.status, aiState),
            el('p.hint', '답은 학생 태블릿이 30초마다 클라우드에 올려요. [답 받아 오기]를 누르면 바뀐 자리만 이 PC 로 받아요(무료 사용량 절약).')),
        el('div.wb-card-box',
            el('h3', '자리별 진행'),
            el('div.wb-seats', d.seats.map(s => el('div.wb-seat', { dataset: { st: s.status } },
                el('b', s.code), el('span', LABEL[s.status] || s.status), s.total ? el('span.small.muted', `${s.done}/${s.total}`) : null))),
            el('p.hint', '자리표(학생 이름)·확인할 것 표시는 다음 단계(D4)에서 더해져요. 채점은 ⑤ 채점에서.')));
}

// ⚙ 설정 › 학생 태블릿 평가 (평가 클라우드, 0.6.137, D2): 수행평가를 학생 태블릿에 열고 답을 받아 오는 길(평가용 Firebase)의 선생님 쪽 연결.
// 동작은 서버(desk/evalcloud.py)가 하고 화면은 단추·상태만. 평가 만들기(D3)·학생에게 열기(D4)가 이 위에 들어옴.
import { api } from '../api.js';
import { el, clear, toast, guarded, modal, askConfirm, whenLabel } from '../ui.js';
import { loadState } from '../store.js';
import { item, moreBox } from './setfields.js';

const CONSOLE = 'https://console.firebase.google.com/project/td-eval-90696';
const STATUS = { draft: '준비 중', open: '열림', closed: '닫힘' };

export function evalCloudLine(s) {
    return s.evalcloud_token_set ? `연결됨 · ${s.evalcloud_email}` : '연결 안 됨';
}

// 서버는 마감 시각을 UTC 글로 줌 → 이 PC 시각으로
const clock = utc => new Date(`${utc.replace(' ', 'T')}Z`).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const link = (label, url) => el('a.btn.small', { href: url, target: '_blank', rel: 'noopener' }, label);

// 처음 한 번 콘솔에서 할 일(폰으로도 됨)
function consoleSteps() {
    return el('details.set-adv', { open: true }, el('summary', '처음 한 번 Firebase 콘솔에서 할 일 (폰으로도 돼요)'),
        el('ol.small', el('li', 'Authentication → [시작하기] → 로그인 방법에서 \'이메일/비밀번호\' 켜기 → [저장].'),
            el('li', '아래에 쓰는 이메일·비밀번호로 [처음이면 계정 만들기].'),
            el('li', '연결되면 나오는 [규칙 복사]를 누르고, Firestore → 규칙에 붙여 넣은 뒤 [게시].')),
        el('div.row', link('① 로그인 방법 열기', `${CONSOLE}/authentication/providers`), link('③ 규칙 화면 열기', `${CONSOLE}/firestore/databases/-default-/rules`)),
        el('p.hint', '클라우드에는 문항·인증코드·학생 답만 올라가고, 학생 이름은 이 PC 에만 남아요.'));
}

function connectForm(paint) {
    const email = el('input', { type: 'email', autocomplete: 'username', placeholder: '선생님 이메일(로그인 이름)', style: 'flex: 1' });
    const pw = el('input', { type: 'password', autocomplete: 'current-password', placeholder: '비밀번호(6자 이상)', style: 'flex: 1' });
    const go = create => guarded(async () => {
        await api.post('/api/evalcloud', { action: create ? 'create' : 'connect', email: email.value, password: pw.value });
        pw.value = '';
        toast(create ? '계정을 만들고 연결했어요. 이제 [규칙 복사]로 규칙을 콘솔에 붙여 넣어 주세요.' : '연결했어요.', 'info', 6000);
        await loadState();
        paint();
    });
    return el('div.field', el('span', '선생님 계정'),
        el('div.row', email), el('div.row', pw),
        el('div.row', el('button.btn.small.primary', { type: 'button', onclick: go(false) }, '연결하기'),
            el('button.btn.small', { type: 'button', onclick: go(true) }, '처음이면 계정 만들기')),
        el('span.hint', '비밀번호는 이 PC 에 저장하지 않아요(로그인 유지 열쇠만 저장).'));
}

const copy = guarded(async text => {
    await navigator.clipboard.writeText(text);
});

// 열 시간 고르기 팝업: 누르면 바로 열림
function askHours(title, run) {
    const m = modal({ title: `${title} — 얼마 동안 열어 둘까요?`, body: el('div',
        el('p.small', '정한 시간이 지나면 학생은 더 쓸 수 없어요(나중에 다시 열 수 있어요).'),
        el('div.row', [1, 3, 24].map(h => el('button.btn.primary', { type: 'button', onclick: guarded(async () => { m.close(); await run(h); }) }, h === 24 ? '하루' : `${h}시간`)))) });
}

function evalRow(e, paint) {
    const post = (action, extra = {}) => api.post('/api/evalcloud', { action, eval_id: e.eval_id, ...extra });
    const done = guarded(async (action, msg, extra) => { const r = await post(action, extra); toast(typeof msg === 'function' ? msg(r) : msg); paint(); });
    const closes = e.status === 'open' && e.closes_at ? ` · ${clock(e.closes_at)}까지` : '';
    return el('li.ecl-row',
        el('div.ecl-main', el('b', e.title), e.class_name ? el('span.small', e.class_name) : null, el('span.ecl-st', { dataset: { st: e.status } }, STATUS[e.status] || e.status),
            el('span.small.muted', `입장 ${e.entered}/${e.seats} · 제출 ${e.submitted}${closes}${e.pulled_at ? ` · 받아 온 시각 ${whenLabel(e.pulled_at)}` : ''}`)),
        el('div.row',
            e.status === 'open'
                ? el('button.btn.small', { type: 'button', onclick: () => done('close', '닫았어요. 학생은 더 쓸 수 없어요.') }, '닫기')
                : el('button.btn.small.primary', { type: 'button', onclick: () => askHours('열기', h => done('open', `${h}시간 동안 열었어요.`, { hours: h })) }, '열기'),
            el('button.btn.small', { type: 'button', onclick: () => done('pull', r => `새 답 ${r.answers}개·AI 질문 ${r.questions}개를 받아 왔어요. 이 PC 에 답이 모인 학생 ${r.students_with_answers ?? 0}명.`) }, '답 받아 오기'),
            el('button.btn.small', { type: 'button', onclick: () => { copy(e.url); toast('학생 주소를 복사했어요.'); } }, '주소 복사'),
            el('button.btn.small.danger', { type: 'button', onclick: async () => {
                if ((await askConfirm('클라우드에서 이 평가를 지울까요? 되돌릴 수 없어요.\n지우기 전에 학생 답을 이 PC 로 한 번 더 받아 오고, 받지 못하면 지우지 않아요. 지운 뒤에도 받아 둔 답은 [평가]에서 그대로 볼 수 있어요. 그대로 두셔도 마감하고 반년이 지나면 저절로 지워져요.', { title: '클라우드에서 평가 지우기', ok: '지우기', danger: true }))) done('delete', r => `클라우드에서 지웠어요. 이 PC 에 학생 ${r.students_with_answers ?? 0}명의 답이 있어요.`);
            } }, '클라우드에서 지우기')));
}

// 게시된 규칙이 이 데스크의 합친 규칙(같은 판)인가 — 한 줄로
function rulesLine(st) {
    if (st.rules_ok === true) return el('p.small.ecl-rules', { dataset: { st: 'ok' } }, `✅ 규칙 최신(판 ${st.rules_mark}) · 모든 기능이 이 규칙 하나로 돌아가요`);
    if (st.rules_ok === false) return el('p.small.ecl-rules', { dataset: { st: 'old' } }, '⚠️ 게시된 규칙이 예전 것이에요. [📋 규칙 복사] → [규칙 화면 열기]에서 전부 바꿔 붙여 넣고 [게시]를 한 번만 눌러 주세요.');
    return el('p.small.muted.ecl-rules', '규칙 판을 확인하지 못했어요(인터넷 연결 확인).');
}

export function evalCloudBox() {
    const box = el('div.ecl');
    const paint = guarded(async () => {
        const st = await api.get('/api/evalcloud');
        if (!st.connected) {
            clear(box, el('p.small', '수행평가를 학생 태블릿에 열고, 학생 답을 이 PC 로 받아 오는 길이에요. 쓰려면 선생님 계정을 한 번 연결하세요.'), consoleSteps(), connectForm(paint));
            return;
        }
        const unfolded = !!box.querySelector('.ecl-list')?.closest('details').open;   // 열기·지우기를 눌러 다시 그려도 펼친 채로
        const list = st.evals.length ? moreBox(`올린 평가 ${st.evals.length}개`, el('p.hint', '열기·답 받기는 [평가]에서 하면 돼요. 여기서는 올린 것을 한꺼번에 보고 지워요.'),
            el('ul.ecl-list', st.evals.map(e => evalRow(e, paint)))) : null;
        if (list) list.open = unfolded;
        if (st.rules_ok === false) {   // 규칙을 게시하고 이 창으로 돌아오면 저절로 다시 확인(점검 10)
            window.addEventListener('focus', () => { if (box.isConnected) paint(); }, { once: true });
        }
        clear(box,
            el('p', el('b', '✅ 연결됨'), ` · ${st.email}`),
            rulesLine(st),
            el('div.row',
                el('button.btn.small' + (st.rules_ok === true ? '' : '.primary'), { type: 'button', onclick: guarded(async () => {
                    const r = await api.post('/api/evalcloud', { action: 'rules' });
                    await copy(r.text);
                    toast(st.rules_ok === true
                        ? '복사했어요. 지금 게시된 규칙이 이미 최신이라 다시 게시하지 않아도 돼요.'
                        : '합친 규칙을 복사했어요. Firestore → 규칙 칸을 전부 지우고 붙여 넣은 뒤 [게시]를 누르세요.', 'info', 8000);
                }) }, '📋 규칙 복사'),
                link('규칙 화면 열기', `${CONSOLE}/firestore/databases/-default-/rules`),
                el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                    if (!(await askConfirm('연결을 끊을까요? 올려 둔 평가는 클라우드에 그대로 남아 있어요.', { title: '평가 클라우드 연결 끊기', ok: '연결 끊기', danger: true }))) return;
                    await api.post('/api/evalcloud', { action: 'disconnect' });
                    await loadState();
                    paint();
                }) }, '연결 끊기')),
            el('p.hint', '규칙 복사는 여기 한 곳뿐이에요. 수행평가·수강신청·자기 평가서·전자칠판 규칙이 하나로 합쳐져 있어 한 번만 게시하면 돼요.'),
            list);
    });
    paint();
    return item('평가 클라우드 수행평가 학생 태블릿 Firebase 계정 규칙 답 받아 오기 인증코드', box);
}

// 평가 작업대 진행 단계에서 바로 연결하는 팝업 (12-16 시뮬레이션: 설정 화면으로 옮겨 간 뒤 평가로 돌아오는 길이 없었음).
// 연결되면 규칙 한 줄·[📋 규칙 복사]와 [평가로 돌아가기]만 보여 주고, 닫으면 onDone(작업대 다시 그리기)
export function openConnectPopup(onDone) {
    const box = el('div.ecl.modal-pad');
    let connected = false;
    const m = modal({ title: '평가 클라우드 연결', body: box, onClose: () => { if (connected) onDone?.(); } });
    const paint = guarded(async () => {
        const st = await api.get('/api/evalcloud');
        connected = !!st.connected;
        if (!connected) {
            clear(box, el('p.small', '학생 태블릿으로 평가를 보내고 답을 받아 오는 길이에요. 선생님 계정을 한 번만 연결하면 돼요.'), consoleSteps(), connectForm(paint));
            return;
        }
        clear(box, el('p', el('b', '✅ 연결됨'), ` · ${st.email}`), rulesLine(st),
            el('div.row',
                el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                    const r = await api.post('/api/evalcloud', { action: 'rules' });
                    await copy(r.text);
                    toast('합친 규칙을 복사했어요. Firestore → 규칙 칸을 전부 지우고 붙여 넣은 뒤 [게시]를 누르세요.', 'info', 8000);
                }) }, '📋 규칙 복사'),
                link('규칙 화면 열기', `${CONSOLE}/firestore/databases/-default-/rules`),
                el('span.grow'),
                el('button.btn.primary', { type: 'button', onclick: () => m.close() }, '평가로 돌아가기')));
    });
    paint();
}

// ⚙ 설정 → 내 자료 (0.6.152, 공유 준비 ①에서 보강): 이 PC 에 쌓인 내 자료가 무엇이고 어디 있는지 보고,
// 백업·되살리기·지난 학년도 정리·키 지우기·기록 보내기를 한 곳에서 합니다.
// 동작은 서버(desk/mydata.py). 자료는 늘 이 PC 에만 있고, 다른 선생님께 나눠 줘도 각자 자기 PC 에서 관리합니다.
import { api } from '../api.js';
import { el, clear, toast, guarded, download, askConfirm, modal, emptyState, errorState, loadingState } from '../ui.js';
import { item } from './setfields.js';
import { openCurriculumRestore } from './curriculum.js';

export const mydataLine = () => '무엇이 어디에 · 자동 백업(교육과정 포함) · 지난 학년도 정리';

const mb = n => (n >= 1024 * 1024 * 1024 ? `${(n / 1024 / 1024 / 1024).toFixed(1)}GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const shortAt = at => `${Number(at.slice(5, 7))}/${Number(at.slice(8, 10))} ${at.slice(11, 16)}`;
const countText = counts => Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ');

// 화면 칸들이 같은 요약을 함께 씀. 바뀐 뒤엔 refresh() 로 모두 다시 그림
const painters = [];
let last = null;
async function refresh() {
    try {
        last = await api.get('/api/mydata');
        painters.forEach(p => p(last));
    } catch (e) {
        painters.forEach(p => p(null, e));
    }
}

// 되살린 뒤에는 화면 전체가 옛 자료를 들고 있으므로 새로 엶
export function afterRestore(r, what) {
    toast(`${what} 지금까지의 자료는 data/backups/${r.kept} 에 남겨 뒀어요.`, 'info', 6000);
    setTimeout(() => location.reload(), 1500);
}

function overviewBox() {
    const box = el('div', loadingState('내 자료를 세는 중…'));
    painters.push((s, err) => {
        if (!s) return clear(box, errorState(err?.message || '내 자료를 읽지 못했어요', refresh));
        clear(box,
            el('div.md-chips', Object.entries(s.counts).map(([k, v]) => el('span.md-chip', k, ' ', el('b', String(v))))),
            el('p.small.muted.md-sizes', s.groups.filter(g => g.bytes).map(g => `${g.label} ${mb(g.bytes)}`).join(' · ')),
            el('div.row.md-where',
                el('span.small', '📁 ', el('code', s.folder), ` · 모두 ${mb(s.total)}`),
                el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                    await api.post('/api/mydata/open-folder', {});
                    toast('탐색기로 열었어요. 작업 표시줄에서 창을 확인하세요.');
                }) }, '폴더에서 보기')));
    });
    return item('내 자료 무엇 어디 위치 폴더 용량 크기 개수 얼마나', el('div.field', el('span', '내 자료 한눈에'),
        el('span.hint', '모두 이 PC 에만 있어요(드라이브 동기화를 켠 경우 제외).')), box);
}

export function savedPopup() {
    const list = el('div.md-list');
    const paint = s => {
        const rows = s?.backups || [];
        clear(list, rows.length ? rows.map(b => el('div.md-row',
            el('span', el('b', shortAt(b.at)), ` · ${b.kind} · ${mb(b.bytes)}`),
            el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                if (!await askConfirm({
                    title: '이 백업으로 되살릴까요?',
                    message: `${shortAt(b.at)} ${/백업$/.test(b.kind) ? b.kind : `${b.kind} 백업`}으로 지금 자료를 통째로 바꿔요.\n지금 자료는 data/backups 에 먼저 남겨 둬요. 바꾼 뒤 화면이 새로 열려요.`,
                    ok: '되살리기',
                })) return;
                afterRestore(await api.post('/api/mydata/restore-saved', { name: b.name }), '되살렸어요.');
            }) }, '이걸로 되살리기'))) : emptyState('아직 저장된 백업이 없어요', { hint: '자료가 생기면 날마다 한 번 자동으로 남겨요.' }));
    };
    paint(last);
    const m = modal({ title: '이 PC 에 저장된 백업', body: el('div.modal-pad', el('p.hint', '자동 백업은 최근 7일, 되살리기·정리 전 백업은 최근 5개씩 남아요.'), list),
        foot: [el('button.btn', { type: 'button', onclick: () => m.close() }, '닫기')] });
    refresh().then(() => paint(last));
}

function movePopup() {
    const m = modal({ title: '새 PC 로 옮기는 방법', body: el('div.modal-pad',
        el('ol',
            el('li', '이 PC 에서 [백업 파일 내려받기]를 누르고, 받은 파일을 USB 에 복사해요.'),
            el('li', '새 PC 에 업무 데스크를 설치하고 여기(⚙ 설정 → 내 자료)에서 [백업 파일에서 되살리기]로 그 파일을 골라요.'),
            el('li', 'AI 키·텔레그램·구글 드라이브·평가 클라우드는 새 PC 에서 다시 연결하고, 업무 폴더 자리도 다시 골라 주세요.'),
            el('li', '교육과정은 되살린 뒤 아래 [교육과정 백업] → [PC 백업 보기]에서 한 번 더 되살려 주세요.')),
        el('p.small.muted', '백업 파일에는 학생 정보가 들어 있어요. 옮긴 뒤 USB 에서는 지우세요.'),
        el('p.small.muted', '업무 폴더의 한글·엑셀 파일은 원래 자리에 있어서 따로 복사해야 해요.')),
    foot: [el('button.btn', { type: 'button', onclick: () => m.close() }, '닫기')] });
}

// 만들고 옮기는 데 오래 걸릴 수 있어(답안 그림 등) 단추를 잠그고 하는 일을 적음
async function working(btn, text, job) {
    const was = btn.textContent;
    btn.disabled = true;
    btn.textContent = text;
    try { return await job(); } finally { btn.disabled = false; btn.textContent = was; }
}

function backupBox() {
    const pick = el('input', { type: 'file', accept: '.zip,.db', style: 'display: none' });
    const restoreBtn = el('button.btn.small', { type: 'button', onclick: () => pick.click() }, '백업 파일에서 되살리기');
    pick.addEventListener('change', guarded(async () => {
        const f = pick.files[0];
        pick.value = '';
        if (!f) return;
        const old = /\.db$/i.test(f.name);
        if (!await askConfirm({
            title: '백업 파일로 되살릴까요?',
            message: `'${f.name}' 으로 지금 자료를 통째로 바꿔요.\n지금 자료는 data/backups 에 먼저 남겨 둬요(최근 5개). 바꾼 뒤 화면이 새로 열려요.\n${old
                ? '예전 백업 파일이라 업무 기록만 들어 있어요. 답안 그림·만든 문서·설정은 지금 것이 그대로 남아요.'
                : 'AI 키와 로그인은 백업 파일에 없어요. 새 PC 라면 되살린 뒤 다시 연결해 주세요.'}`,
            ok: '되살리기',
        })) return;
        afterRestore(await working(restoreBtn, '되살리는 중… 끄지 마세요', () => api.postBytes('/api/mydata/restore', {}, f)), '되살렸어요.');
    }));
    const auto = el('p.small.muted.md-auto');
    const holds = el('div');   // 백업 파일에 든 것과 안 든 것을 그대로 적음(2026-12-25)
    const savedBtn = el('button.btn.small', { type: 'button', onclick: savedPopup }, '저장된 백업 보기');
    painters.push(s => {
        const a = s?.backups?.find(b => b.kind === '자동 백업');
        auto.textContent = `날마다 자동 백업을 이 PC 에 남겨요(업무 기록만, 최근 7일).${a ? ` 마지막 ${shortAt(a.at)}` : ''}`;
        clear(holds, s && el('p.small.md-auto', el('b', '들어가요: '),
            ['업무 기록', ...s.in_backup.map(g => `${g.label} ${mb(g.bytes)}`), '학교·학년·반 같은 설정'].join(' · ')),
        s && el('p.small.md-auto', el('b', '안 들어가요: '),
            ['AI 키와 로그인', s.books && `교과서 사본 ${mb(s.books)}`, '업무 폴더의 파일'].filter(Boolean).join(' · ')));
        savedBtn.textContent = `저장된 백업 보기${s?.backups?.length ? ` (${s.backups.length})` : ''}`;
    });
    return item('백업 파일 만들기 내려받기 내보내기 되살리기 가져오기 복원 이사 옮기기 새 PC 자동 백업',
        el('div.field', el('span', '백업'), el('span.hint', '새 PC 로 옮기거나 학년도 끝에 보관할 때 내려받으세요. 학생 정보가 든 파일이니 본인만 보관하세요.')),
        el('div.row',
            el('button.btn.small.primary', { type: 'button', onclick: guarded(async e => {
                const btn = e.currentTarget;
                await working(btn, '백업 파일을 만드는 중…', async () => {
                    const res = await api.get('/api/mydata/backup');
                    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'teacher-desk-backup.zip';
                    download(await res.blob(), name);
                });
            }) }, '백업 파일 내려받기'),
            restoreBtn, savedBtn, el('button.btn.small', { type: 'button', onclick: movePopup }, '새 PC 로 옮기는 방법'), pick),
        holds, auto);
}

// 교육과정 PC 자동 백업(교육과정 C1): 교육과정 창이 저장할 때 이 PC 로 보낸 작업 자료(최근 7일, desk/curbackup.py).
// 되살리기는 교육과정 칸을 새로 열어 그 앱의 확인 창에서 함(브라우저 저장소는 교육과정 앱만 바꿀 수 있음).
function curriculumPopup(rows, folder) {
    const m = modal({ title: '교육과정 PC 백업', body: el('div.modal-pad',
        el('p.hint', '교육과정 자료는 저장할 때마다 이 PC 에 남아요(날마다 한 개씩 최근 7일). 원본 엑셀도 함께 남아요.'),
        el('div.md-list', rows.map(b => el('div.md-row',
            el('span', el('b', shortAt(b.at)), ` · 학생 ${b.students}명 · ${mb(b.bytes)}`),
            el('button.btn.small', { type: 'button', onclick: () => { m.close(); openCurriculumRestore(b.name); } }, '이걸로 되살리기')))),
        el('p.small.muted', '📁 ', el('code', folder))),
    foot: [el('button.btn', { type: 'button', onclick: () => m.close() }, '닫기')] });
}

function curriculumBox() {
    const line = el('p.small.muted', '교육과정 백업을 찾는 중…');
    const btn = el('button.btn.small', { type: 'button', disabled: true }, 'PC 백업 보기');
    api.get('/api/curriculum/backups').then(r => {
        const rows = r.backups || [];
        line.textContent = rows.length
            ? `마지막 ${shortAt(rows[0].at)} · 학생 ${rows[0].students}명 · ${rows.length}개 보관`
            : '아직 없어요. 교육과정 화면을 열어 작업하면 저절로 남아요.';
        btn.disabled = !rows.length;
        btn.onclick = () => curriculumPopup(rows, r.folder);
    }).catch(() => { line.textContent = '교육과정 백업 목록을 읽지 못했어요.'; });
    return item('교육과정 편제표 수강신청 백업 되살리기 복원 브라우저 비었 사라짐',
        el('div.field', el('span', '교육과정 백업'),
            el('span.hint', '교육과정 자료는 브라우저에 있어서, 지워져도 되살릴 수 있게 이 PC 에 날마다 남겨요.')),
        el('div.row', btn), line);
}

// 차시 슬라이드에 쓰는 교과서 PDF 사본(desk/bookread.py). 백업·드라이브에는 안 들어가므로 여기서만 보임. 넣은 책이 없으면 숨김
function booksBox() {
    const list = el('div.md-list');
    const box = item('교과서 PDF 사본 지우기 삭제 용량 슬라이드', el('div.field', el('span', '교과서 사본'),
        el('span.hint', '차시 슬라이드에 쓰려고 넣은 교과서예요. 이 PC 에만 있고 백업·드라이브에는 들어가지 않아요.')), list);
    const paint = async () => {
        const { books } = await api.get('/api/lesson-books');
        box.style.display = books.length ? '' : 'none';
        clear(list, books.map(b => el('div.md-row', el('span', el('b', b.title), ` · ${b.pages}쪽 · ${mb(b.bytes)}`),
            el('button.btn.small.danger', { type: 'button', onclick: guarded(async () => {
                if (await (await import('../slides/book.js')).removeBook(b)) { await paint(); refresh(); }
            }) }, '지우기'))));
    };
    box.style.display = 'none';
    paint().catch(() => {});   // 못 읽으면 숨긴 채로 둠
    return box;
}

async function cleanYear(y) {
    if (!await askConfirm({
        title: `${y.year}학년도 학생 자료를 지울까요?`,
        message: `${countText(y.counts)} — 모두 ${y.total}건을 지워요. 학생 명단·받은 자료·일정은 그대로예요.\n지우기 전에 이 PC 에 백업을 남겨서 바로 되돌릴 수 있어요. 오래 보관하려면 먼저 [백업 파일 내려받기]를 해 두세요.`,
        ok: `${y.year}학년도 자료 지우기`, danger: true,
    })) return;
    const r = await api.post('/api/mydata/clean-year', { year: y.year });
    const n = Object.values(r.deleted).reduce((a, b) => a + b, 0);
    toast(`${y.year}학년도 자료 ${n}건을 지웠어요.`, 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
        afterRestore(await api.post('/api/mydata/restore-saved', { name: r.kept }), '되돌렸어요.');
    }) } });
    refresh();
}

function yearsBox() {
    const box = el('div');
    painters.push(s => {
        if (!s) return clear(box);
        clear(box, s.years.length ? el('div.md-list', s.years.map(y => el('div.md-row',
            el('span', el('b', `${y.year}학년도`), ` · ${countText(y.counts)}`),
            el('button.btn.small.danger', { type: 'button', onclick: guarded(() => cleanYear(y)) }, '지우기'))))
            : el('p.small.muted', '지울 지난 학년도 자료가 없어요.'));
    });
    return item('지난 학년도 정리 학년도 끝 지우기 삭제 조퇴 결석계 출석부 상담 기록', el('div.field', el('span', '지난 학년도 정리'),
        el('span.hint', '3월 1일 전 학년도의 조퇴·외출증, 결석계, 출석부 표시, 상담 기록을 학년도별로 지워요.')), box);
}

function secretsBox() {
    return item('비밀값 키 토큰 지우기 공용 PC 반납', el('div.field', el('span', '키·토큰 지우기'),
        el('span.hint', 'AI 키·텔레그램·평가 클라우드 로그인을 지워요. 학생 자료는 이 PC 에 남아요. PC 를 넘길 때는 업무 데스크를 끄고 자료 폴더(data)를 따로 보관한 뒤 이 PC 에서 지우세요.')),
    el('div.row', el('button.btn.small.danger', { type: 'button', onclick: guarded(async () => {
        const labels = (last?.secrets || []).map(x => x.label).join(', ');
        if (!await askConfirm({
            title: '키·토큰을 모두 지울까요?',
            message: `${labels}\n쓰던 기능은 다시 연결해야 해요. 평가 클라우드에 올린 평가와 학생 답은 클라우드에 그대로 있고, 다시 로그인하기 전에는 받아 올 수 없어요.\n이 PC 에 남는 것: 학생 자료, 드라이브 복구 키, 구글 로그인`,
            ok: '키·토큰 지우기', danger: true,
        })) return;
        const r = await api.post('/api/mydata/clear-secrets', {});
        toast(r.cleared.length ? `${r.cleared.length}개를 지웠어요.` : '지울 것이 없었어요.', 'info');
    }) }, '키·토큰 모두 지우기')));
}

function logBox() {
    return item('문제 생겼을 때 기록 보내기 로그 사용 기록 내려받기', el('div.field', el('span', '문제가 생겼을 때'),
        el('span.hint', '최근 3일 사용 기록을 파일로 받아 만든 분께 보내 주세요. 학생 이름·내용은 가려져 있어요.')),
    el('div.row', el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        const res = await api.get('/api/logs/usage?days=3');
        download(await res.blob(), `teacher-desk-log-${new Date().toISOString().slice(0, 10)}.txt`);
    }) }, '사용 기록 내려받기')));
}

export function mydataBoxes() {
    painters.length = 0;
    const boxes = [overviewBox(), backupBox(), curriculumBox(), booksBox(), yearsBox(), secretsBox(), logBox()];
    refresh();
    return boxes;
}

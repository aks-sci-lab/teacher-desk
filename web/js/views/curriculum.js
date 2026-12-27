// 📚 교육과정 관리 (0.6.79 에 curriculum-planner 를 들여옴, 2026-12-08 부터 원본은 이 저장소 web/curriculum — 스킬 td-curriculum):
// 편제표 관리 · 외부/웹 수강신청 · 확인서 발급 · 집계·개설 확정 · 다음 학년도 시수 통계 · 반편성 · 시간표.
// 자료의 원본은 이 PC(업무 데스크 data/curriculum-backups, 교육과정 C2-5) — 교육과정 창이 저장할 때마다 보내고 열 때 더 새것으로 맞춤.
// 그래서 웹 화면 안 칸(브라우저가 저장소를 따로 나눔)에서도 같은 자료가 보임. 웹 수강신청은 업무 데스크가 평가 클라우드(Firebase)로 대신 연결(로그인 없음).
import { el, clear } from '../ui.js';
import { IS_WEB, helperPage } from '../desk-link.js';
import { registerView, openTab, closeTab, showView } from '../shell.js';
import { api } from '../api.js';
import { bridgeUploads } from '../uploadframe.js';

// 교육과정 화면의 '파일 올리기' 칸 id → [추천 종류, 창 제목] (선생님 2026-12-07 "교육과정 관리…업로드할 파일 자동 추천",
// 12-22 "교육과정 전체에서 마찬가지"). 칸은 다른 창(iframe) 안에 있어 web/curriculum/upload-pick.js 가 눌린 칸을 알려 주면
// 여기서 추천 창을 띄움(uploadframe.js). 새 올리기 칸을 만들면 이 표에 한 줄 — tests/curriculum-uploads.test.mjs 가 빠진 칸을 찾음.
export const CUR_UPLOADS = [
    [/^curriculumPlanInput$/, 'cur-plan', '어떤 편제표를 올릴까요?'],
    [/^curriculumMinutesInput$/, 'cur-minutes', '어떤 협의록을 올릴까요?'],
    [/^rosterInput$/, 'cur-result', '어떤 수강신청 결과를 올릴까요?'],
    [/^(cloudRosterInput|cloudRosterLocalInput|classSectionsRosterInput)$/, 'cur-roster', '어떤 명렬을 올릴까요?'],
    [/^courseCheckPriorInput$/, 'cur-prior', '어떤 이전 학년 이수 결과를 올릴까요?'],
    [/^hoursPreviousUploadInput/, 'cur-hours', '어떤 교사 시수표를 올릴까요? (작년 것 먼저)'],
    [/^classSectionsAssignImport$/, 'cur-assign', '어떤 배정 결과를 올릴까요?'],
    [/^classSectionsClassMap$/, 'cur-sections', '어떤 반 배정표를 올릴까요?'],
    [/^classSectionsTeacherImport$/, 'cur-teachers', '어떤 교사 명단을 올릴까요?'],
    [/^yearfileInput$/, 'cur-yearfile', '올해 쓰던 엑셀을 고르세요 (여러 개 가능)'],
    [/^restoreWorkspaceBackup$/, 'cur-backup', '어느 백업으로 되살릴까요?'],
];

// 눌린 칸 { id, year } → 추천 창에 줄 것 (표에 없으면 null → 원래 고르기 창)
export function curUploadSlot({ id = '', year = '' }) {
    const hit = CUR_UPLOADS.find(([re]) => re.test(id));
    if (!hit) return null;
    const [, kind, title] = hit;
    if (kind === 'cur-plan' && /^20\d\d$/.test(year)) return { kind, year, title: `${year}학년도 입학생 편제표로 어떤 파일을 올릴까요?` };
    if (kind !== 'cur-backup') return { kind, title };
    // 되살리기: 업무 폴더에는 백업이 없으므로 이 PC 가 날마다 남긴 교육과정 백업(최근 7일)을 보여 줌
    return {
        kind, title, act: '되살리기',
        async source() {
            const { backups = [] } = await api.get('/api/curriculum/backups');
            return {
                indexed: true, head: '이 PC 에 저절로 남은 백업', none: '저절로 남은 백업이 아직 없어요. 내려받아 둔 백업 파일을 내 PC 에서 골라 주세요.',
                files: backups.map(b => ({ path: b.name, name: b.name.replace(/\.json\.gz$/, ''), mtime: Date.parse(b.at) / 1000 || 0, why: [String(b.at).replace('T', ' ').slice(0, 16), `학생 ${b.students}명`] })),
            };
        },
        choose: f => openCurriculumRestore(f.path),
    };
}


let cachedVer = '';
let pendingRestore = '';   // ⚙ 설정 → 내 자료와 백업에서 고른 교육과정 PC 백업 이름(교육과정 C1) — 다음에 여는 교육과정 칸이 되살림

// 웹 화면이면 도우미(127.0.0.1) 주소로 — 교육과정 화면은 도우미가 줌
const curUrl = (restore = '') => (IS_WEB ? helperPage('') : '') + `/curriculum/index.html${restore ? `?desk_restore=${encodeURIComponent(restore)}` : ''}`;

// 교육과정 PC 백업으로 되살리기(교육과정 C1): 교육과정 칸을 새로 열어 그 안에서 앱의 확인 창으로 묻고 되살림.
// 열려 있던 칸은 닫음(옛 자료를 든 칸이 나중에 덮어쓰지 않게).
export function openCurriculumRestore(name) {
    closeTab('curriculum');
    pendingRestore = name;
    showView('curriculum');
}

// AI 채팅 '지금 화면 같이 보내기'가 읽을 글(열어 둔 편제표 + 점검표 결과, web/curriculum/ai-text.js).
// 같은 주소면 그때 바로 부르고, 웹 화면은 다른 주소라 창이 미리 보내 준 글을 씀.
function curriculumAiText(frame) {
    let cached = '';
    if (IS_WEB) {
        const origin = new URL(curUrl(), location.href).origin;
        const onMessage = e => {
            if (!frame.isConnected) { removeEventListener('message', onMessage); return; }   // 닫힌 칸
            if (e.source === frame.contentWindow && e.origin === origin && e.data?.type === 'curriculum-ai-text') cached = String(e.data.text || '');
        };
        addEventListener('message', onMessage);
        frame.addEventListener('load', () => { cached = ''; frame.contentWindow?.postMessage({ type: 'curriculum-ai-text?' }, origin); });
        return () => cached;
    }
    return () => { try { return frame.contentWindow.curriculumAiText?.() || ''; } catch { return ''; } };
}

export function openCurriculum() {
    let hostPane = null;
    return openTab({
        id: 'curriculum',
        title: '교육과정',
        menu: true,
        wide: true,
        onClose() {
            hostPane?.classList.remove('cur-pane');
            hostPane = null;
        },
        render(pane) {
            hostPane = pane;
            pane.classList.add('cur-pane');
            const verEl = el('span.small.muted', cachedVer ? `v${cachedVer}` : '');
            const restore = pendingRestore;
            pendingRestore = '';
            const frame = el('iframe.cur-frame', {
                src: curUrl(restore),
                title: '교육과정 관리',
                // 웹 화면: 이 칸이 이 PC 도우미(127.0.0.1)에 닿도록 크롬 '로컬 네트워크 접근' 허락을 넘겨줌(옛·새 이름 둘 다)
                allow: 'local-network-access; loopback-network',
            });
            bridgeUploads(frame, new URL(curUrl(), location.href).origin, curUploadSlot);
            frame.aiText = curriculumAiText(frame);
            const bar = el('div.cur-bar',
                el('div.cur-bar-left',
                    el('b', '교육과정 관리'),
                    verEl,
                    el('span.small.muted.cur-note', '자료는 이 PC(업무 데스크)에 저장 · 어느 창에서 열어도 같은 자료')),
                el('div.cur-bar-acts',
                    el('button.btn.small', {
                        type: 'button',
                        title: '교육과정 화면만 다시 불러오기',
                        onclick: () => {
                            try { frame.contentWindow?.location.reload(); }
                            catch { frame.src = curUrl(); }
                        },
                    }, '↻ 새로고침'),
                    el('button.btn.small', {
                        type: 'button',
                        title: '넓은 화면이나 인쇄가 필요할 때 새 창으로 열기 (같은 자료를 공유합니다)',
                        onclick: () => window.open(curUrl(), '_blank'),
                    }, '↗ 새 창에서 열기')));
            clear(pane, bar, frame);
            if (!cachedVer && !IS_WEB) {   // 웹 화면에서는 도우미 파일을 읽을 수 없음(버전 표시 생략)
                fetch('/curriculum/version.json', { cache: 'no-cache' })
                    .then(r => (r.ok ? r.json() : null))
                    .then(d => {
                        if (d?.version) {
                            cachedVer = String(d.version);
                            if (verEl.isConnected) verEl.textContent = `v${cachedVer}`;
                        }
                    })
                    .catch(() => { /* 버전 표시 생략 */ });
            }
        },
    });
}

registerView({ id: 'curriculum', icon: '교육', label: '교육과정', noSide: true, renderSide() {}, open: openCurriculum });

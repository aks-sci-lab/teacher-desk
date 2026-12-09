// 📚 교육과정 관리 (0.6.79 에 curriculum-planner 를 들여옴, 2026-12-08 부터 원본은 이 저장소 web/curriculum — 스킬 td-curriculum):
// 편제표 관리 · 외부/웹 수강신청 · 확인서 발급 · 집계·개설 확정 · 다음 학년도 시수 통계 · 반편성 · 시간표.
// 로컬 기능은 이 PC 브라우저(IndexedDB)에 저장되며, 웹 수강신청은 업무 데스크가 평가 클라우드(Firebase)로 대신 연결합니다(로그인 없음).
import { el, clear, emptyState } from '../ui.js';
import { IS_WEB, helperPage } from '../desk-link.js';
import { openDataWindow } from '../datawin.js';
import { registerView, openTab, closeTab, showView } from '../shell.js';
import { hookUploads } from '../uploadpick.js';

// 교육과정 화면의 '파일 올리기' 칸 id → [추천 종류, 창 제목] (선생님 2026-12-07 "교육과정 관리…업로드할 파일 자동 추천").
// 교육과정 앱 파일(web/curriculum)은 이 화면 연결과 따로 고치는 앱이라, 여기서는 칸 id 로만 붙입니다.
// 백업 되살리기·코드 파일 칸은 뺌.
const CUR_UPLOADS = [
    [/^curriculumPlanInput$/, 'cur-plan', '📎 어떤 편제표를 올릴까요?'],
    [/^hoursPreviousUploadInput/, 'cur-hours', '📎 어떤 교사 시수표를 올릴까요? (작년 것 먼저)'],
    [/^(classSectionsAssignImport|classSectionsClassMap)$/, 'cur-sections', '📎 어떤 반 배정표를 올릴까요?'],
    [/^classSectionsTeacherImport$/, 'cur-teachers', '📎 어떤 교사 명단을 올릴까요?'],
    [/^(rosterInput|cloudRosterInput|cloudRosterLocalInput|classSectionsRosterInput)$/, 'cur-roster', '📎 어떤 명렬을 올릴까요?'],
    [/^courseCheckPriorInput$/, 'cur-prior', '📎 어떤 수강 신청 자료를 올릴까요?'],
];
export function curUploadKind(inp) {
    const hit = CUR_UPLOADS.find(([re]) => re.test(inp.id || ''));
    if (!hit) return '';
    inp.dataset.suggestTitle = hit[2];
    return hit[1];
}


let cachedVer = '';
let pendingRestore = '';   // ⚙ 설정 → 내 자료에서 고른 교육과정 PC 백업 이름(교육과정 C1) — 다음에 여는 교육과정 칸이 되살림

const curUrl = (restore = '') => `/curriculum/index.html${restore ? `?desk_restore=${encodeURIComponent(restore)}` : ''}`;

// 교육과정 PC 백업으로 되살리기(교육과정 C1): 교육과정 칸을 새로 열어 그 안에서 앱의 확인 창으로 묻고 되살림.
// 열려 있던 칸은 닫음(옛 자료를 든 칸이 나중에 덮어쓰지 않게).
export function openCurriculumRestore(name) {
    if (IS_WEB) return openDataWindow(helperPage(curUrl(name)), 'td-curriculum', '교육과정');
    closeTab('curriculum');
    pendingRestore = name;
    showView('curriculum');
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
            if (IS_WEB) {
                // 웹 화면(웹 게시 H2): 교육과정 자료(IndexedDB)는 PC 화면 브라우저 저장소에 있어 웹 화면 안 칸에서는
                // 안 보임(제3자 저장소 분리) → 같은 자료가 보이는 따로 창으로 엶
                const url = helperPage('/curriculum/index.html');
                clear(pane, el('div.cur-bar', el('div.cur-bar-left', el('b', '교육과정 관리'))),
                    emptyState('교육과정 자료는 이 PC 브라우저에 있어서 따로 창에서 열려요.', {
                        label: '교육과정 창 열기', onClick: () => openDataWindow(url, 'td-curriculum', '교육과정'),
                        hint: '창을 닫아도 자료는 그대로예요.' }));
                return;
            }
            const restore = pendingRestore;
            pendingRestore = '';
            const frame = el('iframe.cur-frame', {
                src: curUrl(restore),
                title: '교육과정 관리',
                onload: () => { try { hookUploads(frame.contentDocument, curUploadKind); } catch { /* 다른 주소면 건너뜀 */ } },
            });
            const bar = el('div.cur-bar',
                el('div.cur-bar-left',
                    el('b', '교육과정 관리'),
                    verEl,
                    el('span.small.muted.cur-note', '로컬 작업은 이 PC 에 저장 · 웹 수강신청 로그인 시 온라인 연동')),
                el('div.cur-bar-acts',
                    el('button.btn.small', {
                        type: 'button',
                        title: '교육과정 화면만 다시 불러오기',
                        onclick: () => {
                            try { frame.contentWindow?.location.reload(); }
                            catch { frame.src = '/curriculum/index.html'; }
                        },
                    }, '↻ 새로고침'),
                    el('button.btn.small', {
                        type: 'button',
                        title: '넓은 화면이나 인쇄가 필요할 때 새 창으로 열기 (같은 자료를 공유합니다)',
                        onclick: () => window.open('/curriculum/index.html', '_blank'),
                    }, '↗ 새 창에서 열기')));
            clear(pane, bar, frame);
            if (!cachedVer) {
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

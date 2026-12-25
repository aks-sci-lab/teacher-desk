// ⚡ 찾기(Ctrl+K)에 '할 수 있는 일'·'설정' (12-08 갤럭시·아이폰식 사용성 점검 ①, 선생님 '묶음 1 작게 바로'):
// 폰 검색처럼 낱말을 치면 자료보다 먼저 '조퇴증 쓰기'·'시간표 열기'·'설정 › 텔레그램' 같은 줄이 나오고, 누르면 바로 그 일.
// 고르는 법은 자료 찾기와 같음: 띄어 쓴 낱말이 모두 이름·낱말 목록에 들어 있어야 함(대소문자 무시). 화면에 없는 기능은 넣지 않음.
import { el, toast, todayIso } from '../ui.js';
import { icon } from '../icons.js';
import { menuList, showView } from '../shell.js';
import { msgDock } from '../msgdock.js';
import { openDock } from '../aidock.js';
import { openForm } from './passes.js';
import { openAbsenceForm } from './absence.js';
import { openEventPop } from '../eventpop.js';
import { openPaste, collectNow } from './inbox.js';
import { openFolderWin, openSettings, settingsIndex } from '../lazyviews.js';   // 업무 폴더·설정 화면은 처음 열 때 받음 (12-11)

const MAX_ACTS = 5;
const MAX_SETS = 3;

function focusTodo() {
    showView('today');
    setTimeout(() => document.querySelector('.todo-list input[type="text"], input[placeholder*="할 일 쓰기"]')?.focus(), 400);
}

// { ico, label, words, run } — words 는 이 일을 찾을 때 칠 만한 낱말(띄어 씀)
const ACTIONS = [
    { ico: 'passes', label: '조퇴증 쓰기', words: '조퇴 조퇴증 증 새 쓰기 써 발급 만들기', run: () => openForm({ kind: 'early' }) },
    { ico: 'passes', label: '외출증 쓰기', words: '외출 외출증 증 새 쓰기 써 발급 만들기', run: () => openForm({ kind: 'out' }) },
    { ico: 'attendance', label: '결석계 쓰기', words: '결석 결석계 결석신고서 신고서 새 쓰기 써 만들기', run: () => openAbsenceForm() },
    { ico: 'messenger', label: '새 쪽지 쓰기', words: '쪽지 메신저 쿨메신저 메시지 새 쓰기 써 보내기 답장', run: () => msgDock.newMemo() },
    { ico: 'timetable', label: '시간표 열기', words: '시간표 수업 교체 빈 시간 학사 열기 보기', run: () => showView('timetable') },
    { ico: 'lessons', label: '진도표 열기', words: '진도 진도표 차시 수업 자료 전자칠판 칠판 열기 보기', run: () => showView('lessons') },
    { ico: 'calendar', label: '달력 열기', words: '달력 일정 학사일정 한 달 주간 학사 열기 보기', run: () => showView('calendar') },
    { ico: 'calendar', label: '일정 더하기', words: '일정 달력 행사 회의 약속 새 더하기 추가 넣기 등록', run: () => openEventPop(null, { date: todayIso() }) },
    { ico: 'check', label: '할 일 쓰기', words: '할 일 할일 투두 새 쓰기 써 추가 더하기', run: focusTodo },
    { ico: 'plus', label: '받은 자료 붙여넣기', words: '붙여넣기 붙여 넣기 붙이기 공문 쪽지 글 복사', run: () => openPaste() },
    { ico: 'refresh', label: '지금 수집 (쪽지·공문 새로 읽기)', words: '수집 지금 새로 읽기 고침 가져오기 쿨메신저 에듀파인 공문 쪽지', run: () => collectNow() },
    { ico: 'files', label: '업무 폴더 창 열기', words: '업무 폴더 파일 탐색기 자료 찾기 열기', run: () => openFolderWin() },
    // 12-09 흐름 검토: Ctrl+K '정리' 가 설정만 찾던 것 → 🧹 정리 팝업을 바로 (업무 폴더 창도 옆에 같이 뜸)
    { ico: 'tidy', label: '정리 (정리 기다리는 파일·겹친 파일·되돌리기)', words: '정리 파일 정리 기다리는 파일 겹친 중복 같은 파일 여러 판 되돌리기 격리 옮기기 자동 정리 정리 도우미',
        run: async () => (await import('./tidypop.js')).openTidyPop() },
    // 에듀파인 화면(12-11 EF0, 품의 E1a 창을 옮김): 품의·공문 기안
    { ico: 'edufine', label: '에듀파인 화면 열기 (품의·공문 기안)', words: '에듀파인 품의 품의서 기안 기안문 공문 기안 구입 구매 물품 물건 사기 장바구니 바구니 견적 견적서 산출기초조사서 산출 학교회계',
        run: async () => (await import('./edufine.js')).openEdufine() },
    { ico: 'spark', label: 'AI 채팅 열기', words: 'ai 채팅 질문 묻기 물어보기 비서 대화', run: () => openDock({ hover: false, focus: true }) },
    { ico: 'search', label: '글자 크게·작게 하기', words: '글자 글씨 크기 크게 작게 확대 축소 화면 키우기 줄이기',
        run: () => toast('Ctrl 과 + 를 같이 누르면 글자가 커지고, Ctrl 과 - 는 작아져요. Ctrl 과 0 은 원래대로예요.', 'info', 9000) },
];

// 설정 묶음마다 이름·설명에 없는, 선생님이 칠 만한 낱말 (settings.js 의 묶음 id 기준)
const SET_WORDS = {
    general: '학교 학급 담임 이름 학년 반 전용 창 웹 화면 크롬 엣지 공통',
    menus: '메뉴 순서 숨기기 보이기 이름 바꾸기 왼쪽',
    collect: '수집 시각 주기 쿨메신저 에듀파인 공문 쪽지 폴더',
    folder: '업무 폴더 정리 자동 정리 파일 경로',
    schedule: '시간표 엑셀 학사일정 나이스 구글 캘린더 교시 시각',
    attendance: '학생 명단 출결 조퇴 외출 공유 페이지 증',
    telegram: '텔레그램 봇 토큰 폰 휴대폰 알림 연결',
    ai: 'ai 키 api 모델 claude gemini openai cli 요약 lm studio 가림',
    capture: '브라우저 확장 크롬 단축키 에듀파인 나이스 보내기',
    cloud: '드라이브 구글 동기화 여러 pc 암호화 복구 키',
    evalcloud: '평가 수행평가 태블릿 학생 firebase 계정',
    mydata: '내 자료 백업 용량 되살리기 지우기 학년도 키 토큰',
    update: '업데이트 새 버전 절전 사용 기록 로그 종료 끄기 도우미 고급',
};

const has = (hay, words) => words.every(w => hay.includes(w));

// 찾은 '할 수 있는 일' 줄: [{ ico, label, sub, run }] — 할 일 → 메뉴 열기 → 설정 차례
export async function findActions(q) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const acts = ACTIONS.filter(a => has(`${a.label} ${a.words}`.toLowerCase(), words))
        .map(a => ({ ico: a.ico, label: a.label, sub: '', run: a.run }));
    const menus = menuList().filter(m => m.on && m.id !== 'settings' && has(`${m.label} ${m.defaultLabel} 메뉴 열기 화면`.toLowerCase(), words))
        .map(m => ({ ico: m.id, label: `${m.label} 열기`, sub: '메뉴', run: () => showView(m.id) }));
    const sets = (await settingsIndex().catch(() => [])).filter(g => has(`설정 ${g.title} ${g.desc} ${SET_WORDS[g.id] || ''}`.toLowerCase(), words))
        .slice(0, MAX_SETS)
        .map(g => ({ ico: 'settings', label: `설정 › ${g.title}`, sub: g.desc, run: () => openSettings(g.id, q) }));
    return [...[...acts, ...menus].slice(0, MAX_ACTS), ...sets];
}

// 찾기를 막 열어 아직 아무것도 안 쳤을 때 보여 줄 일 몇 개 (12-25: 빈칸이라 무엇을 칠 수 있는지 몰랐던 것)
const STARTERS = ['조퇴증 쓰기', '새 쪽지 쓰기', '일정 더하기', '할 일 쓰기', '시간표 열기', '업무 폴더 창 열기'];
export const starterActions = () => STARTERS.map(name => ACTIONS.find(a => a.label === name)).filter(Boolean)
    .map(a => ({ ico: a.ico, label: a.label, sub: '', run: a.run }));

// 찾기 결과 맨 위 '할 수 있는 일' 줄들 (search.js 의 묶음 칸 안에 넣음). nav: 결과 팝업 닫기를 감싼 함수
export function actionList(acts, nav = fn => fn) {
    return el('ul.list.sr-list.sr-acts', acts.map(a => el('li.sr-row.sr-act', {
        role: 'button', tabIndex: 0, title: '누르면 바로 합니다',
        onclick: nav(a.run), onkeydown: e => { if (e.key === 'Enter') nav(a.run)(); } },
        el('div.sr-row-top', el('span.sr-act-ico', icon(a.ico) || icon('open')), el('span.ttl', a.label),
            a.sub ? el('span.sr-act-sub', a.sub) : null))));
}

// 시작: 화면 틀 → 각 기능 등록 → 상태 불러오기 → 주기적으로 새로 고침
import { guarded, toast } from './ui.js';
import { showView, setBadge, applyLayout, setLayout, getLayout, orderViews, on, emit } from './shell.js';
import { statusItem, setStatus, pollLogs } from './statusbar.js';
import { loadState, loadStudents } from './store.js';
import { setupAiAlert, showAiAlert } from './aialert.js';
import { stillActive, claim, watchWindow } from './singleton.js';
import { initPasses, printPass } from './views/passes.js';
import { initAbsences } from './views/absence.js';
import './views/attendance.js';
import { initInbox, collectNow } from './views/inbox.js';
import { initCalendar } from './views/calendar.js';
import { initTimetable } from './views/timetable.js';
import './views/today.js';
import './views/week.js';
import './views/neisfill.js';
import './views/examlock.js';
import './views/cooltest.js';
import './views/hwpcheck.js';   // E1 한컴 확인용 파일 (개발 중 기능)
import { initQuickSearch, focusQuickSearch } from './views/search.js';
import './views/documents.js';
import './views/lessons.js';   // 12-24 왼쪽 메뉴 [수업]: 진도표
import './views/edufine.js';   // 12-11 EF0 왼쪽 메뉴 [에듀파인]: 품의·공문 기안을 한 화면에
import './views/curriculum.js';
import './examconsent.js';   // 공유 준비 ③ 평가 채점 AI 처음 쓸 때 동의
// 평가·업무 폴더·설정·메신저·학사 화면은 자리표만 등록하고 처음 열 때 받음 (12-11 '켤 때 화면 나눠 받기')
import { openSettings } from './lazyviews.js';
import { cloudLine } from './views/cloud.js';
import { maybeStartSetup } from './views/setup.js';
import { api } from './api.js';
import { showUpdateFailed } from './update.js';
import { maybeShowWhatsNew } from './whatsnew.js';
import { maybeShowStartNote } from './startnote.js';
import './aidock.js';
import './docwin.js';    // 0.6.136 떠 있는 문서 창
import './uploadpick.js';  // 파일 올리는 곳 업무 폴더 추천 (선생님 2026-12-07)
import './sendbar.js';   // 위쪽 탭 막대의 '열린 창' 탭(12-09 안 A) · 끄는 동안 놓을 곳
import './msgnotify.js';  // 0.6.145 왼쪽 💬 메신저 칸 · 새 쪽지 알림
import './leftmenu.js';   // 0.6.163 왼쪽 세로 메뉴: 접기·하위 메뉴·접힌 칸 팝업
import './goback.js';     // 12-08 마우스 뒤로 단추·Alt+← = 맨 위 팝업 닫기 → 바로 전 메뉴
import './pagemotion.js';   // 12-21 P4 2차 칸 떠오름·굴리면 작아지는 큰 제목

// 12-09 메뉴 6개: 브리핑·학사·수업(id 'lessons', 12-24 모두에게)·문서 작성·교육과정·평가 — 없는 id 는 건너뜀
// 12-11 EF0: 문서 작성 다음에 에듀파인(7개, 설정 '메뉴'에서 끌 수 있음)
orderViews(['today', 'messenger', 'inbox', 'calendar', 'timetable', 'attendance', 'classroom', 'lessons', 'search', 'documents', 'edufine', 'files', 'curriculum', 'exam', 'neis-fill', 'settings']);

// 12-08 디자인 D1: 화면 맨 아래 파란 상태 줄 — 왼쪽 쿨메신저·수집·안 읽은 쪽지, 오른쪽 AI·버전 (연결이 끊기면 줄 전체가 빨강)
const connItem = statusItem('conn', { title: '업무 데스크 프로그램 연결 상태' });
statusItem('cool', { title: '쿨메신저 쪽지 읽기', onclick: () => openSettings('cool') });
statusItem('collect', { title: '누르면 지금 수집', onclick: collectNow });
statusItem('unread', { title: '받은 쪽지 = 안 읽은 쪽지 + 할 일이 남은 쪽지 · 누르면 💬 메신저 칸', onclick: () => import('./msgdock.js').then(m => m.msgDock.open()) });
on('memo-unread', n => setStatus('unread', n ? `받은 쪽지 ${n > 99 ? '99+' : n}` : ''));
// 0.6.42 위쪽 막대에는 연결·수집·업데이트만. 나머지(텔레그램·드라이브·새 자료·기록)는 개발자 모드에서만
statusItem('telegram', { dev: true, title: '텔레그램 설정', onclick: () => openSettings('telegram') });
statusItem('cloud', { dev: true, title: '드라이브 여러 PC 이어 쓰기', onclick: () => openSettings('cloud') });
setupAiAlert(statusItem);
statusItem('update', { title: '새 버전이 있습니다. 누르면 업데이트합니다', onclick: showUpdateFailed });
statusItem('new', { dev: true, title: '받은 자료 = 안 읽은 것 + 할 일이 남은 것', onclick: () => import('./views/search.js').then(m => m.searchItems()) });
statusItem('log', { dev: true, title: '수집·오류 기록 보기/숨기기', onclick: () => setLayout({ bottomVisible: !getLayout().bottomVisible }) });
setStatus('log', '기록');
import('./asks.js');   // 12-09 확인해 주실 것(개발자 모드만): 답은 이 PC data/asks-answers.json 에만
statusItem('ai', { right: true, title: '업무자료 AI — 누르면 설정', onclick: () => openSettings('ai') });
statusItem('version', { right: true, title: '지금 버전' });
const AI_NAMES = { local: 'LM Studio', claude_cli: 'Claude', gemini_cli: 'Gemini', codex_cli: 'Codex', agy_cli: 'Antigravity',
    openai: 'OpenAI', anthropic: 'Claude', gemini: 'Gemini', compat: 'OpenAI 호환' };
const statusBar = document.getElementById('statusbar');

let notifiedVersion = null, toldFailed = false;
function updateStatus(s) {
    setStatus('conn', '', '업무 데스크 프로그램 연결됨');
    connItem.classList.remove('bad');
    statusBar.classList.remove('bad');
    document.body.classList.toggle('dev', !!s.settings.dev_mode);   // 0.6.42 개발자 모드 (⚙ 설정 › 업데이트 의 '지금 버전' 글자를 7번)
    const last = s.last_run ? s.last_run.finished_at.slice(11, 16) : '없음';
    const watch = s.watch && s.watch.enabled && s.watch.running ? '실시간 감시 · ' : '';
    const nextAt = String(s.next_collect || '').replace(/^오늘\s*/, '');
    setStatus('collect', `수집 ${last}${nextAt ? ` · 다음 ${nextAt}` : ''}`, `${watch}마지막 수집 ${last} · 다음 ${s.next_collect || '-'} · 누르면 지금 수집`);
    const st = s.settings;
    const coolSet = !!(st.coolmessenger_name || st.coolmessenger_path);
    const coolErr = coolSet && /쿨메신저|쪽지/.test((runStats(s.last_run).errors || []).join(' '));
    setStatus('cool', !coolSet ? '쿨메신저 설정 전' : coolErr ? '쿨메신저 못 읽음' : '쿨메신저 연결됨',
        !coolSet ? '쿨메신저를 아직 고르지 않았어요 — 누르면 설정' : coolErr ? '지난 수집에서 쿨메신저 쪽지를 읽지 못했어요 — 누르면 설정' : '쿨메신저 쪽지를 읽고 있어요');
    statusClass('cool', coolSet && !coolErr ? 'ok' : 'off');
    setStatus('ai', st.ai_enabled ? `AI: ${AI_NAMES[st.ai_work_provider] || st.ai_work_provider}` : 'AI 꺼짐');
    showAiAlert(s.ai_alert, setStatus);
    setStatus('version', s.version || '');
    setStatus('telegram', `텔레그램 ${s.telegram.linked ? '연결됨' : s.settings.telegram_token_set ? '연결 대기' : '꺼짐'}`, s.telegram.status);
    const up = s.update;   // 새 배포가 있으면 아래 막대에 알림 (누르면 업데이트)
    const failed = up?.failed;
    setStatus('update', failed ? `⚠ 업데이트 안 됨 · ${failed.version}` : up && up.available ? `⬆ 새 버전 ${up.latest} · 업데이트` : '',
        failed ? '업데이트하지 못했습니다. 누르면 까닭을 보고 다시 할 수 있습니다' : '새 버전이 있습니다. 누르면 업데이트합니다');
    if (failed && !toldFailed) {
        toldFailed = true;
        toast(`${failed.version} 으로 업데이트하지 못했습니다. 아래 막대의 ⚠ 를 누르면 까닭이 보입니다.`, 'error', 12000);
    } else if (up && up.available && up.latest !== notifiedVersion) {
        notifiedVersion = up.latest;
        toast(`새 버전 ${up.latest} 이 나왔습니다. 아래 막대의 ⬆ 를 누르면 업데이트합니다.`, 'info', 9000);
    }
    setStatus('cloud', cloudLine(s.cloud), s.cloud?.message || '');
    cloudNotice(s.cloud);
    setStatus('new', `받은 자료 ${s.counts.new_items}`);   // 12-09 규칙 11: 안 읽은 것 + 할 일 남은 것
    setBadge('inbox', s.counts.new_items);
}
// 드라이브(0.5.96): 자료를 통째로 받아 바꿨으면 화면을 새로 고치고, 읽기 전용·고르기 필요는 한 번 알림
let cloudReload = null, cloudMode = null;
function cloudNotice(c) {
    if (!c) return;
    if (cloudReload !== null && c.reload !== cloudReload) {
        toast('드라이브에서 최신 자료를 받아 화면을 새로 고칩니다', 'info', 4000);
        setTimeout(() => location.reload(), 1200);
    }
    cloudReload = c.reload;
    if (c.mode !== cloudMode && (c.mode === 'readonly' || c.mode === 'conflict')) {
        toast(c.mode === 'readonly'
            ? `${c.holder?.pc_name || '다른 PC'} 에서 쓰는 중이라 이 PC 는 읽기 전용입니다. 아래 막대의 ☁ 를 누르면 바꿀 수 있습니다.`
            : '드라이브 자료와 이 PC 자료가 둘 다 바뀌었습니다. 아래 막대의 ☁ 를 눌러 어느 쪽을 쓸지 고르세요.', 'info', 12000);
    }
    cloudMode = c.mode;
}
on('state', updateStatus);
function runStats(run) { try { return JSON.parse(run?.stats || '{}'); } catch { return {}; } }
function statusClass(id, cls) {
    const n = statusBar.querySelector(`.sb[data-id="${id}"]`);
    if (n) { n.classList.toggle('ok', cls === 'ok'); n.classList.toggle('off', cls === 'off'); }
}

let lastRunId = null;
let lastPass = null;
let lastAbsence = null;
let lastManualEvents = null;
const seenPrintRequests = new Set();
const silentPrintId = new URLSearchParams(location.search).get('silent-print');
function showPrintRequests(s) {
    const p = (s.print_requests || [])[0];
    if (p && !seenPrintRequests.has(p.id)) {
        seenPrintRequests.add(p.id);
        emit('telegram-print-request', p);
    }
}
// 15초마다 상태 읽기. 앞 읽기가 안 끝났으면 건너뛰고(느린 PC 에서 겹쳐 쌓이지 않게), 창이 숨어 있으면 1분에 한 번
// (멈추지는 않음: 텔레그램 인쇄 요청은 계속 받아야 함). 아래 '기록' 칸은 펼쳐 둘 때만 읽음
let ticking = false, lastTick = 0;
const logsShown = () => !!getLayout().bottomVisible;
const tick = async () => {
    if (ticking || (document.hidden && Date.now() - lastTick < 60000)) return;
    ticking = true;
    lastTick = Date.now();
    try {
        const s = await loadState(10000);
        if (!silentPrintId && !stillActive(s.ui)) return;   // 다른 창이 쓰는 중이면 이 창은 멈춤
        if (!silentPrintId) showPrintRequests(s);
        // 예약 수집·텔레그램 수집이 끝났거나 텔레그램으로 증을 발급했거나 텔레그램에서 일정을 더했·취소했으면 목록을 새로 고침 (한 번만)
        const passChanged = lastPass !== null && s.counts.passes !== lastPass;
        const eventsChanged = lastManualEvents !== null && s.counts.manual_events !== lastManualEvents;
        if ((s.last_run && lastRunId !== null && s.last_run.id !== lastRunId) || passChanged || eventsChanged) emit('data-changed');
        if (passChanged) emit('passes-changed');
        if (lastAbsence !== null && s.counts.absences !== lastAbsence) emit('absences-changed');
        lastRunId = s.last_run ? s.last_run.id : 0;
        lastPass = s.counts.passes;
        lastAbsence = s.counts.absences;
        lastManualEvents = s.counts.manual_events;
    } catch (e) {
        if (e?.timeout) return;   // 답이 늦을 뿐(수집 중 등): 다음 차례에 다시
        const again = e?.status === 401;   // 프로그램은 다시 켜졌고 이 화면만 옛것(점검 94)
        setStatus('conn', again ? '○ 프로그램이 다시 켜졌어요 — 이 화면을 새로 고침(F5)해 주세요' : '○ 연결 끊김 — 업무 데스크를 다시 켜 주세요(start-desk.bat)',
            again ? 'F5 를 누르면 이어서 쓸 수 있어요' : '업무 데스크 프로그램이 꺼져 있습니다');
        connItem.classList.add('bad');
        statusBar.classList.add('bad');
    } finally {
        ticking = false;
    }
    if (logsShown()) pollLogs();
};
let logsWas = false;
on('layout', l => { const v = !!l?.bottomVisible; if (v && !logsWas) pollLogs(); logsWas = v; });   // 기록 칸을 펼치면 바로 채움

guarded(async () => {
    if (!silentPrintId) { watchWindow(); await claim(); }   // 나중에 연 창이 이김
    const s = await loadState();
    const saved = s.settings.layout || {};
    // 0.5.13: 아래 기록 패널은 기본으로 숨김 (예전 설정도 한 번 숨김, 다시 켜면 그대로)
    if (saved.v !== 2) applyLayout({ ...saved, bottomVisible: false, v: 2 });
    else applyLayout(saved, false);
    lastRunId = s.last_run ? s.last_run.id : 0;
    lastAbsence = s.counts.absences;
    lastManualEvents = s.counts.manual_events;
    await Promise.all([loadStudents(), initPasses(), initAbsences(), initInbox(), initCalendar(), initTimetable()]);
    if (!silentPrintId) showPrintRequests(s);
    showView(document.getElementById('app')?.dataset.view || 'today');   // 켜지는 사이에 다른 메뉴를 눌렀으면 그 메뉴로 (12-28)
    // 첫 실행이면 설정 도우미를 열고, 이미 설정해 쓰던 선생님께는 한 번만 안내 (0.5.79)
    if (!silentPrintId) guarded(() => maybeStartSetup(s.settings))();
    if (!silentPrintId) maybeShowWhatsNew();   // 0.6.178 업데이트 뒤 처음 켤 때 바뀐 점
    if (!silentPrintId) maybeShowStartNote();  // 깨진 설정·자료 파일을 되살려 켰으면 안내 (확인할 때까지 켤 때마다)
    if (logsShown()) pollLogs();
    if (silentPrintId && /^\d+$/.test(silentPrintId)) {
        window.addEventListener('afterprint', () => {
            api.post(`/api/print-requests/${silentPrintId}/complete`, {})
                .then(() => window.close())
                .catch(e => toast(`인쇄는 끝났지만 요청을 마무리하지 못했습니다: ${e.message}`, 'error', 10000));
        }, { once: true });
        const pass = await api.get(`/api/passes/${silentPrintId}`);
        await printPass(pass, 2);
    } else {
        setInterval(tick, 15000);
    }
})();

// 안내가 덮였던 창에서 [이 창에서 쓰기]를 누르면 그동안 바뀐 자료를 다시 불러옴
window.addEventListener('desk-reclaimed', () => { emit('data-changed'); emit('passes-changed'); emit('absences-changed'); });

initQuickSearch();   // 0.6.95 위쪽 '찾기': 화면 이동 없이 검색어만 바로 입력 → 결과는 이동 가능한 팝업

window.addEventListener('keydown', e => {
    // Ctrl+K: 위쪽 검색창에 커서 바로 위치 (화면 이동 없음)
    // 0.6.177: 한글 입력 중엔 e.key 가 'ㅏ' 라 못 알아듣고 AI 채팅창에 글자가 들어가던 것 → 자판 자리(e.code)로도 봄
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyK' || e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        focusQuickSearch();
    }
});

// 0.6.177: 한글 엔진(28MB)을 앱을 켜고 한가할 때 미리 받아 둠 → [문서 작성]을 처음 열 때 빈 화면으로 기다리지 않게.
// 받지 못해도 조용히 넘어가고, 문서를 열 때 다시 받음(core.js loadRhwp 가 실패하면 다음에 다시 시도).
setTimeout(() => {
    const go = () => import('./hwp/core.js').then(m => m.loadRhwp()).catch(() => {});
    (window.requestIdleCallback || (f => setTimeout(f, 0)))(go, { timeout: 15000 });
}, 6000);

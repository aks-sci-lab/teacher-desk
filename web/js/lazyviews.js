// 켤 때 받는 화면 코드 줄이기 (선생님 2026-12-11 '켤 때 화면 나눠 받기'):
// 무거운 화면(평가·업무 폴더 창·설정·메신저·학사)은 켤 때 여기 작은 자리표만 메뉴에 등록하고, 진짜 화면 코드는 처음 열 때 받음.
// 두 번째부터는 브라우저가 이미 가진 것을 씀. 받지 못하면 알림만 띄우고, 다음에 누르면 다시 받음.
// 다른 파일은 이 화면들의 여는 함수(openSettings·openFolderWin 등)를 여기서 가져다 씀 — 진짜 파일을 직접 가져오면 다시 켤 때 받게 됨.
import { el, toast } from './ui.js';
import { registerView, on } from './shell.js';
import { msgDock } from './msgdock.js';
import { refreshTelegramBoxes } from './views/setfields.js';
import './views/folderwin.js';   // 업무 폴더 창 Esc(2KB)는 켤 때 등록해 두어야 팝업 Esc 보다 먼저 봄 — 예전과 같은 차례

// 한 번만 받는 함수. 실패하면 알기 쉬운 글로 바꿔 던지고(guarded 가 그대로 알림), 다음 부를 때 다시 받음
function lazy(load, what) {
    let p = null, mod = null;
    const get = () => (p ??= load().then(m => (mod = m), e => {
        p = null;
        throw new Error(`${what} 화면을 불러오지 못했어요: ${e.message || e}`);
    }));
    get.now = () => mod;
    return get;
}
// 받은 뒤에는 예전처럼 바로 부름 (메뉴를 다시 열 때 탭 되살리기·돌려주는 값이 예전과 같은 차례로). 처음만 받은 뒤
function use(get, fn, { view = '' } = {}) {
    const m = get.now();
    if (m) return fn(m);
    return get().then(x => { if (!view || onView(view)) return fn(x); }).catch(showErr);
}
const showErr = e => toast(e.message || String(e), 'error', 6000);
// 받는 동안 다른 메뉴로 옮겼으면 그 메뉴를 그대로 둠 (받은 뒤 화면이 저절로 되돌아가지 않게)
const onView = id => document.getElementById('app')?.dataset.view === id;

// ---- ✅ 평가 (exam.js 와 평가 작업대·평가 홈·계획서 — 사이 코드가 함께 160KB 남짓)
const examMod = lazy(() => import('./views/exam.js'), '평가');
registerView({ id: 'exam', icon: '평가', label: '평가', noSide: true, renderSide() {},
    open: () => use(examMod, m => m.openExam(), { view: 'exam' }) });
// 진도표의 평가 줄 [평가에서 열기]: 그 영역에 붙은 평가로 바로
export const openExamArea = area => use(examMod, m => m.openExam({ area }));

// ---- 📂 업무 폴더 창·파일 탐색기 (files.js)
const filesMod = lazy(() => import('./views/files.js'), '업무 폴더');
export const openFiles = (...a) => use(filesMod, m => m.openFiles(...a));
export const openFolderWin = (...a) => use(filesMod, m => m.openFolderWin(...a));
registerView({ id: 'files', icon: '📁', label: '파일 탐색기', noSide: true, noMenu: true, renderSide() {}, open: openFiles });

// ---- ⚙ 설정 (settings.js)
const settingsMod = lazy(() => import('./views/settings.js'), '설정');
export const openSettings = (...a) => use(settingsMod, m => m.openSettings(...a));
// 찾기(Ctrl+K)의 '설정 ›' 줄: 설정 묶음 이름·설명 (처음 찾을 때 받음)
export const settingsIndex = () => settingsMod().then(m => m.settingsIndex());
registerView({
    id: 'settings', icon: '⚙', label: '설정', bottom: true, noSide: true,
    renderSide(body) {
        body.append(el('ul.list',
            el('li', { onclick: () => openSettings() }, el('span.ttl', '설정 열기')),
            el('li', { onclick: () => import('./views/setup.js').then(m => m.openSetup()).catch(showErr) }, el('span.ttl', '설정 도우미'))));
    },
    open: () => use(settingsMod, m => m.openSettings(), { view: 'settings' }),
});
// 설정 도우미(첫 실행)의 텔레그램 상태 칸도 연결 상태가 바뀌면 다시 그림 — 설정 화면을 열기 전에도
on('state', () => refreshTelegramBoxes());

// ---- 💬 메신저 (messenger.js 와 쪽지 쓰기·첨부·대화 보기). 왼쪽 💬 칸이 처음 열릴 때 받음 (칸을 고정해 두었으면 켤 때 바로)
let msgr = null;
const msgrMod = lazy(() => import('./views/messenger.js').then(m => (msgr = m)), '메신저');
export const showMemo = async (...a) => (msgr || await msgrMod()).showMemo(...a);   // 실패는 부른 곳(guarded)이 알림
// 메신저가 눈앞에 있는지 (새 쪽지 알림을 띄울지). 다른 곳(문서 창 등)이 messenger.js 를 먼저 받았어도 맞게: 칸 안에 그려져 있고 칸이 보이면
export const messengerOnScreen = () => (msgr ? msgr.messengerOnScreen() : msgDock.isShown() && !!msgDock.body.firstElementChild);
registerView({ id: 'messenger', icon: '💬', label: '메신저', popup: true, noSide: true, noMenu: true, renderSide() {},
    open: () => use(msgrMod, m => m.openMessenger()) });
// messenger.js 가 들어오면 칸 단추(setHandlers)를 진짜 것으로 바꿈. 그 전에 칸이 열렸으면 받은 뒤 그 칸에 그림
msgDock.setHandlers({
    onShow: () => msgrMod().then(() => { if (msgDock.isShown()) msgDock.open({ hover: true }); }).catch(showErr),
    openMemo: it => msgrMod().then(m => m.openMemoNote(it)).catch(showErr),
    newMemo: () => msgrMod().then(() => msgDock.newMemo()).catch(showErr),
});

// ---- 🏫 학사 (classroom.js 와 자리·투표·기록·우리 반 오늘)
let classView = null;
const classMod = lazy(() => import('./views/classroom.js').then(m => ((classView = m.view), m)), '학사');
export const openClassroom = (...a) => use(classMod, m => m.openClassroom(...a));
registerView({
    id: 'classroom', icon: '🏫', label: '학사',
    noSide: () => !classView || classView.noSide(),   // 첫 화면은 자리 배치도를 넓게(목록 칸 없이)
    renderSide: (body, actions) => classView?.renderSide(body, actions),
    open: () => use(classMod, () => classView.open(), { view: 'classroom' }),
});

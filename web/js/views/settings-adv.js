// ⚙ 설정 › 고급 칸의 작은 창들 (2026-12-25 네 칸): 업데이트 · 학교 공통 설정 · 문제 해결 (여러 PC 는 cloud.js, 이 PC 안의 AI 는 settings-ai.js)
import { api } from '../api.js';
import { el, clear, toast, guarded, download, askConfirm, todayIso } from '../ui.js';
import { devViews, showView } from '../shell.js';
import { store } from '../store.js';
import { checkUpdate, startUpdate } from '../update.js';
import { openSetup } from './setup.js';
import { openShareExport, openShareImport } from './share.js';
import { item, line, switchLine, actLine, autoFields } from './setfields.js';

// 0.6.42 개발자 모드: '지금 버전' 글자를 3초 안에 7번 누르면 켜고 끔 (선생님 "개발자용 기능은 나만 보이게").
// 켜면 위쪽 막대에 텔레그램·드라이브·기록이 보이고, 아래 기록 칸을 쓸 수 있음. 이 PC 의 config.json 에만 저장.
let devTaps = [];
const devOnly = node => { node.classList.add('dev-only'); return node; };
const devTap = guarded(async () => {
    const now = Date.now();
    devTaps = [...devTaps.filter(t => now - t < 3000), now];
    if (devTaps.length < 7) return;
    devTaps = [];
    const on = !document.body.classList.contains('dev');
    await api.put('/api/settings', { dev_mode: on });
    document.body.classList.toggle('dev', on);
    toast(on ? '개발자 모드를 켰습니다 (이 PC 만)' : '개발자 모드를 껐습니다');
});

// 업데이트: 지금 버전·[새 버전 확인]·[지금 업데이트] (프로그램을 따로 끌 필요 없음)
export function updateBox(st) {
    const box = el('div');
    const draw = u => {
        const news = u?.available;
        const wrap = line('지금 버전', [st.version, u?.error ? '확인하지 못했어요' : news ? `새 버전 ${u.latest} 이 있어요` : u?.checked_at && '최신이에요'].filter(Boolean).join(' · '),
            news && u.portable && el('button.btn.small.primary', { type: 'button', onclick: startUpdate }, '지금 업데이트'),
            el('button.btn.small', { type: 'button', onclick: guarded(async () => draw(await checkUpdate())) }, '새 버전 확인'));
        Object.assign(wrap.querySelector('.set-lt'), { tabIndex: 0, onclick: devTap,
            onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); devTap(); } } });
        clear(box, wrap, u?.failed && el('p.small.set-bad', `${u.failed.version} 으로 업데이트하지 못했습니다. 까닭: ${u.failed.why}`), u?.error && el('p.small.set-bad', u.error),
            u && !u.portable && el('p.small.muted', '개발용 폴더라 화면에서 업데이트할 수 없습니다 (git 으로 받으세요).'));
    };
    draw(store.state?.update);
    return [
        box,
        switchLine('auto_update', '켤 때 새 버전 확인', '', '켤 때 새 버전이 있으면 자동으로 바꾼 뒤 다시 켭니다. 학생 명단·기록·설정은 그대로입니다.'),
        devOnly(item('개발 중 기능 나이스 실험',
            el('div.field', el('span', '개발 중 기능'), el('span.hint', '만들고 시험하는 중인 기능은 개발자 모드에서만 보입니다. 학교 PC 에서 확인이 끝나면 쓰는 화면에 단추로 옮깁니다.')),
            el('div.row', devViews().length
                ? devViews().map(v => el('button.btn.small', { type: 'button', onclick: () => showView(v.id, true) }, `${v.label} 열기`))
                : el('span.small.muted', '지금은 없습니다.')))),
        devOnly(switchLine('agent_use', '여러 일 한 번에 맡기기', 'AI 채팅창 · 시험 중',
            "'내일 3시 협의회 일정 넣고, 서마루 선생님께 쪽지 보내 줘'처럼 두 가지 넘게 시키면 할 일을 카드로 나누어 보여 줍니다. 고른 것만 넣습니다. 오늘 일정·할 일과 열어 둔 자료가 이름을 가린 채 쓰는 AI 로 갑니다.")),
    ];
}

// 학교 공통 설정 파일 (0.5.92): 같은 학교 선생님께 나눠 줄 때
export const commonBox = () => [
    actLine('내보내기', '다른 선생님께 줄 파일', '만들기', openShareExport),
    actLine('불러오기', '받은 파일', '고르기', () => openShareImport()),
    el('p.small.muted', '학교 이름·교시·학사일정·전체 시간표만 담겨요. 학생 명단·비밀값·쪽지·공문은 안 담겨요.'),
];

export const fixBox = (st, pane, tab) => [
    actLine('사용 기록 받기', '최근 3일. 고장을 알릴 때 보내 주세요', '받기', async () => {
        const res = await api.get('/api/logs/usage?days=3');
        download(await res.blob(), `teacher-desk-log-${todayIso()}.txt`);
    }),
    actLine('설정 도우미', '처음 물어본 것을 차례로 다시', '열기', () => { tab.close(); openSetup(); }),   // 도우미는 작업 탭이라 이 창이 남으면 가려짐
    actLine('앱 종료', '브라우저를 닫아도 뒤에서 계속 돌아요', '종료', async () => {
        if (!(await askConfirm('업무 데스크를 종료할까요? 자동 수집·텔레그램·수업 알림도 멈춥니다.', { title: '업무 데스크 종료', ok: '종료', danger: true }))) return;
        await api.post('/api/shutdown', {});
        toast('업무 데스크를 종료했습니다. 다시 쓰려면 start-desk.bat을 실행하세요.');
    }, { danger: true }),
    autoFields(
        ['app_window', () => switchLine('app_window', '전용 창으로 열기', '다음에 켤 때부터', '주소창 없는 전용 창(크롬, 없으면 엣지)으로 엽니다. 끄면 기본 브라우저의 새 탭으로 엽니다.')],
        ['ui_web', () => switchLine('ui_web', '화면을 웹에서 받기', '다음에 켤 때부터', '화면만 웹 주소에서 받고, 학생 기록·파일은 지금처럼 이 PC 에만 둡니다. 인터넷이 안 되거나 웹에 맞는 화면이 없으면 저절로 이 PC 화면으로 엽니다.')],
        ['usage_log', () => switchLine('usage_log', '사용 기록 남기기', '', '무엇을 언제 했는지(누른 메뉴·텔레그램 명령·수집·AI·오류와 걸린 시간)만 이 PC 의 data/logs 에 남깁니다. '
            + '쪽지·공문 내용, 사유, 보낸 글은 남기지 않고 학생 이름은 가립니다. 텔레그램에서 \'로그\' 를 보내면 파일로 받습니다. 모두 10MB 까지, 오래된 것부터 지웁니다.')]),
];

// 화면이 PC 의 업무 데스크(도우미)와 이어지는 방법 한 곳 (웹 게시 H2).
// - PC 화면(http://127.0.0.1:포트): 도우미가 화면 HTML 에 토큰을 심어 줌 → 지금과 똑같이 같은 주소로 요청.
// - 웹 화면(공식 웹 주소): 토큰이 없으므로 도우미의 /open 이 주소 '#' 뒤에 실어 준 토큰을 받아
//   이 탭에만(sessionStorage) 두고 주소창에서 바로 지움. 요청은 http://127.0.0.1:포트 로 보냄.
//   도우미가 다시 켜져 토큰이 바뀌면(401) /open 으로 다시 받음.
const DEFAULT_PORT = 8770;
export const PORT_KEY = 'desk.link.port';      // 포트는 비밀이 아니라 다음에 열 때도 쓰게 localStorage
export const TOKEN_KEY = 'desk.link.token';    // 토큰은 이 탭에만 (탭을 닫으면 사라짐)
const REPAIR_KEY = 'desk.link.repairAt';
export const HOME_KEY = 'desk.link.home';     // 업무 데스크가 스스로 연 브라우저(전용 창)라는 표시 — 교육과정·채점 자료가 있는 곳

// 화면 HTML 의 토큰 칸: 도우미가 준 화면이면 진짜 토큰, 웹 주소에서 받은 그대로면 자리표(__DESK_TOKEN__)
export function isWebMeta(meta) {
    return !meta || /^__[A-Z_]+__$/.test(meta);
}

export function validPort(v) {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1024 && n <= 65534 ? n : null;   // 채점 앱이 포트+1 을 쓰므로 65534 까지
}

// 주소 '#' 뒤에서 desk-token·desk-port·desk-home 만 꺼내고, 나머지 '#' 내용은 그대로 남김
export function takeLink(hash) {
    const raw = String(hash || '').replace(/^#/, '');
    if (!raw.includes('desk-token=') && !raw.includes('desk-port=')) return { token: '', port: null, home: false, rest: hash || '' };
    const params = new URLSearchParams(raw);
    const token = params.get('desk-token') || '';
    const port = validPort(params.get('desk-port'));
    const home = params.get('desk-home') === '1';
    params.delete('desk-token');
    params.delete('desk-port');
    params.delete('desk-home');
    const left = params.toString();
    return { token: /^[A-Za-z0-9_-]{16,128}$/.test(token) ? token : '', port, home, rest: left ? `#${left}` : '' };
}

// 웹 게시 H4: 처음 웹 화면으로 옮길 때 넘겨줄 브라우저 저장값은 **데스크 화면 것만**.
// 같은 주소(127.0.0.1:포트)를 쓰는 교육과정 앱(교사 로그인·작업 자료)·학생 화면 미리 보기 등의 값은 넘기지 않음.
// 데스크 값은 'desk.' 로 시작(연결 정보 desk.link.* 는 뺌) + 이름 규칙 전에 생긴 옛 이름 몇 개.
// desk/window.py HANDOFF_OLD_KEYS 와 같게 둠 (tests/test_window.py 가 확인).
export const HANDOFF_OLD_KEYS = ['hwpAutoSave', 'hwpShrinkPictures', 'td-hwp-shelf', 'td-hwp-shelf-list', 'td.brief.notesOpen', 'td-mpop-pos', 'td-mpop-pos-size', 'td-mrel-open'];
export function isHandOffKey(k) {
    if (typeof k !== 'string' || !k || k.length > 200 || k.startsWith('desk.link.')) return false;
    return k.startsWith('desk.') || HANDOFF_OLD_KEYS.includes(k);
}

// 웹에 올린 판별 화면 주소(/v/0.6.190/…)에서 판 번호. 판 주소가 아니면(PC 화면·시험용 사이트) null (웹 게시 H3)
export function builtVersion(pathname) {
    const m = /^\/v\/([0-9][0-9A-Za-z.-]{0,30})(\/|$)/.exec(pathname || '');
    return m ? m[1] : null;
}

// 판 번호 크기 비교 ('0.6.190' > '0.6.99'). 앞이 크면 1
export function compareVersion(a, b) {
    const pa = String(a || '').split(/[^0-9]+/).filter(Boolean).map(Number);
    const pb = String(b || '').split(/[^0-9]+/).filter(Boolean).map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d) return d > 0 ? 1 : -1;
    }
    return 0;
}

// 도우미에게 토큰을 다시 받으러 가는 주소 (돌아올 경로는 지금 경로만, 도우미가 한 번 더 거름)
export function pairUrl(base, path) {
    const next = /^\/[A-Za-z0-9._~/-]{0,200}$/.test(path || '') && !String(path).includes('//') ? path : '/';
    return `${base}/open?next=${encodeURIComponent(next)}`;
}

// 빠른 배포 U0: 화면 본체(main.js)를 불러오다 실패하면(웹에 올린 파일이 빠졌거나 인터넷이 끊김) 빈 화면 대신 안내 (web/js/boot.js)
export const LOAD_FAIL_TITLE = '화면을 불러오지 못했어요';
export function loadFailLines(isWeb) {
    return isWeb ? [
        '웹에서 화면 파일을 받다가 멈췄어요. 인터넷이 잠깐 끊겼거나 새 화면을 올리는 중일 수 있어요.',
        '[다시 시도]를 누르거나, 지금 바로 쓰시려면 [PC 화면으로 열기]를 눌러 주세요. 기록은 PC 에 그대로 있어요.',
    ] : [
        '화면 파일을 불러오다 멈췄어요. [다시 시도]를 눌러도 같으면 업무 데스크를 껐다 켜 주세요.',
    ];
}

// load() 가 실패하면 오류를 개발자 도구에 남기고 onFail(오류) 을 부름. 됐으면 true
export async function loadScreen(load, onFail) {
    try {
        await load();
        return true;
    } catch (err) {
        console.error('[desk] 화면을 불러오지 못했어요', err);
        onFail(err);
        return false;
    }
}

const store = (kind) => { try { return kind === 'local' ? window.localStorage : window.sessionStorage; } catch { return null; } };

function init() {
    if (typeof document === 'undefined') return { web: false, port: DEFAULT_PORT, token: '', base: '', home: true };
    const meta = document.querySelector('meta[name="desk-token"]')?.content || '';
    if (!isWebMeta(meta)) {
        const port = validPort(location.port) || DEFAULT_PORT;
        return { web: false, port, token: meta, base: '', home: true };
    }
    const got = takeLink(location.hash);
    if (got.token || got.port) {
        if (got.token) store('session')?.setItem(TOKEN_KEY, got.token);
        if (got.port) store('local')?.setItem(PORT_KEY, String(got.port));
        // 업무 데스크가 스스로 연 창(/open?home=1)이면 이 브라우저에 표시를 남김 (H4: 다른 브라우저에서 교육과정·채점을 열 때 막기)
        if (got.home) store('local')?.setItem(HOME_KEY, '1');
        // 토큰이 방문 기록·화면 공유·즐겨찾기에 남지 않게 바로 지움
        history.replaceState(history.state, '', location.pathname + location.search + got.rest);
    }
    const port = got.port || validPort(store('local')?.getItem(PORT_KEY)) || DEFAULT_PORT;
    const token = got.token || store('session')?.getItem(TOKEN_KEY) || '';
    return { web: true, port, token, base: `http://127.0.0.1:${port}`, home: store('local')?.getItem(HOME_KEY) === '1' };
}

const link = init();
export const IS_WEB = link.web;
export const PORT = link.port;
export const BASE = link.base;          // 요청 주소 앞에 붙일 도우미 주소 (PC 화면이면 '')
export const TOKEN = link.token;
export const hasToken = () => !!link.token;
// 이 브라우저가 업무 데스크 창(교육과정·채점 자료가 저장된 곳)인지. PC 화면은 늘 참(예전 그대로)
export const IS_HOME = link.home;
export const BUILD = link.web && typeof location !== 'undefined' ? builtVersion(location.pathname) : null;   // 이 웹 화면의 판

// 도우미 쪽 화면 주소 (PC 화면으로 열기·교육과정 창 등). PC 화면이면 같은 주소 그대로.
export const helperPage = (path = '/') => `http://127.0.0.1:${PORT}${path}`;
// 평가 채점 앱(포트+1)
export const examOrigin = () => (IS_WEB ? `http://127.0.0.1:${PORT + 1}` : `${location.protocol}//${location.hostname}:${PORT + 1}`);

// 토큰이 없거나 낡았을 때(웹 화면): 도우미의 /open 으로 갔다가 토큰을 받아 돌아옴.
// 도우미가 계속 다른 토큰을 주는 이상한 경우에 무한히 오가지 않게 20초에 한 번만.
export function repair(force = false) {
    if (!IS_WEB) return false;
    const now = Date.now();
    const last = Number(store('session')?.getItem(REPAIR_KEY) || 0);
    if (!force && now - last < 20000) return false;
    store('session')?.setItem(REPAIR_KEY, String(now));
    store('session')?.removeItem(TOKEN_KEY);
    location.href = pairUrl(BASE, location.pathname);
    return true;
}

// 토큰이 맞아 자료를 받았으면 '방금 다시 받았음' 표시를 지움 → 다음에 도우미가 또 다시 켜져도 바로 다시 받음
let repairMarked = true;
export function pairedOk() {
    if (!IS_WEB || !repairMarked) return;
    repairMarked = false;
    store('session')?.removeItem(REPAIR_KEY);
}

// 웹에 올려 둔 판 목록 (웹 주소 맨 위 versions.json). 못 받으면 null
export async function hostedVersions() {
    try {
        const r = await fetch(new URL('/versions.json', location.origin), { cache: 'no-cache' });
        if (!r.ok) return null;
        const j = await r.json();
        return Array.isArray(j?.versions) ? j : null;
    } catch { return null; }
}

// 도우미가 켜져 있는지 (토큰 없이 묻는 인사). 답: { ok, info } 또는 { ok:false, error }
export async function hello(timeoutMs = 3000) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const r = await fetch(`${BASE}/api/hello`, { cache: 'no-store', signal: ctl.signal });
        if (!r.ok) return { ok: false, error: `status ${r.status}` };
        return { ok: true, info: await r.json() };
    } catch (e) {
        return { ok: false, error: e?.name || 'error' };
    } finally {
        clearTimeout(timer);
    }
}

// 브라우저의 '이 기기의 다른 앱에 연결' 허락 상태 (크롬 145+ loopback-network, 그 전·엣지 local-network-access).
// 'granted' | 'prompt' | 'denied' | 'unknown'(이 브라우저는 묻지 않음)
export async function permission() {
    if (!navigator.permissions?.query) return 'unknown';
    for (const name of ['loopback-network', 'local-network-access', 'local-network']) {
        try {
            const st = await navigator.permissions.query({ name });
            return st.state;
        } catch { /* 이 이름을 모르는 브라우저 */ }
    }
    return 'unknown';
}

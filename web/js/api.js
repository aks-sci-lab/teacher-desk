// 로컬 서버와 주고받기. 서버가 화면에 심어 준 토큰을 함께 보냅니다.
// 웹 게시 H2: 웹 주소에서 연 화면이면 도우미 주소(http://127.0.0.1:포트)로 보내고 토큰은 desk-link.js 가 받아 둔 것.
import { logUse } from './uselog.js';
import { BASE, TOKEN, IS_WEB, repair, pairedOk } from './desk-link.js';
const OFFLINE_MSG = IS_WEB
    ? 'PC 의 업무 데스크와 연결되지 않았습니다. 바탕화면의 업무 데스크가 켜져 있는지 확인하세요.'
    : '업무 데스크 프로그램이 꺼져 있습니다. start-desk.bat 을 다시 실행하세요.';

// 이 화면의 번호: 서버가 '열려 있는 화면'과 '쓰는 화면'을 알 수 있게 모든 요청에 실어 보냄 (자동 인쇄 창은 제외)
export const CLIENT_ID = new URLSearchParams(location.search).has('silent-print') ? null : crypto.randomUUID();
// 선생님이 최근 5분 안에 이 화면을 누르거나 타자를 쳤으면 '쓰는 중' (켜 두기만 한 창은 접속으로 세지 않음 → 브리핑 '마지막으로 닫은 이후' 기준)
let lastInput = Date.now();
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => window.addEventListener(ev, () => { lastInput = Date.now(); }, { capture: true, passive: true }));
const ACTIVE_MS = 5 * 60 * 1000;
const clientHeaders = () => {
    if (!CLIENT_ID) return {};
    const active = document.visibilityState === 'visible' && Date.now() - lastInput < ACTIVE_MS;
    return active ? { 'X-Desk-Client': CLIENT_ID, 'X-Desk-Active': '1' } : { 'X-Desk-Client': CLIENT_ID };
};

// 창이 닫힐 때 서버에 알림 (닫는 도중에도 끝까지 보내려고 keepalive)
export function sendBye() {
    if (!CLIENT_ID) return;
    try {
        fetch(`${BASE}/api/ui/bye`, { method: 'POST', keepalive: true,
            headers: { 'X-Desk-Token': TOKEN, 'Content-Type': 'application/json', ...clientHeaders() },
            body: JSON.stringify({ id: CLIENT_ID }) });
    } catch (e) { /* 이미 닫히는 중 */ }
}

export class ApiError extends Error {
    constructor(status, message, data = {}) {
        super(message);
        this.status = status;
        this.data = data;   // 서버가 오류와 같이 보낸 값 (0.6.166 답장 → 새 쪽지 받는 분 후보 등)
    }
}

class RawBody {
    constructor(fields, bytes) { this.fields = fields; this.bytes = bytes; }
}

// signal: 0.6.99 AbortController 의 signal (새 검색을 시작하면 앞 검색 요청을 취소). 안 주면 예전과 같음
// timeout: 이 ms 안에 답이 없으면 그만 기다림(12-11, 주기적으로 묻는 상태 읽기만) → ApiError.timeout = true
async function request(method, path, body, { signal, timeout } = {}) {
    const opts = { method, headers: { 'X-Desk-Token': TOKEN, ...clientHeaders() } };
    if (signal) opts.signal = signal;
    else if (timeout && AbortSignal.timeout) opts.signal = AbortSignal.timeout(timeout);
    if (body instanceof RawBody) {
        // 0.6.60 큰 파일은 base64 JSON 대신 파일 그대로 (다른 칸은 머리글로)
        opts.headers['Content-Type'] = 'application/octet-stream';
        opts.headers['X-Desk-Meta'] = encodeURIComponent(JSON.stringify(body.fields));
        opts.body = body.bytes;
    } else if (body !== undefined) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
    }
    let res;
    const started = performance.now();
    // 사용 기록: 주소만 (? 뒤 검색어는 빼고, 번호는 #, 한글 등이 든 칸은 *)
    const where = `${method} ${path.split('?')[0].split('/').map(p => /^\d+$/.test(p) ? '#' : /^[A-Za-z0-9._-]*$/.test(p) ? p : '*').join('/')}`;
    try {
        res = await fetch(BASE + path, opts);
    } catch (e) {
        if (e && e.name === 'AbortError') throw e;   // 일부러 취소한 요청: '프로그램이 꺼짐' 이 아님
        if (e && e.name === 'TimeoutError') throw Object.assign(new ApiError(0, '업무 데스크의 답이 늦어요. 잠시 뒤 다시 해 보세요.'), { timeout: true });
        logUse('api', where, { status: 'offline' });
        throw new ApiError(0, OFFLINE_MSG);
    }
    const ms = performance.now() - started;
    if (res.status === 401 && IS_WEB) repair();   // 도우미가 다시 켜져 토큰이 바뀜 → 다시 받으러 감 (웹 화면만)
    else if (res.ok) pairedOk();
    if (!res.ok) logUse('api', where, { status: String(res.status), ms });
    else if (ms > 3000) logUse('slow', where, { ms });
    const type = res.headers.get('Content-Type') || '';
    if (!type.includes('application/json')) {
        if (!res.ok) throw new ApiError(res.status, `요청 실패 (${res.status})`);
        return res;
    }
    const data = await res.json();
    if (data?.damaged === true) window.dispatchEvent(new Event('desk-damaged'));   // 자료 파일이 상함 → 되살리기 안내(startnote.js)
    if (!res.ok) throw new ApiError(res.status, data.error || `요청 실패 (${res.status})`, data);
    return data;
}

// 같은 주소를 동시에 부르면 한 번만 받아 나눔 (자료 바뀜 한 번에 메신저 칸·새 쪽지 알림이 같은 쪽지 목록을 부름).
// 받는 쪽마다 따로 복사해 주므로 한쪽이 고쳐도 다른 쪽은 그대로
const flying = new Map();
const copy = d => (typeof structuredClone === 'function' ? structuredClone(d) : JSON.parse(JSON.stringify(d)));
function getShared(path) {
    let p = flying.get(path);
    if (!p) {
        p = request('GET', path).finally(() => flying.delete(path));
        flying.set(path, p);
    }
    return p.then(copy);
}

export const api = {
    get: (path, opts) => request('GET', path, undefined, opts),
    shared: getShared,
    post: (path, body = {}) => request('POST', path, body),
    // 파일 바이트(Uint8Array)를 그대로 보냄 + 나머지 칸 (서버가 정한 주소만 받음, 0.6.60)
    postBytes: (path, fields, bytes) => request('POST', path, new RawBody(fields, bytes)),
    put: (path, body = {}) => request('PUT', path, body),
    patch: (path, body = {}) => request('PATCH', path, body),
    del: path => request('DELETE', path),
};

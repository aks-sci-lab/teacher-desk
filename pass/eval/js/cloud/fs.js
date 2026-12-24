// 평가용 Firebase(Firestore·로그인)를 SDK 없이 REST 로 부르는 얇은 층. 화면(document)을 쓰지 않아 node 에서 그대로 시험한다.
// fetch·저장소·주소를 바깥에서 받아, 시험은 가짜 fetch 나 로컬 에뮬레이터로 갈아 끼운다.
// 쓰는 곳: 학생 페이지(익명 로그인) — 데스크(교사 이메일 로그인)는 desk/evalcloud.py 가 같은 REST 를 파이썬으로 부른다.

export class CloudError extends Error {
    // kind: offline(인터넷)·denied(규칙이 막음)·notfound·exists·quota(하루 한도)·auth·toobig·bad
    constructor(message, kind, extra) {
        super(message);
        this.kind = kind;
        if (extra) Object.assign(this, extra);
    }
}

// ---- Firestore 값 ↔ 자바스크립트 값 ----
// 정수는 integerValue, 소수는 doubleValue, {__server: true} 는 서버 시각(쓸 때 transform 으로 바뀜, fields 에는 안 들어감).
export const ts = (ms) => ({ __ts: ms }); // 시각 값(밀리초). 읽으면 다시 밀리초 숫자

export function enc(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'object' && v.__ts !== undefined) return { timestampValue: new Date(v.__ts).toISOString() };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
    const fields = {};
    for (const [k, x] of Object.entries(v)) fields[k] = enc(x);
    return { mapValue: { fields } };
}

export function dec(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return Date.parse(v.timestampValue);
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
    if ('mapValue' in v) return decFields(v.mapValue.fields || {});
    return null;
}

export function decFields(fields) {
    const out = {};
    for (const [k, x] of Object.entries(fields || {})) out[k] = dec(x);
    return out;
}

export const SERVER = { __server: true };

// 쓰기 하나: makeWrite(문서 이름, 값, {merge:true(적은 칸만 바꿈), create:true(없을 때만 만들기)}) — 값 중 SERVER 인 칸은 서버 시각으로
export function makeWrite(name, data, opts = {}) {
    const fields = {};
    const transforms = [];
    for (const [k, v] of Object.entries(data)) {
        if (v === SERVER) transforms.push({ fieldPath: k, setToServerValue: 'REQUEST_TIME' });
        else fields[k] = enc(v);
    }
    const w = { update: { name, fields } };
    if (opts.merge) w.updateMask = { fieldPaths: Object.keys(fields) }; // 적은 칸만 바꾸고 나머지는 그대로(서버 시각 칸은 transform 이 따로)
    if (transforms.length) w.updateTransforms = transforms;
    if (opts.create) w.currentDocument = { exists: false };
    return w;
}

const DEFAULT_HOSTS = {
    auth: 'https://identitytoolkit.googleapis.com/v1',
    token: 'https://securetoken.googleapis.com/v1',
    fs: 'https://firestore.googleapis.com/v1',
};

const AUTH_KEY = 'td-eval:auth:v1';

function memStorage() {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function mapError(status, body) {
    if (Array.isArray(body)) body = body.find((x) => x && x.error) || null; // batchGet 은 오류도 목록에 담아 줌
    const st = body && body.error && body.error.status;
    const msg = (body && body.error && body.error.message) || '';
    if (status === 404 || st === 'NOT_FOUND') return new CloudError('없는 자료예요.', 'notfound');
    if (status === 409 || st === 'ALREADY_EXISTS') return new CloudError('이미 있어요.', 'exists');
    if (status === 403 || st === 'PERMISSION_DENIED') return new CloudError('권한이 없어요.', 'denied');
    if (status === 429 || st === 'RESOURCE_EXHAUSTED') return new CloudError('지금 서버가 바빠요. 하루 사용량이 찼을 수 있어요.', 'quota');
    if (status === 401 || st === 'UNAUTHENTICATED') return new CloudError('로그인이 끝났어요.', 'auth');
    if (status === 400 && /too large|exceeds the maximum|longer than|size/i.test(msg)) return new CloudError('사진이나 그림이 너무 커요.', 'toobig');
    if (status >= 500) return new CloudError('서버가 잠깐 불안해요.', 'offline');
    return new CloudError(`요청이 맞지 않아요${msg ? ` (${msg.slice(0, 80)})` : ''}.`, 'bad');
}

// config: {apiKey, projectId, hosts?}  opts: {fetch, storage, now, mono, authKey}
export function createClient(config, opts = {}) {
    const hosts = { ...DEFAULT_HOSTS, ...(config.hosts || {}) };
    const f = opts.fetch || ((...a) => fetch(...a));
    const storage = opts.storage === undefined ? (typeof localStorage !== 'undefined' ? localStorage : memStorage()) : (opts.storage || memStorage());
    const now = opts.now || Date.now;
    const root = `projects/${config.projectId}/databases/(default)/documents`;
    let tok = null; // {uid, idToken, exp}
    // 서버 시계: 서버가 알려 준 시각 + 그 뒤 흐른 시간(기기 시계를 고쳐도 안 흔들리는 performance.now). 태블릿 시계가 틀려도 마감·저장 차례를 바로 봄
    const mono = opts.mono || (typeof performance !== 'undefined' ? () => performance.now() : now);
    let srv = null; // {ms, at}
    const syncClock = (ms) => { if (Number.isFinite(ms)) srv = { ms, at: mono() }; };
    // 로그인 열쇠를 둘 저장 이름(같은 주소의 다른 학생 페이지와 섞이지 않게 — 수강신청은 'td-course:auth:v1:<프로젝트>')
    const authKey = opts.authKey || AUTH_KEY;

    function readAuth() {
        try { const d = JSON.parse(storage.getItem(authKey) || 'null'); return d && d.refreshToken ? d : null; } catch (e) { return null; }
    }
    function writeAuth(d) { try { storage.setItem(authKey, JSON.stringify(d)); } catch (e) { /* 저장 못 해도 이번 접속은 됨 */ } }

    async function rawFetch(url, init) {
        let res;
        try { res = await f(url, init); } catch (e) { throw new CloudError('인터넷에 연결되지 않았어요.', 'offline'); }
        let body = null;
        try { body = await res.json(); } catch (e) { body = null; }
        if (!res.ok) throw mapError(res.status, body);
        return body;
    }

    async function signUp() {
        const r = await rawFetch(`${hosts.auth}/accounts:signUp?key=${encodeURIComponent(config.apiKey)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }),
        });
        tok = { uid: r.localId, idToken: r.idToken, exp: now() + (Number(r.expiresIn) || 3600) * 1000 - 60000 };
        writeAuth({ uid: r.localId, refreshToken: r.refreshToken });
    }

    async function refresh(saved) {
        const r = await rawFetch(`${hosts.token}/token?key=${encodeURIComponent(config.apiKey)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(saved.refreshToken)}`,
        });
        tok = { uid: r.user_id, idToken: r.id_token, exp: now() + (Number(r.expires_in) || 3600) * 1000 - 60000 };
        writeAuth({ uid: r.user_id, refreshToken: r.refresh_token || saved.refreshToken });
    }

    // 익명 로그인(이 기기에 열쇠를 저장해 같은 사람으로 계속). 열쇠가 못 쓰게 되면 새로 만든다.
    async function ensureAuth(force) {
        if (!force && tok && tok.exp > now()) return tok;
        const saved = readAuth();
        if (saved) {
            try { await refresh(saved); return tok; } catch (e) {
                if (e.kind === 'offline' || e.kind === 'quota') throw e;
                // 열쇠가 없어졌거나 막힘 → 아래에서 새 익명 로그인
            }
        }
        await signUp();
        return tok;
    }

    async function call(method, path, body, retried) {
        const t = await ensureAuth();
        const init = { method, headers: { Authorization: `Bearer ${t.idToken}` } };
        if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
        try {
            return await rawFetch(`${hosts.fs}/${path}`, init);
        } catch (e) {
            if (e.kind === 'auth' && !retried) { await ensureAuth(true); return call(method, path, body, true); }
            throw e;
        }
    }

    return {
        config,
        root,
        ensureAuth,
        // 이 기기의 로그인 열쇠를 지움(수강신청 [끝내기]) — 다음 접속은 새 익명 로그인
        forget: () => { tok = null; try { storage.removeItem(authKey); } catch (e) { /* 없음 */ } },
        uid: () => (tok ? tok.uid : (readAuth() || {}).uid || ''),
        docName: (rel) => `${root}/${rel}`,
        // → 필드 객체 또는 null(없음). 규칙이 막으면 denied 를 던짐
        async get(rel) {
            try {
                const d = await call('GET', `${root}/${rel}`);
                return { id: d.name.split('/').pop(), ...decFields(d.fields), _updated: d.updateTime ? Date.parse(d.updateTime) : 0 };
            } catch (e) {
                if (e.kind === 'notfound') return null;
                throw e;
            }
        },
        // get 과 같지만 서버 시각도 함께 받아 시계를 맞춤(문서 하나 읽기 GET 은 시각을 안 줌)
        async getTimed(rel) {
            const r = await call('POST', `${root}:batchGet`, { documents: [`${root}/${rel}`] });
            const rows = Array.isArray(r) ? r : [];
            syncClock(Date.parse((rows.find((x) => x && x.readTime) || {}).readTime));
            const d = (rows.find((x) => x && x.found) || {}).found;
            return d ? { id: d.name.split('/').pop(), ...decFields(d.fields), _updated: d.updateTime ? Date.parse(d.updateTime) : 0 } : null;
        },
        // 지금 서버 시각(ms). 아직 못 맞췄으면 기기 시각
        serverNow: () => (srv ? srv.ms + (mono() - srv.at) : now()),
        // 컬렉션 안 문서 전부(쪽 나눠 읽기). 규칙의 list 가 막으면 denied
        async list(rel) {
            const out = [];
            let tokenPage = '';
            for (let i = 0; i < 50; i++) {
                const d = await call('GET', `${root}/${rel}?pageSize=300${tokenPage ? `&pageToken=${encodeURIComponent(tokenPage)}` : ''}`);
                for (const x of d.documents || []) out.push({ id: x.name.split('/').pop(), ...decFields(x.fields) });
                tokenPage = d.nextPageToken || '';
                if (!tokenPage) break;
            }
            return out;
        },
        // 쓰기 여러 개를 한 번에(전부 되거나 전부 안 됨). → {at: 서버 시각 ms}
        async commit(writes) {
            const r = await call('POST', `${root}:commit`, { writes });
            const at = r.commitTime ? Date.parse(r.commitTime) : NaN;
            syncClock(at);
            return { at: Number.isFinite(at) ? at : now() };
        },
    };
}

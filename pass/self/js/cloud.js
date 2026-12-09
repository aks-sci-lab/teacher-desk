// 학기 자기 평가서의 클라우드 쪽. 평가용 Firebase(td-eval-90696)의 selfs 칸(규칙: desk/evalcloud.rules).
// 학생: 로그인 없이 공개 키로 서식 읽기·자기 문서(긴 무작위 이름) 쓰기. 선생님: 데스크 '평가 클라우드'와 같은 이메일 계정.
import { FIREBASE } from '../../eval/js/cloud/config.js';
import { createClient, CloudError, enc, decFields, makeWrite, SERVER } from '../../eval/js/cloud/fs.js';
import { randomId } from './core.js';

const FS = 'https://firestore.googleapis.com/v1';
const AUTH = 'https://identitytoolkit.googleapis.com/v1';
const ROOT = `projects/${FIREBASE.projectId}/databases/(default)/documents`;
const KEY = encodeURIComponent(FIREBASE.apiKey);

function friendly(status, body) {
    const msg = (body && body.error && (body.error.message || body.error.status)) || '';
    if (status === 403 || /PERMISSION_DENIED/.test(msg)) return new CloudError('저장이 막혔어요. 마감됐거나 선생님 설정이 아직이에요.', 'denied');
    if (status === 404) return new CloudError('없어요.', 'notfound');
    if (status === 429 || /RESOURCE_EXHAUSTED/.test(msg)) return new CloudError('지금 쓰는 사람이 많아요. 잠시 뒤 다시 눌러 주세요.', 'quota');
    if (/EMAIL_NOT_FOUND|INVALID_PASSWORD|INVALID_LOGIN_CREDENTIALS/.test(msg)) return new CloudError('이메일이나 비밀번호가 맞지 않아요.', 'auth');
    if (/TOO_MANY_ATTEMPTS/.test(msg)) return new CloudError('여러 번 틀려서 잠시 막혔어요. 조금 뒤 다시 해 주세요.', 'auth');
    if (status >= 500) return new CloudError('서버가 잠깐 불안해요. 다시 눌러 주세요.', 'offline');
    return new CloudError(`요청이 맞지 않아요${msg ? ` (${String(msg).slice(0, 80)})` : ''}.`, 'bad');
}

async function req(url, init) {
    let res;
    try { res = await fetch(url, init); } catch (e) { throw new CloudError('인터넷에 연결되지 않았어요. 연결을 확인하고 다시 눌러 주세요.', 'offline'); }
    let body = null;
    try { body = await res.json(); } catch (e) { body = null; }
    if (!res.ok) throw friendly(res.status, body);
    return body;
}

// ---- 학생 ----
export async function getForm(fid) {
    const d = await req(`${FS}/${ROOT}/selfs/${fid}?key=${KEY}`);
    return { id: fid, ...decFields(d.fields) };
}
export async function getMine(fid, sid) {
    try {
        const d = await req(`${FS}/${ROOT}/selfs/${fid}/subs/${sid}?key=${KEY}`);
        return decFields(d.fields);
    } catch (e) { if (e.kind === 'notfound') return null; throw e; }
}
// 내 문서 통째로 쓰기(처음이면 만들기). data: {cls,no,ar1,ar2,a,tm,pc,fin}
export async function saveMine(fid, sid, data, first) {
    const w = makeWrite(`${ROOT}/selfs/${fid}/subs/${sid}`, { ...data, at: SERVER }, first ? { create: true } : {});
    if (!first) w.currentDocument = { exists: true };
    await req(`${FS}/${ROOT}:commit?key=${KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [w] }) });
}

// ---- 선생님 ----
const TKEY = 'td-self:auth:v1';
export function teacherClient() { return createClient(FIREBASE, { authKey: TKEY }); }
export function teacherSaved() { try { return JSON.parse(localStorage.getItem(TKEY) || 'null'); } catch (e) { return null; } }
export async function teacherLogin(email, password, create) {
    const r = await req(`${AUTH}/accounts:${create ? 'signUp' : 'signInWithPassword'}?key=${KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    localStorage.setItem(TKEY, JSON.stringify({ uid: r.localId, refreshToken: r.refreshToken, email }));
    return r.localId;
}
export function teacherLogout() { localStorage.removeItem(TKEY); }

export function teacherApi(client) {
    return {
        uid: () => client.uid(),
        // 규칙 판: 합친 규칙(desk/evalcloud.rules) 맨 위 '규칙 판' 이름 하나로 봄. 새 규칙이면 '없음'(null), 옛 규칙이면 막힘
        async rulesOk(mark) { try { await client.get(`_rules/${mark || 's1'}`); return true; } catch (e) { if (e.kind === 'denied') return false; throw e; } },
        listForms: () => client.list('selfs'),
        listSubs: (fid) => client.list(`selfs/${fid}/subs`),
        async createForm(data) {
            const fid = randomId(20);
            await client.commit([makeWrite(client.docName(`selfs/${fid}`), { ...data, createdAt: SERVER }, { create: true })]);
            return fid;
        },
        // 개인 QR 자리 만들기: [{cls,no}] → 학생마다 24자 무작위 이름의 빈 문서(이름은 안 올림)
        async createSeats(fid, list) {
            const ws = list.map((s) => makeWrite(client.docName(`selfs/${fid}/subs/${randomId(24)}`),
                { cls: s.cls, no: s.no, ar1: '', ar2: '', a: {}, tm: {}, st: 0, pc: 0, fin: false, at: SERVER }, { create: true }));
            for (let i = 0; i < ws.length; i += 400) await client.commit(ws.slice(i, i + 400));
        },
        setForm: (fid, data) => client.commit([makeWrite(client.docName(`selfs/${fid}`), data, { merge: true })]),
        async deleteForm(fid) {
            const subs = await client.list(`selfs/${fid}/subs`);
            const names = [...subs.map((s) => client.docName(`selfs/${fid}/subs/${s.id}`)), client.docName(`selfs/${fid}`)];
            for (let i = 0; i < names.length; i += 400) await client.commit(names.slice(i, i + 400).map((n) => ({ delete: n })));
        },
    };
}
export { enc };

// 합친 규칙 글에서 '규칙 판' 이름(v1 …)을 읽음(desk/evalcloud.py rules_mark 와 같음). 없으면 null
export function rulesMark(text) {
    const m = /^\/\/ 규칙 판: ([a-z0-9]+)\s*$/m.exec(text || '');
    return m ? m[1] : null;
}

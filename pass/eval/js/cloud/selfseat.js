// 공통 QR 설문(2026-12-16 선생님 "일련번호 없애고 큐알코드 하나만으로 하고 자신의 이름과 학번을 입력하도록").
// 학생은 학번·이름만 씀. 자리 코드는 이 기기가 무작위로 만들어 기억하고(같은 기기면 이어 쓰기), 클라우드에는 학번과
// 이름 지문(nh)만 올라감 — 이름 자체는 안 올림. 자리 주인은 이 기기(익명 로그인)라 남의 학번을 써도 그 학생 답은 못 읽고
// 못 덮어씀(규칙 desk/evalcloud.rules selfSeat). 같은 학번이 두 번 들어오면 선생님 데스크가 '두 번 냄'으로 보여 줌.
// 반은 학번으로 정함: 평가 정보의 route {'1-3': 평가 번호} 에서 그 반 평가로 들어감(없으면 지금 평가).

export const SID_RE = /^[1-3][0-9]{4}$/;
const KEY = 'td-eval:self:v1:';

export const normName = (s) => String(s || '').normalize('NFC').replace(/\s+/g, '');

// '10305' → '1-3'
export const classKey = (sid) => `${sid[0]}-${Number(sid.slice(1, 3))}`;

export function pickEval(meta, evalId, sid) {
    const r = meta && meta.route && typeof meta.route === 'object' ? meta.route[classKey(sid)] : '';
    return typeof r === 'string' && /^[a-z0-9]{20}$/.test(r) ? r : evalId;
}

// 이름 지문 = SHA-256(평가|학번|이름) 앞 12자(데스크 desk/evalselfseat.py name_hash 와 같음)
export async function nameHash(evalId, sid, name, subtle = globalThis.crypto && globalThis.crypto.subtle) {
    const buf = await subtle.digest('SHA-256', new TextEncoder().encode(`${evalId}|${sid}|${normName(name)}`));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

// 명렬 맞춰 보기 문서 이름 = SHA-256('who|평가|학번|이름') 앞 24자(데스크 evalselfseat.who_key 와 같음).
// 선생님 2026-12-16 "학번 이름 확인해서 다르면 바로 입력하라고 표시되게" — 명렬 이름은 클라우드에 없고, 이 지문 문서가 있는지만 봄
export async function whoKey(evalId, sid, name, subtle = globalThis.crypto && globalThis.crypto.subtle) {
    const buf = await subtle.digest('SHA-256', new TextEncoder().encode(`who|${evalId}|${sid}|${normName(name)}`));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}

// 이 기기에서 이 평가·학번·이름으로 쓰는 자리 코드(처음이면 무작위 14자를 만들어 기억).
// 이름 지문까지 열쇠에 넣어, 같은 태블릿을 돌려 써도 학번만 알아서는 앞 학생 자리로 이어지지 않게 함.
export function seatCode(storage, evalId, sid, nh, rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
    const k = `${KEY}${evalId}:${sid}:${nh}`;
    try { const c = storage && storage.getItem(k); if (c && /^[A-Z0-9]{14}$/.test(c)) return c; } catch (e) { /* 저장 못 해도 새 코드로 */ }
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = [...rand(14)].map((b) => A[b % A.length]).join('');
    try { storage && storage.setItem(k, code); } catch (e) { /* 이 기기 저장이 안 되면 다음엔 새 자리 */ }
    return code;
}

// 지난번 이 기기에서 쓴 학번(입장 칸 미리 채우기 — 이름은 기억하지 않음, 태블릿을 돌려 쓰니까)
export function lastWho(storage) {
    try { const v = JSON.parse((storage && storage.getItem(`${KEY}who`)) || 'null'); return v && SID_RE.test(v.sid) ? v : null; } catch (e) { return null; }
}
export function rememberWho(storage, sid) {
    try { storage && storage.setItem(`${KEY}who`, JSON.stringify({ sid })); } catch (e) { /* 괜찮음 */ }
}

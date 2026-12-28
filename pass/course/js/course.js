// 수강신청 학생 페이지의 클라우드 쪽(교육과정 C2-2): 익명 로그인 → 코드로 자기 자리 차지 → 고르기·고치기.
// 평가 학생 페이지의 연결(../../eval/js/cloud/fs.js)을 같이 쓰되 로그인 열쇠는 따로(td-course:auth:v1:<프로젝트>).
import { createClient, CloudError, SERVER, makeWrite } from '../../eval/js/cloud/fs.js';
import { choiceData, check, lockReason, codeOk } from './pick.js';

export class CourseError extends Error {
    constructor(message, kind) { super(message); this.kind = kind; }
}

// 어떤 까닭이든 학생에게는 같은 말(코드가 있는지 없는지 알려 주지 않음)
const ENTER_FAIL = '들어가지 못했어요. 코드를 다시 확인해 주세요. 전에 다른 기기로 들어간 적이 있으면 선생님께 기기를 바꾼다고 말해 주세요.';

function friendly(e, fallback) {
    if (e instanceof CourseError) return e;
    if (e && e.kind === 'offline') return new CourseError('인터넷에 연결되지 않았어요. 연결을 확인하고 다시 눌러 주세요.', 'offline');
    if (e && e.kind === 'quota') return new CourseError('지금 신청하는 사람이 많아요. 잠시 뒤에 다시 해 주세요.', 'quota');
    return new CourseError(fallback, (e && e.kind) || 'bad');
}

export const seatKey = (h) => `td-course:seat:${h.p}:${h.e}`;

// h: parseHash 결과. env: {fetch, storage, now, mono, hosts} — 시험에서 가짜를 넣는 자리
export function openCourse(h, env = {}) {
    const storage = env.storage === undefined ? (typeof localStorage !== 'undefined' ? localStorage : null) : env.storage;
    const client = createClient({ apiKey: h.k, projectId: h.p, ...(env.hosts ? { hosts: env.hosts } : {}) },
        { fetch: env.fetch, storage, now: env.now, mono: env.mono, authKey: `td-course:auth:v1:${h.p}` });
    const rel = `courses/${h.e}`;
    let code = '';
    let meta = null;

    async function readSeat() {
        return client.get(`${rel}/seats/${code}`);
    }

    return {
        client,
        get code() { return code; },
        get meta() { return meta; },
        now: () => client.serverNow(),   // 마감은 서버 시각으로 봄(기기 시계가 틀려도 막히거나 열리지 않게)
        savedCode() { try { return (storage && storage.getItem(seatKey(h))) || ''; } catch (e) { return ''; } },
        // → {meta, seat}
        async enter(c) {
            if (!codeOk(c)) throw new CourseError('코드 8글자를 모두 써 주세요.', 'short');
            code = c;
            try {
                await client.ensureAuth();
                meta = await client.getTimed(rel);
                if (!meta) throw new CourseError(ENTER_FAIL, 'notfound');
                // 이 기기가 전에 들어간 코드면 바로 읽고, 처음이면 빈 자리를 이 기기 것으로 차지(규칙: 빈 자리·열린 신청만).
                // 순서를 이렇게 해야 막힘(403)이 한 번도 안 남(브라우저 오류 줄 없이).
                let seat = null;
                const mine = async () => { try { const s = await readSeat(); return s && s.uid === client.uid() ? s : null; } catch (e) { if (e.kind === 'denied') return null; throw e; } };
                if (this.savedCode() === code) seat = await mine();
                if (!seat) {
                    try {
                        await client.commit([makeWrite(client.docName(`${rel}/seats/${code}`), { uid: client.uid(), updatedAt: SERVER }, { merge: true })]);
                    } catch (e) {
                        if (e.kind !== 'denied' && e.kind !== 'notfound' && e.kind !== 'bad') throw e;
                        seat = await mine();   // 저장소가 지워졌어도 로그인 열쇠가 같으면 이미 내 자리
                        if (!seat) throw new CourseError(ENTER_FAIL, 'code');
                    }
                    if (!seat) seat = await readSeat();
                }
                try { if (storage) storage.setItem(seatKey(h), code); } catch (e) { /* 저장 못 해도 이번 접속은 됨 */ }
                return { meta, seat };
            } catch (e) {
                throw friendly(e, ENTER_FAIL);
            }
        },
        // 고른 과목 내기 → 새 자리
        async submit(sel) {
            try {
                const old = await readSeat();
                // 오래 열어 둔 화면일 수 있어 신청 상태·서버 시각을 다시 받아 봄(그사이 마감됐거나 마감을 늦췄을 수 있음)
                const why = lockReason(await client.getTimed(rel) || meta, old, client.serverNow());
                if (why) throw new CourseError(why, 'locked');
                if (!check(meta, old.grade, sel).ok) throw new CourseError('그룹마다 고를 과목 수를 맞춰 주세요.', 'groups');
                await client.commit([makeWrite(client.docName(`${rel}/seats/${code}`), choiceData(old, sel, SERVER), { merge: true })]);
                return await readSeat();
            } catch (e) {
                throw friendly(e, '내지 못했어요. 잠시 뒤 다시 눌러 주세요. 계속 안 되면 선생님께 말해 주세요.');
            }
        },
        async refresh() {
            meta = await client.getTimed(rel);
            return { meta, seat: await readSeat() };
        },
        // [끝내기]: 이 기기에서 로그인·코드를 지움(같은 기기를 다른 학생이 쓸 때). 낸 과목은 그대로.
        leave() {
            try { if (storage) storage.removeItem(seatKey(h)); } catch (e) { /* 없음 */ }
            client.forget();
        },
    };
}

export { CloudError };

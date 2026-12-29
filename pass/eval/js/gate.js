// 입장 화면을 정하기 전에 평가 정보를 읽는 일 — 못 읽으면 인증코드 칸으로 넘기지 않고 기다렸다 저절로 다시 읽음.
// 2026-12-29 클라우드 하루 무료 사용량이 찼을 때, 학번·이름으로 들어가는 자기 평가서에 인증코드 칸이 떠서 학생이 막혔음.
// 화면(document)을 쓰지 않아 node 에서 그대로 시험한다(tests/eval-gate.test.mjs).

const SOON = [3000, 5000, 10000, 20000, 30000];   // 인터넷이 끊긴 것 같을 때
const LATER = [30000, 60000];                      // 하루 사용량이 찼을 때(금방 안 풀리므로 드문드문)

export function waitText(kind) {
    if (kind === 'quota') return '지금은 서버 사용량이 가득 차서 들어갈 수 없어요. 저절로 다시 해 볼게요. 오래 걸리면 선생님께 말해 주세요.';
    return '잠깐 연결이 안 돼요. 저절로 다시 해 볼게요. 인터넷(와이파이)이 켜져 있는지 봐 주세요.';
}

export function waitMs(kind, fails) {
    const list = kind === 'quota' ? LATER : SOON;
    return list[Math.min(Math.max(fails, 1), list.length) - 1];
}

// read(): 평가 정보(없는 평가면 null)를 돌려주거나 오류를 던짐. → 읽힐 때까지 되풀이해 그 값을 돌려줌.
// onWait(글): 못 읽어 기다리는 동안 보일 글. pause(ms): 기다리기(누르면 바로 깨는 것은 화면이 만듦). stopped(): 참이면 그만둠 → undefined
export async function readUntil(read, { onWait, pause, stopped = () => false }) {
    for (let fails = 1; ; fails++) {
        try {
            const info = await read();
            return stopped() ? undefined : info;
        } catch (e) {
            if (stopped()) return undefined;
            const kind = (e && e.kind) || '';
            onWait(waitText(kind));
            await pause(waitMs(kind, fails));
            if (stopped()) return undefined;
        }
    }
}

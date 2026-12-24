// 자동 저장까지 기다릴 시간 (화면 없이 시험할 수 있게 따로 둠).
// 평소: 손을 멈추고 10초 뒤, 계속 치고 있어도 1분에 한 번은.
// 저장이 안 될 때(파일이 다른 곳에서 열림·폴더가 없음 등): 15초 → 30초 → 1분 … 5분까지 늘려 가며 다시 (2026-12-24, 1초마다 되풀이하던 것).
const FIRST_RETRY = 15000, MAX_RETRY = 300000;

export const retryAfter = fails => Math.min(MAX_RETRY, FIRST_RETRY * 2 ** Math.max(0, fails - 1));

// dirtySince: 처음 고친 때, retryAt: 이때까지는 다시 하지 않음 (0 = 앞 저장이 잘 됨)
export function autoWait(now, dirtySince, retryAt = 0) {
    if (retryAt) return Math.max(1000, retryAt - now);
    return Math.max(1000, Math.min(10000, 60000 - (now - dirtySince)));
}

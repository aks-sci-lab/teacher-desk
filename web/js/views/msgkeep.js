// ✍ 쓰던 쪽지를 이 PC 에 저장해 두기 (12-28 점검 M3: 새로 고침하거나 앱을 다시 열면 받는 분·글·첨부가 말없이 사라졌음).
// 쓰던 글(state.drafts)을 1.5초마다 견줘 바뀐 것만 서버(desk/msgdrafts.py)에 저장하고, 메신저를 처음 열 때 되살림.
// - 받는 사람만 고르고 만 것(idle)은 저장하지 않음. 보냈거나 지웠으면 저장해 둔 것도 지움.
// - 되살리기 전에는 저장하지 않음 (빈 새 쪽지가 저장해 둔 것을 덮지 않게). 이미 쓰기 시작했으면 '쓰던 쪽지' 줄로 남김.
import { api } from '../api.js';
import { toast } from '../ui.js';
import { idle, isBlank, isHeld, waitingOf, addWaiting, refill, sync } from './msgdraft.js';

const EVERY_MS = 1500;
const RETRY_MS = 30000;   // 저장이 안 되면 이만큼 쉬었다가

export function keepDrafts({ drafts, draftFor, writing, resume }) {
    const saved = new Map();   // 열쇠 → 저장된 모양(글자)
    let ready = null, open = false, busy = false, rest = 0;

    const shape = d => {
        const waiting = waitingOf(d);
        return idle(d) && !waiting.length ? '' : JSON.stringify({ draft: idle(d) ? null : d, waiting });
    };
    async function flush() {
        if (!open || busy || Date.now() < rest) return;
        busy = true;
        try {
            for (const [key, d] of [...drafts]) {
                const text = shape(d);
                if (text === (saved.get(key) || '') || isHeld(d)) continue;
                await api.post('/api/messenger/drafts', { key, ...(text ? JSON.parse(text) : { draft: null, waiting: [] }) });
                saved.set(key, text);
            }
        } catch {
            rest = Date.now() + RETRY_MS;
        } finally {
            busy = false;
        }
    }

    async function restore() {
        const { drafts: kept = {} } = await api.get('/api/messenger/drafts');
        const lost = [];
        for (const [key, { draft, waiting = [], lost: gone = [] }] of Object.entries(kept)) {
            const d = draftFor(key);
            if (draft && isBlank(d) && !isHeld(d)) refill(d, draft);
            else if (draft) addWaiting(d, { ...draft, kind: 'writing' });
            for (const memo of waiting) addWaiting(d, memo);
            saved.set(key, shape(d));
            sync(d);
            lost.push(...gone);
        }
        open = true;
        if (lost.length) toast(`쓰던 쪽지에 붙였던 파일 ${lost.length}개가 없어져 뺐어요: ${lost.join(', ')}`, 'error', 9000);
        if (kept.new && !writing()) {
            toast('✍ 쓰던 쪽지가 남아 있어요', 'info', 9000, { key: 'msg-kept', action: { label: '이어 쓰기', onClick: resume } });
        }
    }

    const timer = setInterval(flush, EVERY_MS);
    timer.unref?.();   // node 시험이 끝나지 않고 기다리지 않게
    window.addEventListener('pagehide', flush);
    return {
        flush,
        restore() { return (ready ??= restore().catch(() => { ready = null; })); },   // 못 불러왔으면 다음에 열 때 다시
    };
}

// 친 글자가 화면에 보일 때까지 걸린 시간 (앱 점검 desk/selfreport.py '한글 글자 입력').
// 무엇을 쳤는지는 보지 않음. 100번마다 '느린 쪽 5%' 값 하나만 사용 기록에 남김.
export const SLOW_MS = 200;    // 이보다 늦으면 글자가 밀려 보임
export const ROUND = 100;

/** 걸린 시간들 → 느린 쪽 5% 자리의 값(ms) */
export function slowSide(list) {
    const s = [...list].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

export class TypeSpeed {
    constructor(log, { raf = f => requestAnimationFrame(f), now = () => performance.now(), hidden = () => document.hidden } = {}) {
        Object.assign(this, { log, raf, now, hidden, list: [] });
    }

    /** 글자 하나: e.timeStamp(누른 때)부터 그 글자가 그려진 다음 장까지 */
    tick(e) {
        if (this.hidden()) return;   // 가려진 창은 그리기가 멈춰 시간이 헛나옴
        const from = e.timeStamp;
        this.raf(() => this.raf(() => {
            if (!this.hidden()) this.add(this.now() - from);
        }));
    }

    add(ms) {
        if (!(ms >= 0 && ms < 60000)) return;
        this.list.push(ms);
        if (this.list.length < ROUND) return;
        const slow = Math.round(slowSide(this.list));
        this.list = [];
        this.log(slow > SLOW_MS ? 'fail' : 'done', '한글 글자 입력', { ms: slow });
    }
}

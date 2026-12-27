// 학급 팝업을 '보던 자리 그대로' 다시 그리기 (12-25 점검 24·28).
// 전에는 한 칸을 저장할 때마다 팝업을 비우고 새로 그려, 표는 맨 위로 튀고 다음 칸에 이어 쓴 글과 누르던 단추가 사라졌음.
// - inOrder(일): 저장을 차례대로 보냄. 늦게 온 앞 답이 뒤에 고친 것을 덮지 않게
// - createRedraw(): 새 화면을 안 보이는 곳에서 다 그린 뒤 한 번에 바꿈. 굴린 자리·고르던 칸·펼친 묶음은 이어 주고,
//   글을 쓰는 중이거나 단추를 누르고 있거나 저장이 남아 있으면 끝날 때까지 기다림(한글은 조합 중에 칸을 바꾸면 글자가 깨짐)

const WAIT = 40;
const FIELDS = 'input, textarea, select, button, summary';
const TEXT = 'textarea, input:not([type=checkbox]):not([type=radio]):not([type=button])';

let last = Promise.resolve();
let saving = 0;
export function inOrder(fn) {
    saving++;
    const job = last.then(fn).finally(() => { saving--; });
    last = job.catch(() => {});
    return job;
}

// 같은 칸 찾기: 이름표(aria-label·앞 글·안내 글)와 그중 몇 번째인지. 이름표가 바뀌는 단추는 data-keep 으로
const labelOf = n => n.dataset.keep || n.getAttribute('aria-label') || n.closest('label')?.querySelector('span')?.textContent || n.placeholder || (n.matches('button, summary') ? n.textContent : '');
const keyOf = n => [n.tagName, n.type || '', labelOf(n)].join('|');
function spot(root, selector, node) {
    const key = keyOf(node);
    return { key, nth: [...root.querySelectorAll(selector)].filter(x => keyOf(x) === key).indexOf(node) };
}
const findSpot = (root, selector, at) => [...root.querySelectorAll(selector)].filter(x => keyOf(x) === at.key)[at.nth];

// 다시 채우기 앞뒤로 고르던 칸·커서를 이어 줌
export function keepFocus(root, change) {
    const cur = document.activeElement;
    const at = cur && cur !== root && root.contains(cur) && cur.matches(FIELDS) ? spot(root, FIELDS, cur) : null;
    let range = null;
    try { range = cur.selectionStart == null ? null : [cur.selectionStart, cur.selectionEnd]; } catch { /* 숫자·날짜 칸은 커서 자리가 없음 */ }
    change();
    const next = at && findSpot(root, FIELDS, at);
    if (!next) return;
    next.focus({ preventScroll: true });
    if (range) try { next.setSelectionRange(...range); } catch { /* 커서 자리가 없는 칸 */ }
    else if (next.type === 'number') next.select();   // 커서 자리를 모르므로 통째로 골라 둠: 이어 친 숫자가 뒤에 붙지 않게 (12-28 점검 N1)
}

function swap(pane, fresh) {
    for (const d of pane.querySelectorAll('details')) {   // 펼친 묶음은 펼친 채로
        const sum = d.querySelector('summary');
        const same = sum && findSpot(fresh, 'summary', spot(pane, 'summary', sum));
        if (same) same.parentElement.open = d.open;
    }
    const out = pane.closest('.modal-body');
    const top = out?.scrollTop;
    const inner = [...pane.querySelectorAll('.cl-mx-wrap')].map(x => [x.scrollLeft, x.scrollTop]);
    keepFocus(pane, () => pane.replaceChildren(...fresh.childNodes));
    [...pane.querySelectorAll('.cl-mx-wrap')].forEach((x, i) => { if (inner[i]) [x.scrollLeft, x.scrollTop] = inner[i]; });
    if (out) out.scrollTop = top;
}

// 손이 바쁜지: 누르는 중 · 고르기 목록이 열림 · 쓰는 중(아직 저장 안 된 글)
let down = false;
let composing = false;
let typedFrom = null;   // { node, value } 이 칸에 들어왔을 때(또는 마지막으로 저장될 때)의 글
if (typeof document !== 'undefined') {
    const listen = (name, fn) => document.addEventListener(name, fn, true);
    listen('pointerdown', () => { down = true; });
    for (const name of ['pointerup', 'pointercancel', 'dragend']) listen(name, () => setTimeout(() => { down = false; }, 0));   // 누름(click)이 먼저 처리된 뒤에
    listen('pointermove', e => { if (!e.buttons) down = false; });   // 창 밖에서 손을 뗀 때
    listen('compositionstart', () => { composing = true; });
    listen('compositionend', () => { composing = false; });
    for (const name of ['focusin', 'change']) listen(name, e => { typedFrom = { node: e.target, value: e.target.value }; });
}
function handsBusy(pane) {
    if (saving || down) return true;
    const cur = document.activeElement;
    if (!cur || !pane.contains(cur)) return false;
    try { if (cur.matches(':open')) return true; } catch { /* 옛 브라우저는 :open 을 모름 */ }
    return cur.matches(TEXT) && (composing || (typedFrom?.node === cur && typedFrom.value !== cur.value));
}

// 손이 비면(글을 다 쓰고 저장하면) 이어 감. 화면을 다시 그리기 바로 앞에 부름 (이달 출석부 옆 칸도 씀)
export async function handsFree(find) {
    for (let pane = find(); pane && handsBusy(pane); pane = find()) await pause();
}

const pause = () => new Promise(done => setTimeout(done, WAIT));

// find(): 지금 팝업 { pane, spec } 또는 없음. 그리기가 덜 끝난 화면에는 .cl-loading 이 남아 있음
export function createRedraw(find, { busy = handsBusy } = {}) {
    let want = false, running = false, turn = 0;
    async function run() {
        while (want) {
            const tab = find();
            if (!tab) return;
            if (busy(tab.pane)) { await pause(); continue; }
            want = false;
            const at = turn;
            const fresh = document.createElement('div');
            fresh.dataset.fresh = '1';
            await tab.spec.render(fresh, tab);
            while (!want && find() === tab && busy(tab.pane)) await pause();
            if (want || turn !== at || find() !== tab || fresh.querySelector('.cl-loading')) continue;
            swap(tab.pane, fresh);
        }
    }
    function redraw() {
        want = true;
        if (running) return;
        running = true;
        run().catch(e => console.error(e)).finally(() => { running = false; });
    }
    return {
        redraw,
        // 다른 화면으로 바로 옮겨 가면(처음부터 새로 그림) 기다리던 다시 그리기는 버림
        drawn(pane) { if (!pane.dataset.fresh) { turn++; want = false; } },
    };
}

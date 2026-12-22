// 📎 다른 창(iframe) 안의 '파일 올리기' 칸에도 업무 폴더 추천 창 띄우기 (선생님 2026-12-22 "편제표에서 파일 선택할 때도
// 추천 파일 뜨도록 수정", "교육과정 전체에서 마찬가지").
// - 까닭: 웹 화면(공식 웹 주소)에서는 교육과정 창의 주소(127.0.0.1)가 달라 그 안의 칸을 만질 수 없어 추천이 아예 안 떴음.
//   그래서 창 안 스크립트(web/curriculum/upload-pick.js)와 짧은 말(postMessage)을 주고받음. PC 화면에서도 같은 길 하나만 씀.
// - 오가는 말: 우리 → 창 hello(추천 창이 있음을 알림) · 창 → 우리 open(칸 id·종류·자리) / away(창 안 다른 곳을 누름)
//   · 우리 → 창 native(원래 고르기 창을 여세요) / files(고른 파일) / cancel(안 고르고 닫음).
// - 우리가 띄운 그 창(source)이 그 주소(origin)에서 보낸 말만 듣고, 파일도 그 주소로만 보냄.
import { openUploadPick, suggestReady } from './uploadpick.js';
import { closePopover } from './popover.js';

const T = 'desk-upload-';

// slotOf({ id, year }) → { kind, title, … } 또는 null(원래 고르기 창)
export function bridgeUploads(frame, origin, slotOf) {
    let open = 0;
    const post = (type, more = {}) => frame.contentWindow?.postMessage({ type: T + type, ...more }, origin);
    const onMessage = e => {
        if (!frame.isConnected) { removeEventListener('message', onMessage); return; }   // 닫힌 칸
        const d = e.data;
        if (e.source !== frame.contentWindow || e.origin !== origin || typeof d?.type !== 'string') return;
        if (d.type === `${T}away`) { if (open) closePopover(); return; }
        if (d.type !== `${T}open`) return;
        const n = Number(d.n) || 0;
        const slot = suggestReady() ? slotOf({ id: String(d.id || ''), year: String(d.year || '') }) : null;
        if (!slot) { post('native', { n }); return; }
        const accept = String(d.accept || '');
        const done = (type, more) => { open = 0; post(type, { n, ...more }); };
        openUploadPick(anchorIn(frame, d.rect), {
            ...slot, accept, multiple: !!d.multiple,
            give: files => done('files', { files }),
            // 다른 주소 창의 고르기 창은 여기서 누른 것으로는 열리지 않으므로(브라우저 규칙) 이 화면의 임시 칸으로 고름
            pc() {
                const inp = document.createElement('input');
                Object.assign(inp, { type: 'file', accept, multiple: !!d.multiple });
                inp.addEventListener('change', () => (inp.files.length ? done('files', { files: [...inp.files] }) : done('cancel')));
                inp.addEventListener('cancel', () => done('cancel'));
                inp.click();
            },
            choose: slot.choose && (f => { done('cancel'); slot.choose(f); }),
            cancel: () => done('cancel'),
        }, slot.kind);
        open = n;
    };
    addEventListener('message', onMessage);
    frame.addEventListener('load', () => { if (open) closePopover(); post('hello'); });
}

// 창 안 단추의 자리를 바깥 화면 좌표로
function anchorIn(frame, r) {
    const f = frame.getBoundingClientRect();
    const [left, top, right, bottom] = ['left', 'top', 'right', 'bottom'].map(k => Number(r?.[k]) || 0);
    return right > left ? {
        getBoundingClientRect: () => ({ left: f.left + left, right: f.left + right, top: f.top + top, bottom: f.top + bottom }),
        contains: () => false,
        focus: () => frame.focus(),
    } : null;
}

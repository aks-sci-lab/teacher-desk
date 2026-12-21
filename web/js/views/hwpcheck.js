// 🔎 한컴 확인용 파일 (E1 2026-12-14, 개발 중 기능 — 설정 '개발 중 기능'에서 엶, 학교 PC 관문 G0 · K3 뒤 G1 은 ⑦ 쪽 모양, K4 는 ⑧·⑨ 표까지)
// 앱이 저장한 한글 파일이 한컴 한글에서도 같은 모양인지 견주어 보려고, 앱이 쓰는 길(표 줄·칸 넣기, 합친 칸 지우기, 그림, 쪽 나누기)로
// 가짜 문서(김가온·이하늘)를 만들어 hwpx·hwp 두 개를 '만든 문서'에 저장함. 문서 내용은 hwp/checkdoc.js.
// [한컴에서 열기]는 그 파일을 기본 프로그램(한컴 한글)으로 엶(/api/hwpedit/open-output, 윈도우에서만).
import { api } from '../api.js';
import { el, clear, guarded, toast, modal } from '../ui.js';
import { registerView } from '../shell.js';
import { loadRhwp } from '../hwp/core.js';
import { buildCheckDoc } from '../hwp/checkdoc.js';
import { exportChecked, lossText, lossFields } from '../hwp/exportcheck.js';

const STACK = 'display: grid; gap: 8px';
const LOOK = ['① 글자: 제목이 굵고 크고, 한 줄 뒤쪽만 글자 사이가 좁음', '② 줄·칸을 더 넣은 표: 오른쪽 끝이 줄마다 맞음',
    '③ 합친 칸 줄을 지운 표: 합친 칸이 두 줄 높이, 칸 어긋남 없음', '④ 빨간 네모 그림', '⑤·⑥ 2쪽으로 넘어간 줄',
    '⑦ 쪽(K3): 가로 용지, 맨 위 가운데 머리말, 맨 아래 오른쪽 꼬리말, 아래 가운데 쪽 번호 - 1 -',
    '⑧ 표(K4): 합친 칸 표에 줄·칸을 넣고 나눈 두 표 — 오른쪽 끝이 줄마다 맞고 합친 칸이 세 줄·세 칸',
    '⑨ 표(K4b): 바깥 굵은 파랑 선·윗줄 연파랑, 맨 오른쪽 칸·맨 아래 줄 합계 — 1 을 11 로 고치면 합계도 바뀜'];
let box = null;

// 40×30 빨간 네모 PNG (확인용 그림)
async function redPng() {
    const c = el('canvas', { width: 40, height: 30 });
    const g = c.getContext('2d');
    g.fillStyle = 'rgb(220, 40, 40)';
    g.fillRect(0, 0, 40, 30);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'png', w: 40, h: 30 };
}

const stamp = (d = new Date()) => `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

// 가짜 문서를 만들어 hwpx·hwp 로 저장 → [{ ext, name, loss }]
async function makeFiles(say) {
    const mod = await loadRhwp(say);
    say('문서 만드는 중…');
    const blank = new Uint8Array(await (await api.get('/api/hwpedit/blank')).arrayBuffer());
    const doc = new mod.HwpDocument(blank);
    try {
        buildCheckDoc(doc, await redPng(), stamp());
        const out = [];
        for (const ext of ['hwpx', 'hwp']) {
            const r = exportChecked(doc, ext);
            const saved = await api.postBytes('/api/hwpedit/save', { name: `한컴 확인용.${ext}`, new: true, ...lossFields(r.loss) }, r.bytes);
            out.push({ ext, name: saved.name, loss: r.loss });
        }
        return out;
    } finally {
        doc.free?.();
    }
}

// 윈도우가 아니면 서버가 '윈도우에서만' 오류를 돌려줌 (guarded 가 알림으로 보여 줌)
const openInHancom = (name, select = false) => guarded(async () => { await api.post('/api/hwpedit/open-output', { name, select }); });

function fileRow(f) {
    const lost = lossText(f.loss);
    return el('div', { style: 'display: flex; gap: 6px; align-items: center; flex-wrap: wrap' },
        el('b', { style: 'margin-right: auto' }, f.name),
        lost ? el('span.small', { style: 'color: var(--danger)' }, `빠진 것: ${lost}`) : null,
        el('button.btn', { type: 'button', onclick: guarded(async () => {
            box?.close();
            (await import('./hwpedit.js')).openHwpEditor({ output: f.name, name: f.name, float: true });   // 떠 있는 창: 한컴 창과 나란히 견주기 쉽게
        }) }, '앱에서 열기'),
        el('button.btn.primary', { type: 'button', onclick: openInHancom(f.name) }, '한컴에서 열기'));
}

function render(body, files) {
    clear(body);
    body.append(
        el('p', '앱이 저장한 한글 파일이 한컴 한글에서도 같은 모양인지 보는 가짜 문서(김가온·이하늘)예요. [만들기]를 누르면 hwpx·hwp 두 개가 \'만든 문서\'에 저장돼요.'),
        el('p.small.muted', '한컴에서 열어 아래 것들이 앱 화면과 같은지 봐 주세요.'),
        el('ul.small', { style: 'margin: 0; padding-left: 18px' }, LOOK.map(t => el('li', t))),
        ...(files ? files.map(fileRow) : []));
}

export function openHwpCheck() {
    box?.close();
    const body = el('div.modal-pad', { style: STACK });
    const state = el('span.small.muted', { style: 'margin-right: auto' });
    let files = null;
    const make = el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
        make.disabled = true;
        try {
            files = await makeFiles(m => { state.textContent = m; });
            state.textContent = `${stamp()} 만듦`;
            render(body, files);
            folder.hidden = false;
            toast(files.some(f => f.loss?.count) ? '만들었지만 빠진 것이 있어요 (빨간 글)' : '만들었어요. [한컴에서 열기]로 견주어 봐 주세요', files.some(f => f.loss?.count) ? 'error' : 'ok');
        } finally {
            make.disabled = false;
            if (!files) state.textContent = '';
        }
    }) }, '만들기');
    const folder = el('button.btn', { type: 'button', hidden: true, onclick: () => files && openInHancom(files[0].name, true)() }, '폴더에서 보기');
    box = modal({ title: '한컴 확인용 파일', wide: true, body, foot: [state, folder, make], onClose: () => { box = null; } });
    render(body, null);
}

registerView({ id: 'hwpcheck', icon: '🔎', label: '한컴 확인용 파일', dev: true, popup: true, renderSide() {}, open: openHwpCheck });

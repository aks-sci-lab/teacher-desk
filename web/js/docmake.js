// 문서를 만드는 모든 입구가 부르는 곳 (선생님 2026-12-22 '문서 만들기 창 하나로' 첫 단계, 앞서 12-08 쪽지·파일·폴더로 문서 만들기).
// - writeDoc: 새 문서 — 누르면 바로 AI 가 쓰고(desk/docdraft.py, 학교 문서 모양) 다 되면 오른쪽 문서 창으로 열림
// - fillForm: 양식 — 복사본을 편집기로 열고 바꿀 곳을 바로 채움(카드에서 보고 [넣기]). 원본은 그대로. 워드(.docx)만 예전 채팅 방식
// 화면(쪽지·공문·업무 폴더·문서 작성·에듀파인·채팅)은 이 함수들만 부름 → 둘째 단계의 '문서 만들기 창'이 이 자리에 들어옴.
import { setTabSource } from './memoctx.js';
import { offerBack } from './docback.js';
import { writeDocFrom, fillDocFrom, startFormChat } from './aidock.js';
import { docInFront } from './floatstack.js';
import { KINDS, guessKind } from './dockind.js';
import { createRefList } from './refpick.js';
import { api } from './api.js';
import { el, guarded, modal, toast } from './ui.js';

// 한글 편집기는 쓸 때 받음 — 켤 때 받는 화면 코드를 줄임(12-11 '켤 때 화면 나눠 받기')
const editor = () => import('./views/hwpedit.js');

// task: 무엇을 쓸지, src: 쪽지·공문·파일·폴더 { kind, title, from, body, id }, files: 참고할 업무 폴더 파일 경로(없으면 저절로 고름)
// blankTab: 손대지 않은 빈 새 문서 탭 — 그 자리에 열고 빈 탭은 닫음. label: 채팅에 남길 이름, quiet: 채팅 카드에서 눌러 이미 말이 있음
// 채팅에서 시켰으면(aidock-docask.js) request: 시킨 말 전체, talk: 앞서 나눈 대화(talkMust 면 그 내용으로), ask: 기록에 남길 질문
export function writeDoc({ task, src = null, files, blankTab = null, label = '', quiet = false, request = '', talk = '', talkMust = false, ask = '', refNote = '' }) {
    return writeDocFrom({ task, src, files, label, quiet, request, talk, talkMust, ask, refNote, open: async made => {
        const { openHwpEditor, closeIfBlank } = await editor();
        const here = blankTab && !blankTab.float;
        // 창으로 띄울 때는 쓴 글이 한눈에 보이게 문서만 넓게(편집 칸은 창 머리 [✎ 고치기] 나 문서 두 번 누름). 채팅으로 고치는 것은 그대로 됨
        const tab = await openHwpEditor({ output: made.file, name: made.file, ...(here ? {} : { float: true, winMode: 'right', view: true }) });
        docInFront();   // 보고 있던 쪽지·공문 창이 새 문서를 가리지 않게
        if (blankTab) closeIfBlank(blankTab.id);
        if (tab?.id && src && !src.once) setTabSource(tab.id, src);
        offerBack(tab, src);   // 쪽지·공문에서 만들었으면 창 위 [↩ 쪽지로]·[↩ 답장에 첨부]
        return tab;
    } });
}

// 발표 슬라이드: 참고할 자료를 고르는 문서 만들기 카드를 [슬라이드] 로 고른 채 채팅창에 띄움 (desk/docask.py _slides)
export const slidesCard = task => startFormChat({ prompt: `${task} 슬라이드 만들어 줘`, now: true });

// 쪽지·공문으로 만들어 둔 문서를 다시 엶 (쪽지·공문 창 '만든 것' 줄). made: { name, path | output }
export async function openMade(made) {
    const { openHwpEditor } = await editor();
    await openHwpEditor({ ...made, float: true, winMode: 'right', view: true });
    docInFront();
}

const isDocx = name => /\.docx$/i.test(name || '');
const isHwp = name => /\.hwpx?$/i.test(name || '');

// file: 내 PC 파일(File) 또는 path+name: 업무 폴더 파일. request: 적어 둔 부탁, files: 참고할 업무 폴더 파일 [{path, name}](없으면 저절로 고름)
export async function fillForm({ file = null, path = '', name = '', request = '', src = null, files = null }) {
    const title = file?.name || name || path.split('/').pop();
    if (isDocx(title)) { await startFormChat({ file, path, prompt: request }); return true; }   // 워드는 편집기가 없어 예전 방식(칸 이름을 물어보고 파일로)
    if (!isHwp(title)) { toast('양식은 .hwp · .hwpx · .docx 파일만 채울 수 있어요', 'error'); return null; }
    const { openHwpEditor } = await editor();
    const inDocs = document.getElementById('app')?.dataset.view === 'documents';   // 문서 작성 화면이면 그 자리 탭, 아니면 오른쪽 창
    const tab = await openHwpEditor({ ...(file ? { name: title, bytes: new Uint8Array(await file.arrayBuffer()) } : { path, name: title, copy: true }),
        ...(inDocs ? {} : { float: true, winMode: 'right' }) });
    if (tab?.id && src) setTabSource(tab.id, src);
    return fillDocFrom({ tabId: tab?.id, request, files });
}

// 열린 문서(탭)를 바로 채우기
export const fillOpen = (tabId, request = '', files = null, opts = {}) => fillDocFrom({ tabId, request, files, ...opts });

// ---------- 쪽지·공문에서 ----------
// src: memoctx.js 모양(id 있음), due: ' (기한: …)'. 종류가 분명하면 바로, 아니면 한 번 고름(짐작이 맨 앞)
export async function makeDocFromItem(src, { due = '', before } = {}) {
    const g = guessKind(src.title, src.body);
    const kind = g.sure ? g.kind : await askKind({ title: '어떤 문서를 만들까요?', first: g.kind,
        hint: `${src.kind} 「${src.title.slice(0, 40)}」 내용으로 써요. 누르면 바로 시작해요.` });
    if (!kind) return null;
    before?.();
    return writeDoc({ src, task: `「${src.title}」 ${kind} 작성${due}`.slice(0, 300), label: `${src.kind}${src.kind === '공문' ? '으로' : '로'} ${kind} 만들기: ${src.title}` });
}

// extra: 고르는 단추 위에 더 보일 것, ready(): 거짓이면 아직 시작 안 함(그 까닭은 부르는 쪽이 보여 줌)
function askKind({ title, first = '', hint = '', example = '', extra = null, ready = () => true }) {
    return new Promise(resolve => {
        let m = null, answer = null;
        const input = el('input', { type: 'text', placeholder: example || '직접 쓰기 — 예: 실험실 안전 점검 회신', maxlength: 80, 'aria-label': '직접 쓰기', style: 'width:100%' });
        const pick = v => { if (!v) { input.focus(); return; } if (!ready()) return; answer = v; m.close(); };
        input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); pick(input.value.trim()); } });
        const list = first ? [first, ...KINDS.filter(k => k !== first)] : KINDS;
        m = modal({ title, size: 'small', onClose: () => resolve(answer),
            body: el('div.modal-pad', { style: 'display:grid;gap:10px' }, hint ? el('p.small.muted', hint) : null, extra,
                el('div', { style: 'display:flex;flex-wrap:wrap;gap:6px' }, list.map(k => el(k === first ? 'button.btn.primary' : 'button.btn', { type: 'button', onclick: () => pick(k) }, k))), input),
            foot: [el(first ? 'button.btn' : 'button.btn.primary', { type: 'button', onclick: () => pick(input.value.trim()) }, '적은 대로 만들기')] });
        setTimeout(() => (first ? m.box.querySelector('.modal-pad button.primary') : extra ? input : m.box.querySelector('.modal-pad button'))?.focus(), 30);   // Enter 한 번이면 짐작한 종류로
    });
}

// ---------- 업무 폴더에서 (선생님 12-08 '파일·폴더 둘 다') ----------
// 파일: [이 파일처럼 새로 만들기] — 그 파일의 짜임(제목·항목 순서)을 본떠 새 한글 문서. 결과는 늘 한글(hwpx).
export async function makeDocLikeFile(f) {
    const src = await api.post('/api/docmake/source', { path: f.path });
    return writeDoc({ src, files: [f.path], label: `이 파일처럼 새로 만들기: ${src.title}`,
        task: `「${src.title}」와 같은 짜임(제목·항목 순서·표 칸 이름)으로 올해 쓸 새 문서. 옛 날짜·숫자·이름은 그대로 옮기지 말고 (확인 필요)로 남겨` });
}

// 폴더: [이 폴더 자료로 문서 만들기] — 무엇을 만들지 한 번 묻고(예시 단추 + 직접 쓰기) 그 폴더 최근 자료로 씀.
// 같은 창에서 읽을 파일을 보여 줌: 학생 정보가 있을 수 있는 파일은 체크를 꺼 두고, 쓰려면 선생님이 직접 켬 (2026-12-24 점검).
export const makeDocFromFolder = guarded(async dir => {
    const name = dir ? dir.split('/').pop() : '업무 폴더';
    const look = await api.post('/api/docmake/folder', { dir });
    const list = createRefList({ files: look.files, max: 6, title: '읽을 문서', sort: false, folders: false, onChange: n => { if (n) list.say(''); } });
    const left = [look.student && `학생 정보가 있을 수 있는 파일 ${look.student}개는 뺐어요. 꼭 필요하면 직접 체크하세요.`,
        look.old && `2년 넘은 문서 ${look.old}개도 뺐어요.`].filter(Boolean).join(' ');
    const what = await askKind({ title: `'${name}' 폴더 자료로 문서 만들기`, example: '직접 쓰기 — 예: 2학기 과학실 운영 결과 보고서',
        hint: '체크한 문서를 AI 가 읽고 새 한글 문서로 써요. 무엇을 만들지 누르면 바로 시작해요.',
        ready: () => { if (list.picked().length) return true; list.say('읽을 문서를 하나 이상 체크해 주세요.'); return false; },
        extra: el('div', list.node, left ? el('p.small', { style: 'margin:var(--sp-2) 0 0' }, left) : null) });
    if (!what) return;
    const src = await api.post('/api/docmake/source', { dir, files: list.picked().map(f => f.path) });
    await writeDoc({ src, files: src.used.map(f => f.path), label: `${name} 폴더 자료로 ${what} 만들기`, task: `「${name}」 폴더 자료로 만든 ${what}` });
});

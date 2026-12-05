// 📝 문서 작성 (0.6.83 정리):
// - ✎ 직접 쓰기 — 한글 편집기 (양식에서 시작 · 빈 문서 · 내 PC 파일 · 끌어다 놓기)
// - ✦ AI 채팅으로 양식 채우기 (양식을 올리면 오른쪽 AI 채팅창에서 필요한 내용을 물어보고 원본 서식 그대로 채움)
// - 📁 만든 문서 (AI 채팅·한글 편집기·텔레그램에서 만든 문서 받기·편집기로 열기)
import { api } from '../api.js';
import { el, clear, guarded, toast, download } from '../ui.js';
import { registerView, openTab, on } from '../shell.js';
import { openHwpEditor, openBlank, pickForm, pickLocal, restoreHwpTabs } from './hwpedit.js';
import { bindDropZone } from '../filedrag.js';
import { startFormChat } from '../aidock.js';

async function saveOutput(name) {
    const res = await api.get(`/api/folderdoc/output?name=${encodeURIComponent(name)}`);
    download(await res.blob(), name);
}

// 0.6.147(D3b) 만든 문서 → [평가] 새 평가 (방식 고르기 팝업 → AI 가 블록·채점 기준표로, evalwb.js receiveDoc)
const EVAL_DOC = /\.(hwpx?|docx|pdf|txt)$/i;
async function sendOutputToEval(name) {
    const res = await api.get(`/api/folderdoc/output?name=${encodeURIComponent(name)}`);
    const bytes = new Uint8Array(await (await res.blob()).arrayBuffer());
    const { sendDocToEval } = await import('./exam.js');
    sendDocToEval({ name, bytes });
}

export function openDocuments(opts = {}) {
    let offOutputs = null;
    const tab = openTab({
        id: 'documents', title: '문서 작성', menu: true, wide: true, refresh: false,
        onClose: () => { offOutputs?.(); offOutputs = null; },
        render(pane) {
            offOutputs?.();
            const outputs = el('div');

            const outputRow = (name, at) => el('li',
                el('span.ttl', name),
                el('span.meta', at, ' ',
                    el('button.btn.small', { onclick: guarded(() => saveOutput(name)) }, '받기'),
                    /\.hwpx?$/i.test(name) && el('button.btn.small', { onclick: () => openHwpEditor({ output: name }) }, '✎ 편집기로'),
                    EVAL_DOC.test(name) && el('button.btn.small', { title: '이 문서를 수행평가로 — [평가] 에 새 평가가 열리고 AI 가 문항을 블록·채점 기준표로 바꿔요', onclick: guarded(() => sendOutputToEval(name)) }, '📤 수행평가로 보내기')));

            const refresh = async () => {
                const state = await api.get('/api/folderdoc');
                const items = (state.outputs || []).map(o => outputRow(o.name, o.at));
                clear(outputs, items.length ? el('ul.list', items) : el('div.empty', '아직 만든 문서가 없습니다'));
            };

            const hwpCard = el('div.card.drop-card',
                el('h3', '✎ 직접 쓰기 — 한글 편집기'),
                el('p.small', '한글 파일을 쪽 모양 그대로 보면서 글·표를 고치고 새 이름(_고침)으로 저장합니다. 원본은 바뀌지 않아요. (.hwp · .hwpx 파일을 여기에 끌어다 놓아도 바로 열려요)'),
                el('div.row', { style: 'position: relative; gap: 6px' },
                    el('button.btn.small.primary', { onclick: guarded(e => pickForm(e.currentTarget)) }, '📂 양식에서 시작'),
                    el('button.btn.small', { onclick: () => openBlank() }, '📄 빈 문서'),
                    el('button.btn.small', { onclick: () => pickLocal() }, '💻 내 PC 파일 열기')));
            bindDropZone(hwpCard, {
                accept: '.hwp,.hwpx', acceptDesk: true,
                onOsFiles: guarded(async ([file]) => {
                    openHwpEditor({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
                }),
                onDeskFile: f => openHwpEditor({ path: f.path, name: f.name }),
                onReject: msg => toast(msg, 'error'),
            });

            const formInput = el('input', {
                type: 'file', accept: '.hwp,.hwpx,.docx', hidden: true,
                onchange: guarded(async e => {
                    const file = e.target.files[0];
                    e.target.value = '';
                    if (file) await startFormChat({ file });
                }),
            });
            const aiCard = el('div.card.drop-card',
                el('h3', '✦ AI 채팅으로 양식 채우기'),
                el('p.small', '학교 양식(.hwp · .hwpx · .docx)을 올리거나 이 카드에 끌어다 놓으면, 오른쪽 AI 채팅창에서 필요한 항목을 물어보고 원본 모양 그대로 채워 드립니다.'),
                el('div.row', { style: 'position: relative; gap: 6px; margin-top: 6px' },
                    el('button.btn.small.primary', {
                        onclick: guarded(e => pickForm(e.currentTarget, {
                            title: 'AI 채팅으로 채울 양식 고르기 (원본은 그대로)',
                            onPick: f => startFormChat({ path: f.path }),
                        })),
                    }, '📄 양식 폴더에서'),
                    el('button.btn.small', { onclick: () => formInput.click() }, '💻 내 PC 양식 올리기'),
                    el('button.btn.small', { onclick: () => startFormChat() }, '✦ AI 채팅 열기'),
                    formInput));
            bindDropZone(aiCard, {
                accept: '.hwp,.hwpx,.docx', acceptDesk: true,
                onOsFiles: guarded(async ([file]) => startFormChat({ file })),
                onDeskFile: guarded(async f => startFormChat({ path: f.path })),
                onReject: msg => toast(msg, 'error'),
            });

            const outCard = el('div.card',
                el('h3', '📁 만든 문서'),
                el('p.small.muted', 'AI 채팅으로 채운 양식이나 한글 편집기에서 저장한 문서가 여기에 모입니다. 학생 이름은 ○○○ 로 비워 둡니다.'),
                outputs);

            pane.append(el('div', { style: 'padding: 16px; max-width: 920px' },
                el('h2', '문서 작성'),
                hwpCard,
                aiCard,
                outCard));

            offOutputs = on('outputs-changed', guarded(refresh));
            guarded(refresh)();
        },
    });
    restoreHwpTabs({ activate: !opts.task });
    if (opts.task) startFormChat({ prompt: opts.task });
    return tab;
}

registerView({ id: 'documents', icon: '문서', label: '문서 작성', noSide: true, renderSide() {}, open: openDocuments });

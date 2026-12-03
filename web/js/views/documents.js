// 📝 문서 작성 (0.6.1): 업무 폴더 색인(누를 때만) → 할 작업으로 관련 파일 찾기 → 새 문서 또는 학교 서식 그대로 채우기
// 0.6.55 (선생님 2026-12-01 정리안 "제안 1~4 모두"): '직접 쓰기(한글 편집기)' 와 'AI 로 만들기' 두 덩어리만.
//   업무 폴더 고르기·읽기는 파일 탐색기로, 파일 정리는 정리 도우미로 옮김, 결과 칸과 만든 문서 칸을 하나로, 서식은 양식 폴더에서도.
import { api } from '../api.js';
import { el, clear, guarded, toast, download } from '../ui.js';
import { registerView, openTab } from '../shell.js';
import { openHwpEditor, openBlank, pickForm, pickLocal, restoreHwpTabs } from './hwpedit.js';
import { openFiles } from './files.js';
import { workFolderLine } from './workfolder.js';
import { bindDropZone } from '../filedrag.js';

let poll = null;

function thisYear() {   // 학년도 (3월 시작)
    const d = new Date();
    return d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1;
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',', 2)[1] || '');
        r.onerror = () => reject(new Error('파일을 읽을 수 없습니다'));
        r.readAsDataURL(file);
    });
}

async function saveOutput(name) {
    const res = await api.get(`/api/folderdoc/output?name=${encodeURIComponent(name)}`);
    download(await res.blob(), name);
}

// opts (0.6.35 수신함 공문의 [보고서 초안]): { task, itemId, itemTitle } — 할 작업을 채우고 그 공문을 참고자료로
export function openDocuments(opts = {}) {
    const tab = openTab({ id: 'documents', title: '문서 작성', menu: true, wide: true, refresh: !!opts.task,
        onClose: () => { clearInterval(poll); poll = null; },
        render(pane) {
            // 다시 그릴 때(공문 [보고서 초안] 등) 예전 화면의 타이머를 멈추고 새 화면이 다시 등록
            clearInterval(poll); poll = null;
            let state = null;
            let picked = new Set();
            let found = [];
            let searched = false;   // [관련 파일 찾기]를 한 번이라도 누름 (처음부터 '못 찾음' 이 보이지 않게)
            let fromItem = opts.itemId ? { id: opts.itemId, title: opts.itemTitle || '' } : null;
            let guess = { category: '', form_suggest: null };
            let previewUrl = null, previewKey = null;

            // 업무 폴더 (0.6.55 고르기·읽기는 파일 탐색기 한 곳에, 여기는 한 줄만)
            const folderBox = el('div');
            const indexInfo = el('p.small');
            const jobLine = el('p.small', { role: 'status', 'aria-live': 'polite' });

            // ② 할 작업과 관련 파일
            const task = el('textarea', { rows: 3, maxLength: 300,
                placeholder: '예: 2학기 과학과 협의회 회의록 작성 (10월 15일 과학실 2, 참석 5명)' });
            const results = el('div');
            const find = async () => {
                const r = await api.get(`/api/folderdoc/search?q=${encodeURIComponent(task.value)}`);
                found = r.files;
                searched = true;
                guess = { category: r.category || '', form_suggest: r.form_suggest || null };
                // 0.6.35 같은 분류의 지난 학년도 문서를 먼저 체크 (없으면 점수 높은 3개)
                const past = found.filter(f => guess.category && f.category === guess.category && f.year && f.year < thisYear());
                picked = new Set((past.length ? past : found).slice(0, 3).map(f => f.path));
                renderResults();
            };
            const findBtn = el('button.btn', { onclick: guarded(async () => {
                if (!task.value.trim()) return toast('할 작업을 먼저 적어 주세요', 'error');
                await find();
            }) }, '관련 파일 찾기');
            const useAsForm = path => guarded(async () => {
                await api.post('/api/folderdoc/form-from-file', { path });
                toast('이 파일을 서식으로 올렸습니다. 아래 ② 학교 서식에서 채울 자리를 확인하세요.');
                await refresh();
                renderResults();
            });
            const itemChip = el('div');
            const renderItemChip = () => clear(itemChip, fromItem && el('p.small',
                '📨 참고: 공문 「', el('b', fromItem.title), '」 의 요약·본문을 함께 보냅니다 ',
                el('button.btn.small', { onclick: () => { fromItem = null; renderItemChip(); } }, '빼기')));
            const renderResults = () => clear(results,
                !found.length && searched && el('div.empty', state && state.index.files ? '관련 파일을 찾지 못했습니다. 작업 내용을 다르게 적어 보세요.'
                    : '아직 업무 폴더 파일을 읽지 않았습니다. 위의 [파일 탐색기에서 읽기 시작]을 먼저 누르세요.'),
                guess.category && el('p.small', `분류: 📁 ${guess.category} (같은 분류의 예전 문서를 먼저 체크했습니다)`),
                guess.form_suggest && !(state && state.form && state.form.name === guess.form_suggest.path.split('/').pop()) && el('p',
                    `📄 ${guess.form_suggest.form ? '양식 폴더의 ' : guess.form_suggest.past ? `${guess.form_suggest.year}학년도 ` : ''}「${guess.form_suggest.path.split('/').pop()}」 를 서식으로 쓸까요? `,
                    el('button.btn.small.primary', { onclick: useAsForm(guess.form_suggest.path) }, '서식으로 쓰기')),
                found.length > 0 && el('p.small', '체크한 파일만 참고합니다 (최대 8개). 파일에서 작업과 관계있는 줄만 골라 AI 에 보냅니다.'),
                found.length > 0 && el('ul.list', found.map(f => {
                    const cb = el('input', { type: 'checkbox', checked: picked.has(f.path),
                        onchange: e => { e.target.checked ? picked.add(f.path) : picked.delete(f.path); } });
                    return el('li', el('label.check', cb, el('span.ttl', f.path)),
                        el('span.meta', f.year ? el('span.tag', `${f.year}학년도`) : null, ' ', f.summary || f.snippet, ' ',
                            f.form_ok && el('button.btn.small', { title: '이 파일의 모양 그대로 칸만 채웁니다', onclick: useAsForm(f.path) }, '서식으로')));
                })));

            // ② 서식 (선택): 양식 폴더에서 고르기(한글 편집기 [양식에서 시작]과 같은 목록) 또는 내 PC 파일 올리기·끌어다 놓기
            const formInfo = el('div');
            const uploadFormFile = async file => {
                if (!file) return;
                if (file.size > 10 * 1024 * 1024) return toast('서식 파일이 너무 큽니다 (10MB 초과)', 'error');
                await api.post('/api/folderdoc/form', { name: file.name, data: await fileToBase64(file) });
                toast(`서식 「${file.name}」 을(를) 올렸습니다.`);
                await refresh();
            };
            const formInput = el('input', { type: 'file', accept: '.hwp,.hwpx,.docx', hidden: true, onchange: guarded(async e => {
                const file = e.target.files[0];
                e.target.value = '';
                await uploadFormFile(file);
            }) });
            const formBtns = el('div.row', { style: 'position: relative; gap: 6px; margin: 6px 0' },
                el('button.btn.small', { onclick: guarded(e => pickForm(e.currentTarget, { title: 'AI 로 채울 서식 고르기 (원본은 그대로)',
                    onPick: f => useAsForm(f.path)() })) }, '📄 양식 폴더에서'),
                el('button.btn.small', { onclick: () => formInput.click() }, '내 PC 파일 올리기'), formInput);
            const fmt = el('select', el('option', { value: 'docx' }, '워드 .docx (권장)'), el('option', { value: 'hwpx' }, '한글 .hwpx'));
            const renderForm = async () => {
                const f = state.form;
                if (!f) return clear(formInfo, el('p.small', '서식 없이 새 문서로 만듭니다. 파일 형식: '), fmt);
                const key = `${f.name}|${f.fields.length}`;
                if (f.preview && previewKey !== key) {   // 2초마다 새로 고칠 때 그림을 다시 받지 않게
                    const res = await api.get('/api/folderdoc/form/preview');
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    previewUrl = URL.createObjectURL(await res.blob());
                    previewKey = key;
                }
                const img = f.preview ? el('img', { src: previewUrl, alt: '서식 첫 쪽 미리보기', style: 'max-width: 260px; border: 1px solid var(--line); display: block; margin: 8px 0' }) : null;
                clear(formInfo,
                    el('p', el('b', f.name), ` · 채울 자리 ${f.fields.length}곳 `,
                        el('button.btn.small', { onclick: guarded(async () => { await api.del('/api/folderdoc/form'); await refresh(); }) }, '서식 빼기')),
                    img || el('p.small', '이 서식에는 미리보기 그림이 없습니다 (한글에서 저장하면 생깁니다).'),
                    el('p.small', '서식의 글꼴·색·표는 그대로 두고 아래 자리의 글만 바꿉니다. 지금 글은 작년 내용(본보기)입니다.'),
                    el('ul.list', f.fields.map(x => el('li', el('span.ttl', `${x.id} [${x.label}]`), el('span.meta', x.text || '(빈칸)')))));
            };

            // ③ 만들기와 만든 문서 (0.6.55 결과 칸과 '만든 문서' 칸을 하나로: 방금 만든 문서는 목록 맨 위에 채운 내용과 함께)
            const makeBtn = el('button.btn.primary', { onclick: guarded(async () => {
                if (!task.value.trim()) return toast('할 작업을 먼저 적어 주세요', 'error');
                if (!picked.size && !fromItem) return toast('참고할 파일을 하나 이상 체크하세요', 'error');
                await api.post('/api/folderdoc/draft', { task: task.value, files: [...picked].slice(0, 8),
                    use_form: !!state.form, format: fmt.value, item_id: fromItem ? fromItem.id : undefined });
                toast('문서를 만드는 중입니다. 1~3분 걸릴 수 있습니다.');
                await refresh();
            }) }, '문서 만들기');
            const outputs = el('div');
            let latest = null;   // 방금 만든 문서 (목록 맨 위에 채운 내용과 함께)

            const outputRow = (name, at, detail) => el('li', detail ? { class: 'doc-latest' } : {},
                el('span.ttl', detail ? '🆕 ' : '', name),
                el('span.meta', at, ' ', el('button.btn.small' + (detail ? '.primary' : ''), { onclick: guarded(() => saveOutput(name)) }, '받기'),
                    /\.hwpx?$/i.test(name) && el('button.btn.small', { onclick: () => openHwpEditor({ output: name }) }, '✎ 편집기로')),
                detail);
            const latestDetail = r => el('div', { style: 'flex-basis: 100%' },
                el('p.small', `AI 에 보낸 글 ${r.prompt_chars.toLocaleString()}자 (참고 자료 ${r.materials_chars.toLocaleString()}자)`),
                r.filled && el('ul.list', r.filled.map(x => el('li', el('span.ttl', `${x.id} [${x.label}]`), el('span.meta', x.text)))),
                r.not_filled && r.not_filled.length > 0 && el('p.small', `채우지 못한 칸: ${r.not_filled.join(', ')}`),
                r.text && el('pre.text', { style: 'white-space: pre-wrap; max-height: 320px; overflow: auto' }, r.text),
                el('p.small', '날짜·숫자·이름은 원본과 꼭 맞춰 보세요. 학생 이름은 ○○○ 로 비워 두었습니다. 한글에서 열어 모양을 확인한 뒤 저장하세요.'));

            const renderJob = () => {
                const j = state.job;
                const running = !!j.running;
                makeBtn.disabled = running;
                const p = j.progress;
                jobLine.textContent = j.running === 'index'
                    ? `업무 폴더를 읽는 중… ${p && p.total ? `${p.done}/${p.total}` : ''} (끝나면 [문서 만들기]를 누를 수 있어요)`
                    : running ? '문서를 만드는 중… (AI 가 쓰는 중, 1~3분)'
                        : j.error && j.failed === 'draft' ? `⚠ ${j.error}` : '';
                const r = j.result;
                latest = r && r.kind === 'draft' && !running ? r : null;
                if (running && !poll) poll = setInterval(guarded(refresh), 2000);
                if (!running && poll) { clearInterval(poll); poll = null; }
            };

            const refresh = async () => {
                state = await api.get('/api/folderdoc');
                const ix = state.index;
                clear(folderBox, workFolderLine({ folder: state.folder || '', onSaved: refresh }));
                clear(indexInfo, !state.folder ? '업무 폴더를 고르면 그 안의 파일을 참고해 문서를 만듭니다.'
                    : ix.files ? [`읽어 둔 파일 ${ix.files.toLocaleString()}개 · AI 요약 ${ix.summarized.toLocaleString()}개 · 마지막 ${ix.last} `,
                        el('button.btn.small', { onclick: () => openFiles() }, '파일 탐색기에서 보기·다시 읽기')]
                        : ['아직 업무 폴더 파일을 읽지 않았습니다. ', el('button.btn.small.primary', { onclick: () => openFiles() }, '파일 탐색기에서 읽기 시작')]);
                renderJob();
                await renderForm();
                const items = state.outputs.map(o => outputRow(o.name, o.at, latest && latest.file === o.name ? latestDetail(latest) : null));
                if (latest && !state.outputs.some(o => o.name === latest.file)) items.unshift(outputRow(latest.file, '', latestDetail(latest)));
                const at = items.findIndex(li => li.classList.contains('doc-latest'));
                if (at > 0) items.unshift(items.splice(at, 1)[0]);   // 방금 만든 문서는 맨 위로
                clear(outputs, items.length ? el('ul.list', items) : el('div.empty', '아직 만든 문서가 없습니다'));
            };

            const hwpCard = el('div.card.drop-card', el('h3', '✎ 직접 쓰기 — 한글 편집기'),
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

            const formCard = el('div.card.drop-card', el('h3', '② 학교 서식 (선택)'),
                el('p.small', '서식(.hwp · .hwpx · .docx)을 고르거나 파일 탐색기에서 이 카드에 끌어다 놓으면 그 모양 그대로 칸만 채웁니다. 고르지 않으면 새 문서로 만듭니다.'), formBtns, formInfo);
            bindDropZone(formCard, {
                accept: '.hwp,.hwpx,.docx', acceptDesk: true,
                onOsFiles: guarded(async ([file]) => uploadFormFile(file)),
                onDeskFile: f => useAsForm(f.path)(),
                onReject: msg => toast(msg, 'error'),
            });

            pane.append(el('div', { style: 'padding: 16px; max-width: 860px' },
                el('h2', '문서 작성'),
                hwpCard,
                el('h3', { style: 'margin: 20px 0 4px' }, '🤖 AI 로 만들기'),
                el('p.small', '할 작업을 적으면 업무 폴더에서 관련 파일을 찾아 새 문서를 쓰거나 학교 서식의 칸을 채웁니다. '
                    + 'AI 는 설정 → AI 의 \'업무자료 AI\' 가 맡습니다. 학생 이름·연락처는 가려서 보내고, 답은 이 PC 에서만 원래대로 되돌립니다.'),
                folderBox, indexInfo,
                el('div.card', el('h3', '① 할 작업과 참고 파일'), task, itemChip, el('div.row', { style: 'margin: 8px 0' }, findBtn), results),
                formCard,
                el('div.card', el('h3', '③ 만들기와 만든 문서'), el('div.row', makeBtn), jobLine, outputs)));
            guarded(refresh)();
            renderItemChip();
            if (opts.task) {
                task.value = opts.task;
                guarded(find)();
            } else renderResults();
        } });
    restoreHwpTabs({ activate: !opts.task });
    return tab;
}

registerView({ id: 'documents', icon: '문서', label: '문서 작성', noSide: true, renderSide() {}, open: openDocuments });

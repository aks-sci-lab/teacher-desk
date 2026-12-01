// 📝 문서 작성 (0.6.1): 업무 폴더 색인(누를 때만) → 할 작업으로 관련 파일 찾기 → 새 문서 또는 학교 서식 그대로 채우기
import { api } from '../api.js';
import { el, clear, guarded, toast, download } from '../ui.js';
import { registerView, openTab } from '../shell.js';
import { saveSettings } from '../store.js';
import { openHwpEditor, openBlank, pickForm, pickLocal } from './hwpedit.js';

let poll = null;
let orgPoll = null;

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
    return openTab({ id: 'documents', title: '문서 작성', menu: true, wide: true, refresh: !!opts.task,
        onClose: () => { clearInterval(poll); poll = null; clearInterval(orgPoll); orgPoll = null; },
        render(pane) {
            // 다시 그릴 때(공문 [보고서 초안] 등) 예전 화면의 타이머를 멈추고 새 화면이 다시 등록
            clearInterval(poll); poll = null; clearInterval(orgPoll); orgPoll = null;
            let state = null;
            let picked = new Set();
            let found = [];
            let fromItem = opts.itemId ? { id: opts.itemId, title: opts.itemTitle || '' } : null;
            let guess = { category: '', form_suggest: null };
            let previewUrl = null, previewKey = null;

            // ① 업무 폴더와 색인
            const folder = el('input', { type: 'text', style: 'flex: 1', placeholder: '예: D:\\업무\\2026 과학과' });
            const browse = el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                browse.disabled = true;
                toast('찾아보기 창을 열었습니다. 작업 표시줄에서 창을 확인하세요.');
                try {
                    const r = await api.post('/api/pick', { purpose: 'folderdoc' });
                    if (r.path) { folder.value = r.path; await saveFolder(); }
                } finally { browse.disabled = false; }
            }) }, '찾아보기');
            const saveFolder = guarded(async () => {
                await saveSettings({ folderdoc_folder: folder.value });
                toast('폴더를 저장했습니다. [색인 만들기]를 누르면 읽기 시작합니다.');
                await refresh();
            });
            folder.addEventListener('change', saveFolder);
            const withAI = el('input', { type: 'checkbox' });
            const resum = el('input', { type: 'checkbox' });
            const indexInfo = el('p.small');
            const indexBtn = el('button.btn.primary', { onclick: guarded(async () => {
                await api.post('/api/folderdoc/index', { ai: withAI.checked, resummarize: withAI.checked && resum.checked });
                toast(withAI.checked ? '색인을 시작했습니다. AI 요약은 파일당 30초~1분 걸립니다.' : '색인을 시작했습니다.');
                await refresh();
            }) }, '색인 만들기');
            const stopBtn = el('button.btn.danger', { hidden: true, onclick: guarded(async () => {
                await api.post('/api/folderdoc/stop');
                toast('지금 읽는 파일까지 마치고 멈춥니다.');
            }) }, '멈추기');
            const jobLine = el('p.small', { role: 'status', 'aria-live': 'polite' });

            // ② 할 작업과 관련 파일
            const task = el('textarea', { rows: 3, maxLength: 300,
                placeholder: '예: 2학기 과학과 협의회 회의록 작성 (10월 15일 과학실 2, 참석 5명)' });
            const results = el('div');
            const find = async () => {
                const r = await api.get(`/api/folderdoc/search?q=${encodeURIComponent(task.value)}`);
                found = r.files;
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
                toast('이 파일을 서식으로 올렸습니다. 아래 ③ 에서 채울 자리를 확인하세요.');
                await refresh();
                renderResults();
            });
            const itemChip = el('div');
            const renderItemChip = () => clear(itemChip, fromItem && el('p.small',
                '📨 참고: 공문 「', el('b', fromItem.title), '」 의 요약·본문을 함께 보냅니다 ',
                el('button.btn.small', { onclick: () => { fromItem = null; renderItemChip(); } }, '빼기')));
            const renderResults = () => clear(results,
                !found.length && el('div.empty', state && state.index.files ? '관련 파일을 찾지 못했습니다. 작업 내용을 다르게 적어 보세요.'
                    : '아직 색인이 없습니다. 위에서 [색인 만들기]를 먼저 누르세요.'),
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

            // ③ 서식 (선택)
            const formInfo = el('div');
            const formInput = el('input', { type: 'file', accept: '.hwp,.hwpx,.docx', onchange: guarded(async e => {
                const file = e.target.files[0];
                if (!file) return;
                if (file.size > 10 * 1024 * 1024) return toast('서식 파일이 너무 큽니다 (10MB 초과)', 'error');
                await api.post('/api/folderdoc/form', { name: file.name, data: await fileToBase64(file) });
                e.target.value = '';
                await refresh();
            }) });
            const fmt = el('select', el('option', { value: 'docx' }, '워드 .docx (권장)'), el('option', { value: 'hwpx' }, '한글 .hwpx'));
            const renderForm = async () => {
                const f = state.form;
                if (!f) return clear(formInfo, el('p.small', '서식을 올리지 않으면 새 문서로 만듭니다: '), fmt);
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

            // ④ 만들기와 결과
            const makeBtn = el('button.btn.primary', { onclick: guarded(async () => {
                if (!task.value.trim()) return toast('할 작업을 먼저 적어 주세요', 'error');
                if (!picked.size && !fromItem) return toast('참고할 파일을 하나 이상 체크하세요', 'error');
                await api.post('/api/folderdoc/draft', { task: task.value, files: [...picked].slice(0, 8),
                    use_form: !!state.form, format: fmt.value, item_id: fromItem ? fromItem.id : undefined });
                toast('문서를 만드는 중입니다. 1~3분 걸릴 수 있습니다.');
                await refresh();
            }) }, '문서 만들기');
            const resultBox = el('div');
            const outputs = el('div');

            // ⑤ 파일 정리 (0.6.32): 미리보기 → [옮기기] → [되돌리기]. 업무 폴더 안에서 옮기기만 (지우기·덮어쓰기 없음)
            let plan = null;
            const orgMode = el('select',
                el('option', { value: 'type' }, '종류별 (한글 문서·엑셀·PDF·그림…)'),
                el('option', { value: 'month' }, '연월별 (파일을 마지막으로 고친 달: 2026-11…)'),
                el('option', { value: 'keyword' }, '주제별 (파일 이름의 낱말로)'),
                el('option', { value: 'ai' }, '🤖 AI 분류 (정한 폴더 안에서만, 학년도별)'));
            const orgRecursive = el('input', { type: 'checkbox' });
            const orgRules = el('textarea', { rows: 4, maxLength: 3000, hidden: true,
                placeholder: '한 줄에 하나: 폴더이름: 낱말, 낱말\n예: 협의회: 협의회, 회의록' });
            // 0.6.35 AI 분류: 들어갈 폴더 목록·학년도 폴더·금요일 미리보기
            const aiFolders = el('textarea', { rows: 6, maxLength: 3000,
                placeholder: '한 줄에 하나: 폴더이름: 낱말, 낱말\n예: 과학과·협의회: 협의회, 회의록' });
            const byYear = el('input', { type: 'checkbox', checked: true });
            const weekly = el('input', { type: 'checkbox', onchange: guarded(async e => {
                await saveSettings({ fileorg_weekly: e.target.checked });
                toast(e.target.checked ? '매주 금요일 방과 후 정리 미리보기를 텔레그램으로 보냅니다' : '금요일 미리보기를 껐습니다');
            }) });
            const aiLimits = el('p.small');
            const aiBox = el('div', { hidden: true },
                el('div.field', el('span', '들어갈 폴더 (AI 는 이 목록 안에서만 고름)'), aiFolders),
                el('label.check', byYear, el('span', '학년도 폴더 아래로'), el('span.hint', '예: 2026학년도/과학과·협의회 (3월 시작)')),
                el('label.check', weekly, el('span', '매주 금요일 방과 후 미리보기를 텔레그램으로'),
                    el('span.hint', '옮기지는 않고 미리보기만 보냅니다. [옮기기]를 눌러야 옮깁니다')),
                aiLimits);
            orgMode.addEventListener('change', () => {
                orgRules.hidden = orgMode.value !== 'keyword';
                aiBox.hidden = orgMode.value !== 'ai';
            });
            const orgBox = el('div');
            const orgHistory = el('div');
            const renderHistory = async () => {
                const r = await api.get('/api/fileorg');
                if (!orgRules.value) orgRules.value = r.rules || r.example;
                if (!aiFolders.value) aiFolders.value = r.ai.folders;
                byYear.checked = r.ai.by_year;
                weekly.checked = r.weekly;
                aiLimits.textContent = `AI 는 파일 이름과 색인 요약만 봅니다 (파일을 열지 않음). 한 번에 AI 최대 ${r.limits.calls}번·파일 ${r.limits.moves}개, `
                    + `최근 ${r.limits.recent_days}일 안에 고친 파일·자신 없는 파일은 그대로 둡니다.` + (r.ai_enabled ? '' : ' ⚠ 설정 → AI 를 먼저 켜세요.');
                renderAiJob(r);
                clear(orgHistory, r.history.length ? el('ul.list', r.history.map(h => el('li',
                    el('span.ttl', `${h.at} · ${h.mode} · ${h.moved}개`),
                    el('span.meta', h.undone ? '되돌림' : el('button.btn.small', { onclick: guarded(async () => {
                        const u = await api.post('/api/fileorg/undo', { id: h.id });
                        toast(`파일 ${u.restored}개를 제자리로 돌려놓았습니다` + (u.skipped_count ? ` (건너뜀 ${u.skipped_count}개)` : ''));
                        await renderHistory(); await refresh();
                    }) }, '되돌리기'))))) : el('p.small', '아직 정리한 기록이 없습니다.'));
            };
            let aiWaiting = false;   // AI 분류를 시작했음 (진행 중 상태를 한 번도 못 보고 끝났어도 결과를 보이게)
            const renderAiJob = r => {
                const j = r.ai_job;
                if (j.running) {
                    const p = j.progress;
                    clear(orgBox, el('p', el('span.spin'), ` AI 가 나누는 중… ${p && p.total ? `(${p.done + 1}/${p.total}번째 묶음)` : ''} 끝나면 미리보기가 나옵니다.`));
                    if (!orgPoll) orgPoll = setInterval(guarded(renderHistory), 3000);
                    return;
                }
                if (orgPoll || aiWaiting) {
                    clearInterval(orgPoll); orgPoll = null; aiWaiting = false;
                    if (j.error) clear(orgBox, el('p.small', { style: 'color: var(--danger)' }, `⚠ ${j.error}`));
                    else if (r.plan) renderPlan(r.plan);
                }
            };
            const orgPreviewBtn = el('button.btn', { onclick: guarded(async () => {
                if (orgMode.value === 'ai') {
                    await api.post('/api/fileorg/preview', { mode: 'ai', recursive: orgRecursive.checked,
                        folders: aiFolders.value, by_year: byYear.checked });
                    aiWaiting = true;
                    toast('AI 분류를 시작했습니다. 파일 수에 따라 몇 분 걸립니다.');
                    return renderHistory();
                }
                renderPlan(await api.post('/api/fileorg/preview', { mode: orgMode.value, recursive: orgRecursive.checked,
                    rules: orgMode.value === 'keyword' ? orgRules.value : undefined }));
            }) }, '미리보기');
            const renderPlan = p => {
                plan = p;
                const notes = [plan.unsure ? `AI 가 자신 없어 그대로 둔 파일 ${plan.unsure}개` : '',
                    plan.recent ? `최근 고친 파일 ${plan.recent}개는 그대로` : ''].filter(Boolean).join(' · ');
                if (!plan.count) return clear(orgBox, el('div.empty', `옮길 파일이 없습니다 (그대로 둘 파일 ${plan.kept}개).` + (notes ? ` ${notes}` : '')));
                const applyBtn = el('button.btn.primary', { onclick: guarded(async () => {
                    applyBtn.disabled = true;
                    toast('파일을 옮기는 중입니다…');
                    const r = await api.post('/api/fileorg/apply', { id: plan.id });
                    plan = null;
                    clear(orgBox, el('p', `✅ 파일 ${r.moved}개를 옮겼습니다.`),
                        r.skipped_count > 0 && el('p.small', `건너뜀 ${r.skipped_count}개 (열려 있거나 미리보기 뒤 바뀐 파일): `
                            + r.skipped.slice(0, 5).map(x => `${x.file} — ${x.why}`).join(' · ')));
                    await renderHistory(); await refresh();
                }) }, `${plan.count}개 옮기기`);
                clear(orgBox,
                    el('p', el('b', `${plan.mode_name}: 파일 ${plan.count}개를 옮깁니다`), ` (그대로 둘 파일 ${plan.kept}개) · `,
                        plan.groups.map(([g, n]) => `📁 ${g} ${n}개`).join(' · ')),
                    plan.limit && el('p.small', `파일이 많아 한 번에 ${plan.max.toLocaleString()}개까지만 옮깁니다. 끝나면 다시 하세요.`),
                    notes && el('p.small', notes),
                    el('ul.list', { style: 'max-height: 260px; overflow: auto' }, plan.moves.map(m => el('li',
                        el('span.ttl', m.src), el('span.meta', `→ ${m.dst}`)))),
                    plan.count > plan.moves.length && el('p.small', `… 외 ${plan.count - plan.moves.length}개`),
                    el('div.row', applyBtn, el('button.btn', { onclick: () => { plan = null; clear(orgBox); } }, '취소')));
            };

            const renderJob = () => {
                const j = state.job;
                const running = !!j.running;
                indexBtn.disabled = running; makeBtn.disabled = running;
                stopBtn.hidden = j.running !== 'index';
                const p = j.progress;
                jobLine.textContent = running
                    ? (j.running === 'index' ? `색인 중… ${p && p.total ? `${p.done}/${p.total} (새로 읽음 ${p.fresh || 0}) ${p.file}` : ''}` : '문서를 만드는 중… (AI 가 쓰는 중)')
                    : j.error ? `⚠ ${j.error}` : '';
                const r = j.result;
                if (r && r.kind === 'draft' && !running) {
                    clear(resultBox, el('div.card',
                        el('h3', '만든 문서'),
                        el('p', el('b', r.file), ' ', el('button.btn.small.primary', { onclick: guarded(() => saveOutput(r.file)) }, '받기'), /\.hwpx?$/i.test(r.file) && el('button.btn.small', { onclick: () => openHwpEditor({ output: r.file }) }, '✎ 편집기로')),
                        el('p.small', `AI 에 보낸 글 ${r.prompt_chars.toLocaleString()}자 (참고 자료 ${r.materials_chars.toLocaleString()}자)`),
                        r.filled && el('ul.list', r.filled.map(x => el('li', el('span.ttl', `${x.id} [${x.label}]`), el('span.meta', x.text)))),
                        r.not_filled && r.not_filled.length > 0 && el('p.small', `채우지 못한 칸: ${r.not_filled.join(', ')}`),
                        r.text && el('pre.text', { style: 'white-space: pre-wrap; max-height: 320px; overflow: auto' }, r.text),
                        el('p.small', '날짜·숫자·이름은 원본과 꼭 맞춰 보세요. 한글에서 열어 모양을 확인한 뒤 저장하세요.')));
                } else if (j.error && !running && j.failed === 'draft') {
                    clear(resultBox, el('p.small', { style: 'color: var(--danger)' }, `⚠ ${j.error}`));
                } else if (r && r.kind === 'index' && !running) {
                    clear(resultBox, el('p.small', `색인 끝: 파일 ${r.files}개 (새로 읽음 ${r.new}, 그대로 ${r.unchanged}, AI 요약 ${r.summarized}, 못 읽음 ${r.errors})`
                        + (r.limit ? ' · 파일이 너무 많아 앞 3,000개만 읽었습니다' : '') + (r.stopped ? ' · 중간에 멈춤' : '')
                        + (r.resummarized ? ` · 새 모양으로 다시 요약 ${r.resummarized}` : '')
                        + (r.cloud_later ? ` · 동기화 폴더라 ${r.cloud_later}개는 다음에 (PC 부담을 줄이려 한 번에 100개씩, 30MB 넘는 파일은 읽지 않음 — 다시 누르면 이어서)` : '')
                        + (r.old_left ? ` · 예전 모양 요약 ${r.old_left}개 남음 (아래 체크 후 다시 누르면 100개씩)` : '')));
                }
                if (running && !poll) poll = setInterval(guarded(refresh), 2000);
                if (!running && poll) { clearInterval(poll); poll = null; }
            };

            const refresh = async () => {
                state = await api.get('/api/folderdoc');
                if (document.activeElement !== folder) folder.value = state.folder || '';
                const ix = state.index;
                indexInfo.textContent = ix.files
                    ? `색인된 파일 ${ix.files}개 · AI 요약 ${ix.summarized}개 · 못 읽은 파일 ${ix.errors}개 · 마지막 ${ix.last}`
                    : '아직 색인이 없습니다. 폴더를 고른 뒤 [색인 만들기]를 누르세요 (자동으로 돌지 않습니다).';
                withAI.disabled = !state.ai_enabled;
                renderJob();
                await renderForm();
                clear(outputs, state.outputs.length ? el('ul.list', state.outputs.map(o => el('li',
                    el('span.ttl', o.name), el('span.meta', o.at, ' ', el('button.btn.small', { onclick: guarded(() => saveOutput(o.name)) }, '받기'), /\.hwpx?$/i.test(o.name) && el('button.btn.small', { onclick: () => openHwpEditor({ output: o.name }) }, '✎ 편집기로')))))
                    : el('div.empty', '아직 만든 문서가 없습니다'));
            };

            pane.append(el('div', { style: 'padding: 16px; max-width: 860px' },
                el('h2', '문서 작성'),
                el('div.card', el('h3', '✎ 한글 편집기'),
                    el('p.small', '한글 파일을 쪽 모양 그대로 보면서 글·표를 고치고 새 이름(_고침)으로 저장합니다. 원본은 바뀌지 않아요.'),
                    el('div.row', { style: 'position: relative; gap: 6px' },
                        el('button.btn.small.primary', { onclick: guarded(e => pickForm(e.currentTarget)) }, '📂 양식에서 시작'),
                        el('button.btn.small', { onclick: () => openBlank() }, '📄 빈 문서'),
                        el('button.btn.small', { onclick: () => pickLocal() }, '💻 내 PC 파일 열기'))),
                el('p.small', '업무 폴더의 한글·PDF·워드·엑셀 파일을 읽어 두고, 할 작업을 적으면 관련 파일을 찾아 문서를 만듭니다. '
                    + 'AI 는 설정 → AI 의 \'업무자료 AI\' 가 맡습니다 (기본은 이 PC 의 LM Studio, 학생 이름은 가려서 보냄).'),
                el('div.card', el('h3', '① 업무 폴더'),
                    el('div.field', el('span', '색인할 폴더'), el('div.row', folder, browse)),
                    el('label.check', withAI, el('span', 'AI 요약도 함께 만들기'),
                        el('span.hint', '찾기가 더 정확해지지만 파일당 30초~1분 걸립니다 (설정에서 AI 를 켜야 함)')),
                    el('label.check', resum, el('span', '예전 모양 요약도 새 모양으로 다시 만들기'),
                        el('span.hint', '업무 이름·날짜·기한·대상·제출처·할 일 모양으로. 한 번에 100개씩')),
                    el('div.row', indexBtn, stopBtn), indexInfo, jobLine),
                el('div.card', el('h3', '② 할 작업과 참고 파일'), task, itemChip, el('div.row', { style: 'margin: 8px 0' }, findBtn), results),
                el('div.card', el('h3', '③ 학교 서식 (선택)'),
                    el('p.small', '학교에서 쓰는 서식(.hwp · .hwpx · .docx)을 올리면 그 서식 그대로 칸만 채웁니다.'), formInput, formInfo),
                el('div.card', el('h3', '④ 문서 만들기'), makeBtn, resultBox),
                el('div.card', el('h3', '만든 문서'), outputs),
                el('div.card', el('h3', '📂 파일 정리'),
                    el('p.small', '위 업무 폴더의 파일을 하위 폴더로 나눠 옮깁니다. [미리보기]로 목록을 먼저 보고 [옮기기]를 눌러야 옮깁니다. '
                        + '지우거나 덮어쓰지 않고(같은 이름이면 \'이름 (2)\', 이름은 바꾸지 않음), 언제든 [되돌리기]로 제자리에 돌려놓을 수 있습니다. '
                    + 'AI 는 \'AI 분류\' 를 고를 때만 씁니다.'),
                    el('div.field', el('span', '정리 방식'), orgMode),
                    orgRules, aiBox,
                    el('label.check', orgRecursive, el('span', '하위 폴더 안 파일도'),
                        el('span.hint', '끄면 폴더 바로 아래 흩어진 파일만 옮깁니다 (지금 있는 하위 폴더 구조는 그대로)')),
                    el('div.row', { style: 'margin: 8px 0' }, orgPreviewBtn), orgBox,
                    el('h4', '정리 기록'), orgHistory)));
            guarded(refresh)();
            guarded(renderHistory)();
            renderItemChip();
            if (opts.task) {
                task.value = opts.task;
                guarded(find)();
            } else renderResults();
        } });
}

registerView({ id: 'documents', icon: '문서', label: '문서 작성', noSide: true, renderSide() {}, open: openDocuments });

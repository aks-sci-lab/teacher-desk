// 🏷 파일 탐색기 (0.6.37): 업무 폴더 파일을 태그로 찾기
// - 태그는 이 PC 의 앱에만 저장 (파일 이름·폴더는 그대로). 자동 태그는 색인에 읽어 둔 내용으로 (학년도·분류·업무 이름·낱말).
// - 태그를 누르면 그 태그 파일만, 여러 개 누르면 모두 가진 파일만. 파일을 누르면 태그 고치기와 관련 파일(작년 같은 업무 포함).
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { registerView, openTab } from '../shell.js';
import { openHwpEditor } from './hwpedit.js';

const KIND_LABEL = { year: '학년도', category: '분류(폴더)', work: '업무', user: '내 태그', word: '낱말' };
const KIND_ORDER = ['year', 'category', 'work', 'user', 'word'];
let poll = null;

function chip(text, on, onclick, title) {
    return el(`button.chip${on ? '.on' : ''}`, { type: 'button', onclick, title: title || '' }, text);
}

export function openFiles(opts = {}) {
    return openTab({ id: 'files', title: '파일 탐색기', menu: true, wide: true,
        onClose: () => { clearInterval(poll); poll = null; },
        render(pane) {
            clearInterval(poll); poll = null;
            let state = null;
            let picked = opts.tag ? [opts.tag] : [];
            let current = opts.path || null;
            const tagFilter = el('input', { type: 'search', placeholder: '태그 찾기', 'aria-label': '태그 찾기' });
            const nameFilter = el('input', { type: 'search', placeholder: '파일 이름·요약에서 찾기', 'aria-label': '파일 이름 찾기', style: 'flex: 1' });
            const tagBox = el('div.ft-tags');
            const pickedBox = el('div.ft-picked');
            const listBox = el('div.ft-list');
            const detailBox = el('div.ft-detail');
            const info = el('p.small');
            const jobLine = el('p.small', { role: 'status', 'aria-live': 'polite' });
            const withAI = el('input', { type: 'checkbox' });
            const indexBtn = el('button.btn.primary.small', { onclick: guarded(async () => {
                await api.post('/api/folderdoc/index', { ai: withAI.checked });
                toast(withAI.checked ? '색인과 태그 붙이기를 시작했습니다. AI 요약은 파일당 30초~1분 걸립니다.' : '색인과 태그 붙이기를 시작했습니다.');
                await refresh();
            }) }, '내용 읽고 태그 붙이기');
            const stopBtn = el('button.btn.danger.small', { hidden: true, onclick: guarded(async () => {
                await api.post('/api/folderdoc/stop');
                toast('지금 읽는 파일까지 마치고 멈춥니다.');
            }) }, '멈추기');

            const renderTags = () => {
                const f = tagFilter.value.trim();
                const tags = (state?.tags || []).filter(t => !f || t.tag.includes(f));
                if (!tags.length) {
                    clear(tagBox, el('div.empty', state?.index?.files ? '맞는 태그가 없습니다' : '아직 색인이 없습니다'));
                    return;
                }
                clear(tagBox, KIND_ORDER.map(k => {
                    const group = tags.filter(t => t.kind === k);
                    if (!group.length) return null;
                    return el('div.ft-group', el('h4', KIND_LABEL[k]),
                        el('div.ft-chips', group.slice(0, k === 'word' ? 60 : 40).map(t =>
                            chip(`#${t.tag} ${t.n}`, picked.includes(t.tag), () => toggle(t.tag)))));
                }));
            };

            const toggle = tag => {
                picked = picked.includes(tag) ? picked.filter(x => x !== tag) : [...picked, tag].slice(-8);
                renderTags();
                guarded(loadFiles)();
            };

            const tagChips = (tags, small) => el('span.ft-filetags', tags.filter(t => !small || t.kind !== 'year').slice(0, small ? 6 : 99)
                .map(t => el(`span.tag-chip.k-${t.kind}${picked.includes(t.tag) ? '.on' : ''}`, `#${t.tag}`)));

            const loadFiles = async () => {
                const qs = new URLSearchParams({ tags: picked.join('\n'), q: nameFilter.value.trim() });
                const r = await api.get(`/api/filetags/files?${qs}`);
                clear(pickedBox,
                    picked.length ? picked.map(t => chip(`#${t} ✕`, true, () => toggle(t), '이 태그 빼기')) : el('span.small.muted', '태그를 누르면 그 태그가 붙은 파일만 보입니다'),
                    r.near.length > 0 && el('span.ft-near', el('span.small.muted', ' 함께 붙은 태그: '),
                        r.near.slice(0, 10).map(n => chip(`#${n.tag} ${n.n}`, false, () => toggle(n.tag), '이 태그로 더 좁히기'))));
                clear(listBox,
                    el('p.small.muted', `파일 ${r.total.toLocaleString()}개${r.total > r.files.length ? ` (최근 ${r.files.length}개만 보임)` : ''}`),
                    r.files.length ? el('ul.list.ft-files', r.files.map(f => el(`li${f.path === current ? '.on' : ''}`, {
                        tabindex: 0, onclick: () => { current = f.path; guarded(loadDetail)(); for (const x of listBox.querySelectorAll('li.on')) x.classList.remove('on'); },
                        onkeydown: e => { if (e.key === 'Enter') { current = f.path; guarded(loadDetail)(); } },
                    },
                    el('span.ttl', { title: f.path }, f.name),
                    el('span.meta', [f.year ? `${f.year}학년도` : '', f.dir].filter(Boolean).join(' · '), f.error ? ' · ⚠ 내용 못 읽음' : ''),
                    f.summary && el('span.meta', f.summary),
                    tagChips(f.tags, true)))) : el('div.empty', '맞는 파일이 없습니다'));
            };

            const openFile = select => guarded(async () => {
                await api.post('/api/filetags/open', { path: current, select });
            });

            const loadDetail = async () => {
                if (!current) { clear(detailBox, el('div.empty', '파일을 누르면 태그와 관련 파일이 보입니다')); return; }
                let d;
                try { d = await api.get(`/api/filetags/file?path=${encodeURIComponent(current)}`); } catch (e) {
                    current = null;
                    clear(detailBox, el('div.empty', e.message));
                    return;
                }
                const add = el('input', { type: 'text', maxLength: 20, placeholder: '새 태그 (Enter)', 'aria-label': '새 태그', style: 'width: 140px' });
                const addTag = guarded(async () => {
                    if (!add.value.trim()) return;
                    await api.post('/api/filetags/tag', { path: d.path, tag: add.value });
                    add.value = '';
                    await Promise.all([loadDetail(), reloadTags()]);
                });
                add.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addTag(); } });
                const remove = tag => guarded(async () => {
                    await api.post('/api/filetags/untag', { path: d.path, tag });
                    await Promise.all([loadDetail(), reloadTags()]);
                });
                clear(detailBox, el('div.card',
                    el('h3', { title: d.path }, d.name),
                    el('p.small.muted', [d.year ? `${d.year}학년도` : '', d.dir || '(업무 폴더 바로 아래)'].filter(Boolean).join(' · ')),
                    state?.can_open && el('div.row', el('button.btn.small.primary', { onclick: openFile(false) }, '열기'),
                        el('button.btn.small', { onclick: openFile(true) }, '폴더에서 보기'),
                        /\.hwpx?$/i.test(d.path) && el('button.btn.small', { title: '앱 안 한글 편집기로 (원본은 그대로, _고침 으로 저장)',
                            onclick: () => openHwpEditor({ path: d.path, name: d.name }) }, '✎ 편집기로')),
                    el('h4', '태그'),
                    el('div.ft-chips', d.tags.map(t => el(`span.tag-chip.k-${t.kind}.edit`, { title: KIND_LABEL[t.kind] || '' },
                        el('button.tag-pick', { type: 'button', onclick: () => { if (!picked.includes(t.tag)) toggle(t.tag); } }, `#${t.tag}`),
                        el('button.tag-x', { type: 'button', title: '이 파일에서 태그 빼기', 'aria-label': `${t.tag} 태그 빼기`, onclick: remove(t.tag) }, '✕'))),
                        add, el('button.btn.small', { onclick: addTag }, '더하기')),
                    d.hidden.length > 0 && el('p.small.muted', `뺀 자동 태그: ${d.hidden.map(t => '#' + t).join(' ')} (다시 적으면 되살아남)`),
                    d.error && el('p.small', `⚠ ${d.error}`),
                    d.summary_full && el('details', el('summary', 'AI 요약'), el('pre.text', { style: 'white-space: pre-wrap' }, d.summary_full)),
                    el('h4', '관련 파일'),
                    d.related.length ? el('ul.list.ft-files', d.related.map(f => el('li', {
                        tabindex: 0, onclick: () => { current = f.path; guarded(loadDetail)(); } },
                        el('span.ttl', { title: f.path }, f.past_same_work ? el('span.badge-past', '지난 학년도 같은 업무') : null, ' ', f.name),
                        el('span.meta', [f.year ? `${f.year}학년도` : '', f.dir].filter(Boolean).join(' · ')),
                        el('span.meta', '같은 태그: ', f.shared.map(t => '#' + t).join(' ')))))
                        : el('p.small.muted', '같은 태그가 붙은 다른 파일이 없습니다')));
            };

            const reloadTags = async () => {
                state = { ...state, ...(await api.get('/api/filetags')) };
                renderTags();
            };

            const refresh = async () => {
                state = await api.get('/api/filetags');
                const ix = state.index;
                info.textContent = (state.folder ? `업무 폴더: ${state.folder} · ` : '업무 폴더를 문서 작성 화면에서 먼저 고르세요 · ')
                    + (ix.files ? `색인된 파일 ${ix.files.toLocaleString()}개 · AI 요약 ${ix.summarized}개 · 태그 ${state.tags.length}개` : '아직 색인이 없습니다')
                    + (state.folder_changed ? ' · ⚠ 폴더를 바꾸셨으면 [내용 읽고 태그 붙이기]를 눌러 주세요' : '');
                withAI.disabled = !state.ai_enabled;
                const j = state.job;
                const running = !!j.running;
                indexBtn.disabled = running;
                stopBtn.hidden = j.running !== 'index';
                const p = j.progress;
                const r = j.result;
                jobLine.textContent = running
                    ? (j.running === 'index' ? `읽는 중… ${p && p.total ? `${p.done}/${p.total} ${p.file}` : ''}` : '문서 작성 중이라 끝나면 누를 수 있습니다')
                    : j.error ? `⚠ ${j.error}`
                        : r && r.kind === 'index' ? `마지막: 파일 ${r.files}개 (새로 읽음 ${r.new}, 못 읽음 ${r.errors})`
                            + (r.tags && r.tags.tagged !== undefined ? ` · 태그 다시 붙인 파일 ${r.tags.tagged}개` : '')
                            + (r.cloud_later ? ` · 동기화 폴더라 ${r.cloud_later}개는 다음에 (한 번에 100개씩, 30MB 넘는 파일은 읽지 않음 — 다시 누르면 이어서)` : '')
                            + (r.stopped ? ' · 중간에 멈춤' : '') : '';
                if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                if (!running && poll) { clearInterval(poll); poll = null; guarded(loadFiles)(); }
                renderTags();
            };

            tagFilter.addEventListener('input', renderTags);
            let t = null;
            nameFilter.addEventListener('input', () => { clearTimeout(t); t = setTimeout(guarded(loadFiles), 250); });

            pane.append(el('div', { style: 'padding: 16px' },
                el('h2', '파일 탐색기'),
                el('p.small', '업무 폴더 파일마다 학년도·분류·업무 이름·내용에 나오는 낱말을 태그로 붙여 둡니다. 태그를 누르면 같은 태그 파일이 모이고, '
                    + '파일을 누르면 작년 같은 업무 파일도 함께 보입니다. 태그는 이 앱에만 저장되고 파일은 건드리지 않습니다.'),
                el('div.card.ft-top', info,
                    el('div.row', indexBtn, stopBtn,
                        el('label.check', withAI, el('span', 'AI 요약도 (업무 이름·핵심어 태그가 더 정확, 파일당 30초~1분)'))),
                    el('p.small.muted', '처음 한 번은 파일 내용을 읽어서 태그를 정합니다. 구글 드라이브 같은 동기화 폴더는 PC 가 느려지지 않게 한 번에 100개씩만 '
                        + '내려받아 읽고(30MB 넘는 파일은 건너뜀, 다시 누르면 이어서), 읽는 동안은 낮은 우선순위로 돕니다. 그 뒤로는 바뀐 파일만 읽습니다.'),
                    jobLine),
                el('div.ft-grid',
                    el('div.ft-col', tagFilter, tagBox),
                    el('div.ft-col', el('div.row', nameFilter), pickedBox, listBox),
                    el('div.ft-col', detailBox))));
            guarded(async () => { await refresh(); await loadFiles(); await loadDetail(); })();
        } });
}

registerView({ id: 'files', icon: '🏷', label: '파일 탐색기', noSide: true, renderSide() {}, open: openFiles });

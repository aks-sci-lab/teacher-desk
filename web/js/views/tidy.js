// 🧹 정리 도우미 (0.6.43): 파일 탐색기 안의 두 번째 탭.
// 선생님 2026-12-01 "파일 정리 기능을 좀 더 고도화, 태그 말고 다른 방법도" → '정리 도우미' 고름,
// "새로 파일을 추가할 때 자동으로 정리", "하위 폴더 정리도 필요할 때는?" → "넣어서 폴더 기능이랑 같이 작업해".
// - 같은 문서 여러 판: 최근 판은 그대로, 옛 판은 같은 폴더 '이전 판' 으로 (지우지 않음)
// - 받은 파일 출처로: 같은 쪽지·공문 번호끼리, 같은 출처 파일이 있는 폴더를 먼저 제안
// - 새 파일 자동 정리: 업무 폴더 맨 위(+ 고른 하위 폴더), 오늘 옮긴 파일 [다른 폴더로]·[되돌리기]
// - 이 폴더 정리: 탐색기에서 고른 폴더 하나 (미리보기 → 옮기기 → 되돌리기)
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';

function dateText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function sizeText(n) {
    if (n == null) return '';
    return n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;
}

function icon(name) {
    const ext = (name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
    const m = { '.hwp': ['한글', 'h'], '.hwpx': ['한글', 'h'], '.pdf': ['PDF', 'p'], '.xlsx': ['엑셀', 'x'], '.xls': ['엑셀', 'x'],
        '.docx': ['워드', 'w'], '.doc': ['워드', 'w'] }[ext] || ['파일', 't'];
    return el(`span.fx-ico.${m[1]}`, m[0]);
}

const where = path => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '업무 폴더 맨 위').replace(/\//g, ' › ');

// opts: { folder: 고른 폴더(이 폴더 정리), canOpen }
export function renderTidy(box, opts = {}) {
    let info = null;            // /api/tidy
    let section = opts.folder ? 'folder' : 'versions';
    let plan = null;            // 지금 미리보기
    let result = null;          // 옮긴 결과 {moved, record, ...}
    let busy = false;
    const head = el('div.td-sum');
    const body = el('div.card.td-card');

    const openBtn = (path, select = false) => opts.canOpen && el('button.btn.small', { onclick: guarded(async e => {
        e.stopPropagation();
        await api.post('/api/tidy/open', { path, select });
    }) }, select ? '폴더' : '열기');

    const card = (key, label, big, small) => el(`button.card.td-stat${section === key ? '.on' : ''}`, { type: 'button', disabled: busy, onclick: () => {
        if (busy) return;   // 미리보기를 만드는 중에는 다른 칸으로 가지 않음 (늦게 온 답이 다른 칸에 섞이지 않게)
        section = key; plan = null; result = null; draw();
    } }, el('span.td-lbl', label), el('b', big), el('span.td-small', small));

    const drawHead = () => {
        const s = info?.summary;
        const a = info?.auto;
        clear(head,
            opts.folder && card('folder', '이 폴더 정리', opts.folder.split('/').pop(), '고른 폴더 하나만'),
            card('versions', '같은 문서 여러 판 (최종·최종2·수정)', s ? `${s.versions + s.same} 묶음` : '…',
                s ? (s.old_files ? `옛 판 ${s.old_files}개를 '이전 판' 으로` : '정리할 옛 판이 없습니다') : ''),
            card('source', '받은 파일·맨 위 파일', s ? `${s.inbox}개` : '…', '쪽지·공문 번호로 들어갈 곳 제안'),
            card('auto', '새 파일 자동 정리', a ? (a.on ? '켜짐' : '꺼짐') : '…',
                a ? `최근 7일 ${a.recent.filter(r => r.state === 'moved').length}개 옮김` : ''));
    };

    // ---------- 미리보기 만들기·옮기기 ----------
    const preview = guarded(async (kind) => {
        if (busy) return;
        busy = true; result = null; draw();
        const asked = section;
        try {
            const p = await api.post('/api/tidy/preview', { kind, folder: opts.folder });
            if (section === asked) plan = p;
        } finally { busy = false; draw(); }
    });

    const applyPlan = guarded(async (picks) => {
        if (busy || !plan) return;   // 두 번 눌러도 한 번만 (남길 판 고른 것이 기본값으로 돌아가지 않게)
        busy = true; draw();
        try {
            result = await api.post('/api/tidy/apply', { id: plan.id, picks });
            toast(`${result.moved}개를 옮겼습니다${result.skipped_count ? ` (건너뜀 ${result.skipped_count}개)` : ''}`);
            plan = null;
            info = await api.get('/api/tidy?fresh=1');
        } finally { busy = false; draw(); }
    });

    const undoRecord = id => guarded(async () => {
        const r = await api.post('/api/fileorg/undo', { id });
        toast(`${r.restored}개를 제자리로 돌렸습니다`);
        result = null;
        info = await api.get('/api/tidy?fresh=1');
        draw();
    });

    const resultBox = () => result && el('div.td-done',
        el('b', `✅ ${result.moved}개를 옮겼습니다`),
        result.skipped_count ? el('span.muted', ` · 건너뜀 ${result.skipped_count}개 (${result.skipped.slice(0, 3).map(s => s.why).join(', ')})`) : null,
        result.record && el('button.btn.small', { onclick: undoRecord(result.record) }, '↩ 되돌리기'));

    // ---------- 같은 문서 여러 판 ----------
    const drawVersions = () => {
        const intro = el('div.td-head', el('h3', '같은 문서 여러 판'),
            el('span.muted', "가장 최근에 고친 판을 남기고, 옛 판은 같은 폴더 안 '이전 판' 으로 옮깁니다. 지우지 않습니다."));
        if (!plan) return [intro, resultBox(), el('div.td-start', el('button.btn.primary', { disabled: busy, onclick: () => preview('versions') },
            busy ? '찾는 중…' : '여러 판 찾기'), el('span.muted', '파일 이름과 이미 읽어 둔 내용만 봅니다 (파일을 새로 열지 않음)'))];
        const groups = plan.vgroups;
        if (!groups.length) return [intro, el('div.empty', '이름 끝만 다른 같은 문서가 없습니다 👍')];
        const pick = groups.map(g => ({ on: g.selected, keep: g.files.find(f => f.keep).path }));
        const go = el('button.btn.primary', { disabled: busy });
        const count = () => { go.textContent = `고른 ${pick.filter(p => p.on).length}묶음 정리하기`; };
        count();
        go.onclick = () => applyPlan(Object.fromEntries(pick.map((p, i) => [String(i), p.on ? p.keep : null])));
        const list = groups.map((g, i) => {
            const chk = el('input', { type: 'checkbox', checked: g.selected, onchange: e => { pick[i].on = e.target.checked; count(); } });
            const rows = el('div');
            const drawRows = () => clear(rows, g.files.map(f => el('div.fx-file', el('div.fx-main.td-row',
                icon(f.name),
                el('div.fx-body',
                    el('div.fx-fname', f.name, ' ', pick[i].keep === f.path ? el('span.td-keep', '남김')
                        : el('span.td-old', g.kind === 'same' ? '→ 같은 파일' : '→ 이전 판')),
                    el('div.fx-meta', [where(f.path), `${dateText(f.mtime)} 고침`, sizeText(f.size)].join(' · '))),
                el('div.fx-acts',
                    pick[i].keep !== f.path && el('button.btn.small', { title: '이 판을 남기기', onclick: () => { pick[i].keep = f.path; drawRows(); } }, '이걸 남기기'),
                    openBtn(f.path))))));
            drawRows();
            const simText = g.sim == null ? '' : ` · 내용 ${Math.round(g.sim * 100)}% 같음`;
            return el(`div.td-grp${g.selected ? '' : '.dim'}`,
                el('label.td-ghead', chk, el('b', g.kind === 'same' ? `똑같은 파일: ${g.title}` : g.title),
                    el('span.muted', ` ${g.files.length}개${simText}`), g.why && el('span.td-why', g.why)),
                rows);
        });
        return [el('div.td-head', el('h3', '같은 문서 여러 판'), el('span.muted', `${groups.length}묶음`), go), ...list];
    };

    // ---------- 받은 파일 출처로 / 이 폴더 정리의 들어갈 곳 ----------
    const entryRows = (entries, picks) => {
        const groups = [];
        for (const e of entries) {
            const g = groups.find(x => x.key === (e.group || 'none'));
            if (g) g.items.push(e); else groups.push({ key: e.group || 'none', label: e.label || '', docs: e.docs || [], items: [e] });
        }
        return groups.map(g => el('div.td-src',
            g.label && el('div.td-srchead', el('b', g.label), g.docs.length > 0 && el('span.td-doc', `공문 ${g.docs[0]}`)),
            g.items.map(e => {
                const sel = el('select.td-sel', { 'aria-label': `${e.name} 들어갈 곳`, onchange: ev => { picks[e.path] = ev.target.value; } },
                    el('option', { value: '' }, '그대로 두기'),
                    plan.options.map(o => el('option', { value: o, selected: o === e.target }, o.replace(/\//g, ' › '))));
                if (e.target && !plan.options.includes(e.target)) sel.append(el('option', { value: e.target, selected: true }, e.target.replace(/\//g, ' › ')));
                return el('div.fx-file', el('div.fx-main.td-row', icon(e.name),
                    el('div.fx-body', el('div.fx-fname', e.name),
                        el('div.fx-meta', [where(e.path), dateText(e.mtime), e.target ? `${e.how}로 정함` : '들어갈 곳을 몰라 그대로'].join(' · '))),
                    el('div.fx-acts', openBtn(e.path), sel)));
            })));
    };

    const drawSource = () => {
        const intro = el('div.td-head', el('h3', '받은 파일·맨 위 파일 정리'),
            el('span.muted', "'받은 파일' 폴더와 업무 폴더 맨 위의 파일을 같은 쪽지·공문 번호끼리 묶고, 같은 출처 파일이 이미 있는 폴더를 먼저 제안합니다."));
        if (!plan) return [intro, resultBox(), el('div.td-start', el('button.btn.primary', { disabled: busy, onclick: () => preview('source') },
            busy ? '제안 만드는 중…' : '들어갈 곳 제안 받기'),
            el('span.muted', info?.ai_enabled ? '출처·낱말로 모르는 파일만 AI 에 파일 이름을 보냅니다 (학생 이름은 가림)' : '출처와 낱말로만 정합니다 (AI 꺼짐)'))];
        if (!plan.entries.length) return [intro, el('div.empty', '정리할 받은 파일이 없습니다 👍')];
        const picks = Object.fromEntries(plan.entries.map(e => [e.path, e.target || '']));
        const n = plan.entries.filter(e => e.target).length;
        return [el('div.td-head', el('h3', `받은 파일 ${plan.entries.length}개`),
            el('span.muted', `${n}개는 들어갈 곳을 찾았습니다. 바꾸려면 오른쪽에서 고르세요.`),
            el('button.btn.primary', { disabled: busy, onclick: () => applyPlan(picks) }, '고른 대로 옮기기')),
        entryRows(plan.entries, picks)];
    };

    // ---------- 이 폴더 정리 ----------
    const drawFolder = () => {
        const name = opts.folder.replace(/\//g, ' › ');
        const intro = el('div.td-head', el('h3', `이 폴더 정리: ${name}`),
            el('span.muted', "이 폴더 안의 여러 판을 '이전 판' 으로, 분류 폴더가 아니면 파일마다 들어갈 곳을 제안합니다."));
        if (!plan) return [intro, resultBox(), el('div.td-start', el('button.btn.primary', { disabled: busy, onclick: () => preview('folder') },
            busy ? '살펴보는 중…' : '미리보기 만들기'))];
        if (!plan.moves.length) return [intro, el('div.empty', '이 폴더는 정리할 것이 없습니다 👍')];
        return [el('div.td-head', el('h3', `이 폴더 정리: 파일 ${plan.count}개를 옮깁니다`), el('span.muted', name),
            el('button.btn.primary', { disabled: busy, onclick: () => applyPlan(null) }, '옮기기')),
        el('div', plan.moves.map(m => el('div.fx-file', el('div.fx-main.td-row', icon(m.src),
            el('div.fx-body', el('div.fx-fname', m.src.split('/').pop(), ' ', el(m.why === '이전 판' || m.why === '같은 파일' ? 'span.td-old' : 'span.td-keep',
                m.why === '이전 판' || m.why === '같은 파일' ? `→ ${plan.prev_dir}` : `→ ${where(m.dst)}`)),
                el('div.fx-meta', `${where(m.src)} · ${m.why}${m.renamed ? ' · 같은 이름이 있어 (2)' : ''}`)),
            el('div.fx-acts', openBtn(m.src))))))];
    };

    // ---------- 새 파일 자동 정리 ----------
    const drawAuto = () => {
        const a = info.auto;
        const toggle = el('input', { type: 'checkbox', checked: a.on, onchange: guarded(async e => {
            await api.post('/api/tidy/auto', { on: e.target.checked });
            info = await api.get('/api/tidy');
            toast(e.target.checked ? '켰습니다. 지금부터 새로 생기는 파일만 정리합니다.' : '껐습니다.');
            draw();
        }) });
        const chosen = new Set(a.dirs);
        const saveDirs = guarded(async () => {
            const r = await api.post('/api/tidy/auto', { dirs: [...chosen] });
            a.dirs = r.dirs;   // 다른 칸에 갔다 와도 체크가 남게
            toast('자동 정리할 하위 폴더를 저장했습니다');
        });
        const moved = a.recent;
        return [
            el('div.td-head', el('h3', '새 파일 자동 정리'), el('label.td-switch', toggle, el('span', a.on ? '켜짐' : '꺼짐'))),
            el('p.muted.td-p', '업무 폴더 맨 위에 새로 저장하거나 끌어다 놓은 파일을 1분 안에 학년도 › 분류 폴더로 옮깁니다. ',
                '같은 문서의 다른 판이 있는 폴더 → 같은 쪽지·공문 번호 → 폴더 목록 낱말 → AI(파일 이름만) 순서로 정하고, 모르면 \'받은 파일\' 에 둡니다. ',
                '하위 폴더에 직접 넣은 파일은 건드리지 않습니다. 만든 지 2분 안 된 파일·열려 있는 파일은 기다립니다.'),
            el('h4.td-h4', '하위 폴더도 자동 정리하기'),
            el('p.small.muted', '체크한 폴더에 새로 생긴 파일도 정리합니다 (예: 내려받기 폴더). 들어갈 곳을 모르면 그 자리에 둡니다.'),
            a.all_dirs.length ? el('div.td-dirs', a.all_dirs.map(d => el('label.td-dir',
                el('input', { type: 'checkbox', checked: chosen.has(d), onchange: e => { if (e.target.checked) chosen.add(d); else chosen.delete(d); saveDirs(); } }),
                el('span', d.replace(/\//g, ' › '))))) : el('p.small.muted', '하위 폴더가 없습니다'),
            el('h4.td-h4', `최근 7일 자동으로 옮긴 파일 ${moved.filter(r => r.state === 'moved').length}개`),
            moved.length ? el('div', moved.map(r => {
                const sel = el('select.td-sel', { 'aria-label': '다른 폴더로' },
                    el('option', { value: '' }, '다른 폴더로…'), a.options.map(o => el('option', { value: o }, o.replace(/\//g, ' › '))));
                sel.onchange = guarded(async () => {
                    if (!sel.value) return;
                    await api.post('/api/tidy/auto/move', { id: r.id, dir: sel.value });
                    toast('옮겼습니다');
                    info = await api.get('/api/tidy'); draw();
                });
                const undone = r.state === 'undone';
                return el(`div.fx-file${undone ? '.dim' : ''}`, el('div.fx-main.td-row', icon(r.dst),
                    el('div.fx-body', el('div.fx-fname', r.dst.split('/').pop(), ' ',
                        undone ? el('span.td-old', '되돌림') : el('span.td-how', r.how === 'AI' ? '🤖 AI 가 고름' : r.how)),
                        el('div.fx-meta', undone ? `${where(r.src)} 로 되돌림` : `${where(r.src)} → ${where(r.dst)} · ${r.at.slice(5).replace('-', '/')}`)),
                    !undone && el('div.fx-acts', openBtn(r.dst), sel,
                        el('button.btn.small', { onclick: guarded(async () => {
                            await api.post('/api/tidy/auto/undo', { id: r.id });
                            toast('제자리로 돌렸습니다. 이 파일은 다시 자동으로 옮기지 않습니다.');
                            info = await api.get('/api/tidy'); draw();
                        }) }, '↩ 되돌리기'))));
            })) : el('p.small.muted', '아직 자동으로 옮긴 파일이 없습니다'),
        ];
    };

    const drawHistory = () => {
        const h = (info?.history || []).slice(0, 5);
        if (!h.length) return null;
        return el('div.card.td-card.td-hist', el('h4', '↩ 최근 정리 기록'),
            h.map(r => el('div.td-hrow', el('span', `${r.at.slice(5, 16)} · ${r.mode} · ${r.moved}개`),
                r.undone ? el('span.muted', '되돌림') : el('button.btn.small', { onclick: undoRecord(r.id) }, '되돌리기'))));
    };

    const draw = () => {
        drawHead();
        if (!info) { clear(body, el('p.muted', '불러오는 중…')); return; }
        if (!info.folder) { clear(body, el('div.empty', '먼저 문서 작성 화면에서 업무 폴더를 고르세요')); return; }
        const parts = section === 'versions' ? drawVersions() : section === 'source' ? drawSource()
            : section === 'folder' ? drawFolder() : drawAuto();
        clear(body, parts);
        hist.replaceWith(hist = drawHistory() || el('span'));
    };
    let hist = el('span');

    clear(box, el('div.td-wrap', head, body, hist));
    draw();
    guarded(async () => {
        info = await api.get('/api/tidy');
        draw();
        if (opts.folder) preview('folder');
    })();
}

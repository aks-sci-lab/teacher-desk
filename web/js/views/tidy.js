// 🧹 정리 도우미 (0.6.43): 파일 탐색기 안의 두 번째 탭.
// 선생님 2026-12-01 "파일 정리 기능을 좀 더 고도화, 태그 말고 다른 방법도" → '정리 도우미' 고름,
// "새로 파일을 추가할 때 자동으로 정리", "하위 폴더 정리도 필요할 때는?" → "넣어서 폴더 기능이랑 같이 작업해".
// - 같은 문서 여러 판: 최근 판은 그대로, 옛 판은 같은 폴더 '이전 판' 으로 (지우지 않음)
// - 받은 파일 출처로: 같은 쪽지·공문 번호끼리, 같은 출처 파일이 있는 폴더를 먼저 제안
// - 새 파일 자동 정리: 업무 폴더 맨 위(+ 고른 하위 폴더), 오늘 옮긴 파일 [다른 폴더로]·[되돌리기]
// - 이 폴더 정리: 탐색기에서 고른 폴더 하나 (미리보기 → 옮기기 → 되돌리기)
// - 0.6.55 한꺼번에 나누기: 문서 작성 화면에 따로 있던 '📂 파일 정리'(종류·연월·주제·AI 분류, 분류 폴더 목록, 금요일 미리보기)를 여기로
//   (선생님 2026-12-01 문서 작성 정리안 "제안 1~4 모두": 같은 일이 두 곳에 있지 않게)
// - 0.6.107 격리 폴더: 선생님 2026-12-03 "파일 정리는 웹앱에서는 격리하는 방향(격리된 폴더 내부에서만 삭제 기능 활성화)"
//   '삭제'·'중복 격리'는 모두 격리 폴더('_중복격리')로 옮기기만. [되돌리기]·[영구 삭제] 는 '격리 폴더' 칸에서, 영구 삭제는 여기서만
import { api } from '../api.js';
import { el, clear, guarded, toast, modal, whenLabel } from '../ui.js';
import { rulesPanel } from './tidyrules-ui.js';
import { historyPanel } from './tidyhist-ui.js';
import { fileIcon } from '../fileicon.js';
import { emit } from '../shell.js';

function dateText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function sizeText(n) {
    if (n == null) return '';
    return n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;
}

const icon = name => fileIcon(name);   // 0.6.136 프로그램 색 아이콘 (fileicon.js)

const where = path => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '업무 폴더 맨 위').replace(/\//g, ' › ');

// F3 '🧹 정리' 팝업(tidypop.js) 칸 묶음 (파일 정리 한 곳, 2026-12-09): 예전 카드 8개 대신 칸마다 작은 고르기 단추 줄.
// '정리 기다리는 파일' 칸은 tidywait-ui.js (예전 '받은 파일·맨 위 파일'·'옮기기 전에 묻는 파일' 자리)
export const GROUPS = {
    dups: [['versions', '같은 문서 여러 판'], ['dups', '똑같은 파일']],
    undo: [['hist', '되돌리기 기록'], ['quar', '격리 폴더']],
    more: [['folder', '이 폴더 정리'], ['auto', '자동으로 옮기기'], ['split', '한꺼번에 나누기'], ['rules', '정리 규칙 키우기']],
};

// opts: { folder: 고른 폴더(이 폴더 정리), canOpen, section: 처음 열 칸, group: 팝업 칸 묶음(GROUPS 이름) }
export function renderTidy(box, opts = {}) {
    let info = null;            // /api/tidy
    const group = GROUPS[opts.group] ? opts.group : null;
    const inGroup = key => !group || GROUPS[group].some(([k]) => k === key);
    let section = inGroup(opts.section) && opts.section ? opts.section
        : opts.folder && inGroup('folder') ? 'folder' : group ? GROUPS[group].find(([k]) => k !== 'folder')[0] : 'versions';
    let plan = null;            // 지금 미리보기
    let result = null;          // 옮긴 결과 {moved, record, ...}
    let busy = false;
    let busyText = '';          // 일하는 중에 보여 줄 안내 (미리보기·옮기기)
    const head = el('div.td-sum');
    const body = el('div.card.td-card');

    const openBtn = (path, select = false) => (opts.canOpen ?? info?.can_open) && el('button.btn.small', { onclick: guarded(async e => {
        e.stopPropagation();
        await api.post('/api/tidy/open', { path, select });
    }) }, select ? '폴더에서 보기' : '열기');

    const card = (key, label, big, small) => el(`button.card.td-stat${section === key ? '.on' : ''}`, { type: 'button', disabled: busy, onclick: () => {
        if (busy) return;   // 미리보기를 만드는 중에는 다른 칸으로 가지 않음 (늦게 온 답이 다른 칸에 섞이지 않게)
        section = key; plan = null; result = null; draw();
        if (key === 'quar') loadQuar();
    } }, el('span.td-lbl', label), el('b', big), el('span.td-small', small));

    // 팝업: 칸 안 고르기 단추 [같은 문서 여러 판][똑같은 파일] 처럼 (숫자는 아는 것만)
    const drawSeg = () => {
        const s = info?.summary;
        const num = { versions: s && s.versions + s.same, quar: info?.quarantine };
        clear(head, el('div.seg.td-seg', { role: 'tablist' }, GROUPS[group].filter(([k]) => k !== 'folder' || opts.folder).map(([k, label]) =>
            el(`button${section === k ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(section === k), disabled: busy && section !== k,
                onclick: () => { if (busy || section === k) return; section = k; plan = null; result = null; draw(); if (k === 'quar') loadQuar(); } },
                label, num[k] ? el('span.td-segnum', String(num[k])) : null))));
    };

    const drawHead = () => {
        if (group) { drawSeg(); return; }
        const s = info?.summary;
        const a = info?.auto;
        clear(head,
            opts.folder && card('folder', '이 폴더 정리', opts.folder.split('/').pop(), '고른 폴더 하나만'),
            card('versions', '같은 문서 여러 판 (최종·최종2·수정)', s ? `${s.versions + s.same} 묶음` : '…',
                s ? (s.old_files ? `옛 판 ${s.old_files}개를 '이전 판' 으로` : '정리할 옛 판이 없습니다') : ''),
            card('source', '받은 파일·맨 위 파일', s ? `${s.inbox}개` : '…', '쪽지·공문 번호로 들어갈 곳 제안'),
            card('auto', '자료 정리 (자동으로 옮기기)', a ? (a.on ? '켜짐' : '꺼짐') : '…',
                a ? `최근 7일 ${a.recent.filter(r => r.state === 'moved').length}개 옮김` : ''),
            card('split', '한꺼번에 나누기·분류 폴더 목록', 'AI 로 나누기', '분류 폴더 목록 안에서 미리보기'),
            card('dups', '중복 파일 격리·삭제', '하나만 남기기', '나머지·지울 파일은 격리 폴더로'),
            card('quar', '격리 폴더', info ? `${info.quarantine || 0}개` : '…', '되돌리기 · 영구 삭제는 여기서만'),
            card('rules', '정리 규칙 키우기', '채팅으로 다듬기', '마음에 든·안 든 점을 말해 주세요'));
    };

    // ---------- 미리보기 만들기·옮기기 ----------
    const preview = guarded(async (kind) => {
        if (busy) return;
        busy = true; busyText = '분류 중… (끝날 때까지 잠시 기다려 주세요)'; result = null; draw();
        const asked = section;
        try {
            const p = await api.post('/api/tidy/preview', { kind, folder: opts.folder });
            if (section === asked) plan = p;
        } finally { busy = false; draw(); }
    });

    const applyPlan = guarded(async (picks) => {
        if (busy || !plan) return;   // 두 번 눌러도 한 번만 (남길 판 고른 것이 기본값으로 돌아가지 않게)
        busy = true; busyText = '옮기는 중… (끝날 때까지 잠시 기다려 주세요)'; draw();
        try {
            result = await api.post('/api/tidy/apply', { id: plan.id, picks });
            toast(`${result.moved}개를 옮겼습니다${result.skipped_count ? ` (건너뜀 ${result.skipped_count}개)` : ''}`);
            plan = null;
            emit('tidy-changed', {});   // 폴더 창의 목록·숫자 (12-28)
            info = await api.get('/api/tidy?fresh=1');
        } finally { busy = false; draw(); }
    });

    const undoRecord = id => guarded(async () => {
        const r = await api.post('/api/fileorg/undo', { id });
        toast(`${r.restored}개를 제자리로 돌렸습니다`);
        result = null;
        emit('tidy-changed', {});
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
            busy ? '찾는 중…' : '여러 판 찾기'), el('span.muted', '파일 이름과 읽어 둔 내용만 봅니다'))];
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
            el('span.muted', "'받은 파일' 폴더와 업무 폴더 맨 위의 파일을 쪽지·공문 번호끼리 묶어 들어갈 폴더를 제안합니다."));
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
    // ---------- 0.6.93 AI 가 정한 위치 승인 ----------
    const drawPending = (a) => {
        const list = a.pending || [];
        if (!list.length) return null;
        const chosen = new Set(list.map(r => r.id));
        const act = (path, ok) => guarded(async () => {
            const ids = [...chosen];
            if (!ids.length) { toast('고른 파일이 없습니다'); return; }
            const r = await api.post(path, { ids });
            toast(ok ? `${r.done}개를 옮겼습니다${r.skipped ? ` (건너뜀 ${r.skipped}개: 그 사이 바뀌었거나 없음)` : ''}` : `${r.done}개는 제자리에 두겠습니다`);
            info = await api.get('/api/tidy?fresh=1'); draw();
        });
        return el('div.card.td-card.td-pending',
            el('h4', `옮기기 전에 묻는 파일 ${list.length}개`),
            el('p.small.muted', '비슷한 파일이 있는 폴더나 AI 가 고른 폴더는 마음대로 옮기지 않고 여기서 물어봅니다. 체크한 파일만 옮기고, 승인하지 않은 파일은 제자리에 두며 다시 묻지 않습니다. (같은 보낸 사람·전에 둔 곳·낱말로 정한 파일은 바로 옮깁니다)'),
            list.map(r => el('label.td-dir',
                el('input', { type: 'checkbox', checked: true, onchange: e => { if (e.target.checked) chosen.add(r.id); else chosen.delete(r.id); } }),
                el('span', `${r.src.split('/').pop()}  →  ${r.dst.split('/').slice(0, -1).join(' › ')}`),
                el('span.td-how', r.how === '새 폴더' ? '＋ 새 폴더' : r.how === '비슷한 파일' ? '🔎 비슷한 파일' : r.how === 'AI' ? '🤖 AI' : `📐 규칙: ${r.how}`))),
            el('div.td-start', el('button.btn.primary', { onclick: act('/api/tidy/auto/approve', true) }, '체크한 파일 옮기기'),
                el('button.btn', { onclick: act('/api/tidy/auto/reject', false) }, '체크한 파일은 옮기지 않기')));
    };

    const drawAuto = () => {
        const a = info.auto;
        // 12-09 업무 흐름 검토 규칙 11 '켜고 끄기는 ⚙ 한 곳': 여기 있던 켜기 스위치를 빼고 지금 상태 + ⚙ 설정으로 가는 단추만
        const toSettings = el('button.btn.small', { type: 'button', title: '⚙ 설정 › 자료 정리에서 켜고 끕니다',
            onclick: async () => (await import('./settings.js')).openSettings('tidy') }, a.on ? '켜짐 · ⚙ 설정에서 끄기' : '꺼짐 · ⚙ 설정에서 켜기');
        const chosen = new Set(a.dirs);
        const saveDirs = guarded(async () => {
            const r = await api.post('/api/tidy/auto', { dirs: [...chosen] });
            a.dirs = r.dirs;   // 다른 칸에 갔다 와도 체크가 남게
            toast('자동 정리할 하위 폴더를 저장했습니다');
        });
        const moved = a.recent;
        return [
            opts.group ? null : drawPending(a),   // 팝업은 '정리 기다리는 파일' 칸에서 물음
            el('div.td-head', el('h3', '자료 정리'), el('span.td-switch', toSettings)),
            el('p.muted.td-p', '업무 폴더 맨 위에 새로 저장한 파일, 쿨메신저로 받은 첨부, 에듀파인에서 PC 저장한 공문 파일을 1분 안에 학년도 › 분류 폴더로 옮깁니다 (켜고 끄기는 ⚙ 설정 › 자료 정리 한 곳). ',
                '같은 문서의 다른 판이 있는 폴더 → 같은 쪽지·공문 번호 → 폴더 목록 낱말 → AI(파일 이름만) 순서로 정하고, 모르면 \'받은 파일\' 에 둡니다. ',
                '하위 폴더에 직접 넣은 파일은 건드리지 않습니다. 만든 지 2분 안 된 파일·열려 있는 파일은 기다립니다.'),
            el('label.td-dir', el('input', { type: 'checkbox', checked: !!a.ask, onchange: guarded(async e => {
                const r = await api.post('/api/tidy/auto', { ask: e.target.checked });
                a.ask = r.ask;
                toast(r.ask ? '이제 모든 파일을 옮기기 전에 물어봅니다. 위 목록에서 [옮기기]·[그대로 두기] 를 고르세요.' : '낱말·출처로 정한 파일은 다시 바로 옮깁니다. (AI 가 정한 것은 계속 물어봅니다)');
            }) }), el('span', '옮기기 전에 항상 나에게 물어보기 (그대로 둘지 옮길지 내가 고름)')),
            el('h4.td-h4', '하위 폴더도 자동 정리하기'),
            el('p.small.muted', '체크한 폴더에 새로 생긴 파일도 정리합니다 (예: 내려받기 폴더). 들어갈 곳을 모르면 그 자리에 둡니다.'),
            a.all_dirs.length ? el('div.td-dirs', a.all_dirs.map(d => el('label.td-dir',
                el('input', { type: 'checkbox', checked: chosen.has(d), onchange: e => { if (e.target.checked) chosen.add(d); else chosen.delete(d); saveDirs(); } }),
                el('span', d.replace(/\//g, ' › '))))) : el('p.small.muted', '하위 폴더가 없습니다'),
            el('h4.td-h4', `최근 7일 자동으로 옮긴 파일 ${moved.filter(r => r.state === 'moved').length + (a.attach_moved || 0)}개`, a.attach_moved ? el('span.small.muted', ` (쪽지 첨부·공문 ${a.attach_moved}개는 '되돌리기 기록'에)`) : null),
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
                        undone ? el('span.td-old', '되돌림') : el('span.td-how', r.how === 'AI' ? '🤖 AI 가 고름' : r.how === '비슷한 파일' ? '🔎 비슷한 파일' : r.how)),
                        el('div.fx-meta', undone ? `${where(r.src)} 로 되돌림` : `${where(r.src)} → ${where(r.dst)} · ${whenLabel(r.at)}`)),
                    !undone && el('div.fx-acts', openBtn(r.dst), openBtn(r.dst, true), sel,
                        el('button.btn.small', { onclick: guarded(async () => {
                            await api.post('/api/tidy/auto/undo', { id: r.id });
                            toast('제자리로 돌렸습니다. 이 파일은 다시 자동으로 옮기지 않습니다.');
                            emit('tidy-changed', {});
                            info = await api.get('/api/tidy'); draw();
                        }) }, '↩ 되돌리기'))));
            })) : el('p.small.muted', '아직 자동으로 옮긴 파일이 없습니다'),
        ];
    };

    // ---------- 0.6.93 중복 파일 격리 · 삭제 (0.6.107 부터 삭제도 격리 폴더로) ----------
    let dups = null, found = null;
    const drawDups = () => {
        const out = [el('div.td-head', el('h3', '중복 파일 격리·삭제'),
            el('span.muted', '내용이 똑같은 파일은 하나만 남기고 나머지를 격리 폴더로 옮깁니다. 지우지 않아서 [되돌리기] 됩니다.'),
            el('button.btn.small', { onclick: goQuar }, '격리 폴더 보기'))];
        const find = guarded(async () => {
            busy = true; draw();
            try { dups = await api.post('/api/tidy/dups', {}); } finally { busy = false; draw(); }
        });
        out.push(el('div.td-start', el('button.btn.primary', { disabled: busy, onclick: find }, busy ? '찾는 중…' : '중복 파일 찾기'),
            el('span.muted', '크기가 같은 파일만 내용을 비교합니다')));
        if (dups) {
            if (!dups.groups.length) out.push(el('div.empty', '내용이 똑같은 파일이 없습니다 👍'));
            else {
                const keep = dups.groups.map(g => g.keep);
                const on = dups.groups.map(() => true);
                const go = el('button.btn.primary', { disabled: busy });
                const count = () => { go.textContent = `고른 ${on.filter(Boolean).length}묶음 격리하기`; };
                count();
                go.onclick = guarded(async () => {
                    const picks = dups.groups.map((g, i) => on[i] ? { keep: keep[i], drop: g.files.filter(f => f.path !== keep[i]).map(f => f.path) } : null).filter(Boolean);
                    if (!picks.length) { toast('고른 묶음이 없습니다'); return; }
                    const r = await api.post('/api/tidy/dups/quarantine', { picks });
                    toast(`${r.done}개를 격리했습니다${r.skipped ? ` (건너뜀 ${r.skipped}개: 내용이 달라졌거나 없음)` : ''}`);
                    emit('tidy-changed', {}); dups = null; info = await api.get('/api/tidy?fresh=1'); draw();
                });
                out.push(el('p.small', `${dups.groups.length}묶음 · 읽어 비교한 파일 ${dups.checked}개${dups.skipped ? ` · 읽지 않은 파일 ${dups.skipped}개` : ''}`));
                dups.groups.forEach((g, i) => out.push(el('div.card.td-card',
                    el('label.td-dir', el('input', { type: 'checkbox', checked: true, onchange: e => { on[i] = e.target.checked; count(); } }),
                        el('b', `${g.files[0].name} 외 ${g.files.length - 1}개 · ${sizeText(g.size)}`)),
                    g.files.map(f => el('label.td-dir',
                        el('input', { type: 'radio', name: `dup${i}`, checked: f.path === g.keep, onchange: () => { keep[i] = f.path; } }),
                        el('span', `${f.path.split('/').join(' › ')}`), ' ', el('span.muted.small', dateText(f.mtime)))),
                    el('p.small.muted', '● 표시한 파일을 남기고 나머지를 격리합니다. 남길 파일은 바꿀 수 있어요.'))));
                out.push(go);
            }
        }
        out.push(el('h4.td-h4', '파일 삭제 (격리 폴더로)'),
            el('p.small.muted', '고른 파일을 격리 폴더로 옮깁니다. 지우지 않으며 \'격리 폴더\' 칸에서 되돌릴 수 있습니다.'));
        const q = el('input', { type: 'text', placeholder: '파일 이름 낱말 (여러 개면 띄어 쓰기)' });
        const list = el('div', { style: 'display: flex; flex-direction: column; align-items: flex-start; gap: 6px; margin: 0 6px' });
        const search = guarded(async () => {
            found = (await api.post('/api/tidy/trash/find', { query: q.value })).files;
            drawFound();
        });
        const drawFound = () => {
            clear(list);
            if (!found) return;
            if (!found.length) { list.append(el('p.muted', '찾은 파일이 없습니다')); return; }
            const chosen = new Set();
            const go = el('button.btn.small', { disabled: true }, '고른 파일 격리 폴더로');
            go.onclick = guarded(async () => {
                const r = await api.post('/api/tidy/trash', { paths: [...chosen] });
                toast(`${r.done}개를 격리 폴더로 옮겼습니다${r.skipped ? ` (건너뜀 ${r.skipped}개)` : ''}`);
                emit('tidy-changed', {}); found = null; info = await api.get('/api/tidy?fresh=1'); draw();
            });
            list.append(...found.map(f => el('label.td-dir',
                el('input', { type: 'checkbox', onchange: e => { if (e.target.checked) chosen.add(f.path); else chosen.delete(f.path); go.disabled = !chosen.size; go.textContent = `고른 ${chosen.size}개 격리 폴더로`; } }),
                el('span', f.path.split('/').join(' › ')))), go);
        };
        q.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) search(); };
        out.push(el('div.td-start', q, el('button.btn.small', { onclick: search }, '찾기')), list);
        return out;
    };

    // ---------- 0.6.107 격리 폴더: 되돌리기 · 영구 삭제 (영구 삭제는 이 칸에서만, 서버도 격리 폴더 밖은 거절) ----------
    let quar = null;   // /api/tidy/quarantine {items, count, bytes}
    const loadQuar = async () => {
        try { quar = await api.get('/api/tidy/quarantine'); }
        catch (e) { quar = { items: [], count: 0, bytes: 0, error: e.message || '격리 폴더를 읽지 못했습니다' }; }
        draw();
    };
    const goQuar = () => { section = 'quar'; plan = null; result = null; quar = null; draw(); loadQuar(); };
    const afterQuar = async () => { info = await api.get('/api/tidy?fresh=1'); quar = null; await loadQuar(); };
    const restore = paths => guarded(async () => {
        const r = await api.post('/api/tidy/quarantine/restore', { paths });
        toast(`${r.done}개를 원래 자리로 되돌렸습니다${r.skipped ? ` (못 옮김 ${r.skipped}개: ${r.why})` : ''}`);
        emit('tidy-changed', {});
        await afterQuar();
    })();
    // 앱 모양의 확인 창: 몇 개를 지우는지, 되돌릴 수 없다는 것을 먼저 보여 주고 한 번 더 눌러야 지움
    const confirmPurge = (n, all, paths) => {
        const go = el('button.btn.danger', { type: 'button', onclick: guarded(async () => {
            go.disabled = true;
            try {
                const r = await api.post('/api/tidy/quarantine/delete', all ? { all: true, confirm: true } : { paths, confirm: true });
                m.close();
                toast(`${r.done}개를 영구 삭제했습니다${r.skipped ? ` (못 지움 ${r.skipped}개: ${r.why})` : ''}`);
                await afterQuar();
            } finally { go.disabled = false; }
        }) }, all ? `${n}개 모두 영구 삭제` : `${n}개 영구 삭제`);
        const m = modal({ title: all ? '격리 폴더 비우기' : '영구 삭제', backdropClose: false, body: el('div', { style: 'padding: 6px 22px 20px' },
            el('p', el('b', all ? `격리 폴더 안 파일 ${n}개를 모두 영구 삭제합니다.` : `고른 파일 ${n}개를 영구 삭제합니다.`)),
            el('p', '⚠ 되돌릴 수 없습니다. 업무 데스크에서 다시 꺼낼 수 없고, 윈도우 휴지통에도 들어가지 않습니다.'),
            el('p.small.muted', '격리 폴더 밖의 파일은 지우지 않습니다. 망설여지면 [그만두기] 를 누르세요.'),
            el('div.tr-btns', go, el('button.btn', { type: 'button', onclick: () => m.close() }, '그만두기'))) });
    };
    const drawQuar = () => {
        const intro = el('div.td-head', el('h3', '격리 폴더'),
            el('span.muted', "'삭제'·'중복 격리'한 파일이 모이는 곳입니다. [되돌리기] 하면 원래 자리로 가고, 영구 삭제는 이 칸에서만 할 수 있어요."));
        if (!quar) return [intro, el('p.muted', '불러오는 중…')];
        if (quar.error) return [intro, el('div.empty', quar.error)];
        if (!quar.items.length) return [intro, el('div.empty', '격리 폴더가 비어 있습니다 👍')];
        const items = quar.items;
        const chosen = new Set();
        const restoreBtn = el('button.btn', { disabled: true, onclick: () => restore([...chosen]) });
        const purgeBtn = el('button.btn.danger', { disabled: true, onclick: () => confirmPurge(chosen.size, false, [...chosen]) });
        const emptyBtn = el('button.btn.danger', { title: '격리 폴더 안 파일을 모두 영구 삭제', onclick: () => confirmPurge(quar.count, true) }, '격리 폴더 비우기…');
        const count = () => {
            restoreBtn.textContent = `고른 ${chosen.size}개 되돌리기`;
            purgeBtn.textContent = `고른 ${chosen.size}개 영구 삭제…`;
            restoreBtn.disabled = purgeBtn.disabled = !chosen.size;
        };
        count();
        const boxes = items.map(it => el('input', { type: 'checkbox', 'aria-label': `${it.name} 고르기`, onchange: e => {
            if (e.target.checked) chosen.add(it.path); else chosen.delete(it.path);
            count();
        } }));
        const all = el('input', { type: 'checkbox', onchange: e => {
            boxes.forEach((b, i) => { b.checked = e.target.checked; if (b.checked) chosen.add(items[i].path); else chosen.delete(items[i].path); });
            count();
        } });
        const howText = h => (h === '중복격리' ? '중복' : h === '삭제' ? '삭제' : '격리');
        return [intro,
            el('p.small', `파일 ${quar.count}개 · ${sizeText(quar.bytes)}${quar.count > items.length ? ` (최근 ${items.length}개만 보임)` : ''}`),
            el('div.td-start', el('label.td-dir', all, el('span', '모두 고르기')), restoreBtn, purgeBtn, emptyBtn),
            el('div', items.map((it, i) => el('div.fx-file', el('div.fx-main.td-row', boxes[i], icon(it.name),
                el('div.fx-body', el('div.fx-fname', it.name, ' ', el('span.td-how', howText(it.how))),
                    el('div.fx-meta', [`원래 자리: ${where(it.orig)}`, it.day && `${it.day.slice(5).replace('-', '/')} 격리`, sizeText(it.size)].filter(Boolean).join(' · '))),
                el('div.fx-acts', openBtn(it.path), el('button.btn.small', { onclick: () => restore([it.path]) }, '↩ 되돌리기'))))))];
    };

    const drawRules = () => [el('div.td-head', el('h3', '정리 규칙 키우기'),
        el('span.muted', '의견을 적으면 AI 가 폴더별 낱말 규칙을 고칠 제안을 합니다.')),
        rulesPanel({ onChange: () => refreshInfo() })];

    const draw = () => {
        drawHead();
        if (!info) { clear(body, el('p.muted', '불러오는 중…')); return; }
        if (!info.folder) { clear(body, el('div.empty', "먼저 위 '📁 폴더' 에서 업무 폴더를 고르세요")); return; }
        const parts = section === 'hist' ? [hist] : section === 'versions' ? drawVersions() : section === 'source' ? drawSource()
            : section === 'folder' ? drawFolder() : section === 'dups' ? drawDups() : section === 'quar' ? drawQuar() : section === 'rules' ? (rulesView ||= drawRules())
            : section === 'split' ? (split ||= splitPanel(() => refreshInfo())) : drawAuto();
        clear(body, busy && el('p.muted', el('span.spin'), ` ${busyText}`), parts);
        if (info !== histFor && (!group || group === 'undo')) { histFor = info; hist.reload(); }   // 옮기거나 되돌려 숫자를 다시 읽을 때만 기록도 다시
    };
    // F5 되돌리기 기록 하나: 정리 기록·자동 정리·삭제·쪽지 첨부 분류 (tidyhist-ui.js)
    const hist = historyPanel({ onChange: () => refreshInfo() });
    let histFor = null;
    let rulesView = null;
    let split = null;   // 한꺼번에 나누기 칸 (고친 폴더 목록·고른 방식이 다른 칸에 갔다 와도 남게 한 번만 만듦)
    const refreshInfo = guarded(async () => { info = await api.get('/api/tidy?fresh=1'); draw(); });

    clear(box, el(`div.td-wrap${group ? '.td-pop' : ''}`, head, body, group ? null : hist));
    draw();
    guarded(async () => {
        info = await api.get('/api/tidy');
        draw();
        if (opts.folder) preview('folder');
        else if (section === 'quar') loadQuar();
    })();
}

// ---------- 한꺼번에 나누기 (0.6.32 파일 정리, 0.6.55 문서 작성에서 옮겨 옴) ----------
// 미리보기 → [옮기기] → [되돌리기]. 업무 폴더 안에서 옮기기만 (지우기·덮어쓰기 없음). onMoved: 옮기거나 되돌린 뒤
function splitPanel(onMoved) {
    let plan = null;
    let poll = null;
    let aiWaiting = false;   // AI 분류를 시작했음 (진행 중 상태를 한 번도 못 보고 끝났어도 결과를 보이게)
    // F2 정할 것 ②(선생님 12-08 "그렇게 해"): 종류·연월·주제로 나누기는 화면에서 숨김 — AI 분류 하나 (서버 코드는 남김)
    const orgMode = el('select', { hidden: true }, el('option', { value: 'ai' }, '🤖 AI 분류 (분류 폴더 목록 안에서만, 학년도별)'));
    const orgRecursive = el('input', { type: 'checkbox' });
    const orgRules = el('textarea', { rows: 4, maxLength: 3000, hidden: true,
        placeholder: '한 줄에 하나: 폴더이름: 낱말, 낱말\n예: 협의회: 협의회, 회의록' });
    const aiFolders = el('textarea', { rows: 6, maxLength: 3000,
        placeholder: '한 줄에 하나: 폴더이름: 낱말, 낱말\n예: 과학과·협의회: 협의회, 회의록' });
    const byYear = el('input', { type: 'checkbox', checked: true });
    const saveFolders = el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        await api.post('/api/fileorg/ai-settings', { folders: aiFolders.value, by_year: byYear.checked });
        toast('분류 폴더 목록을 저장했습니다');
    }) }, '목록 저장');
    const aiLimits = el('p.small.muted');
    const ruleBox = el('div', { hidden: true }, el('div.field', el('span', '주제 낱말 (이 방식에서만)'), orgRules));
    // F3: 금요일 알림은 '정리 기다리는 파일 N개' 로 바뀌어 ⚙ 설정 › 자료 정리 한 곳에서만 켜고 끔
    const aiBox = el('div', aiLimits);
    orgMode.addEventListener('change', () => {
        ruleBox.hidden = orgMode.value !== 'keyword';
        aiBox.hidden = orgMode.value !== 'ai';
    });
    const orgBox = el('div');
    const load = async () => {
        const r = await api.get('/api/fileorg');
        if (!orgRules.value) orgRules.value = r.rules || r.example;
        if (!aiFolders.value) aiFolders.value = r.ai.folders;
        byYear.checked = r.ai.by_year;
        aiLimits.textContent = `AI 는 파일 이름과 읽어 둔 요약만 봅니다 (파일을 열지 않음). 한 번에 AI 최대 ${r.limits.calls}번·파일 ${r.limits.moves}개, `
            + `최근 ${r.limits.recent_days}일 안에 고친 파일·자신 없는 파일은 그대로 둡니다.` + (r.ai_enabled ? '' : ' ⚠ 설정 → AI 를 먼저 켜세요.');
        const j = r.ai_job;
        if (j.running) {
            const p = j.progress;
            clear(orgBox, el('p', el('span.spin'), ` AI 가 나누는 중… ${p && p.total ? `(${p.done + 1}/${p.total}번째 묶음)` : ''} 끝나면 미리보기가 나옵니다.`));
            if (!poll) poll = setInterval(guarded(async () => {
                if (!wrap.isConnected) { clearInterval(poll); poll = null; return; }   // 다른 칸·화면으로 가면 멈춤
                await load();
            }), 3000);
            return;
        }
        if (poll || aiWaiting) {
            clearInterval(poll); poll = null; aiWaiting = false;
            if (j.error) clear(orgBox, el('p.small', { style: 'color: var(--danger)' }, `⚠ ${j.error}`));
            else if (r.plan) renderPlan(r.plan);
        }
    };
    const orgBusy = el('p.muted', { hidden: true });
    let orgWorking = false;   // 미리보기·옮기기 요청이 도는 중 (두 번째 클릭은 보내지 않음)
    // fn 이 끝날 때까지 단추를 잠그고 안내 문구를 보임 (끝나면 finally 에서 꼭 풀림)
    const lockWhile = (getBtns, text, fn) => async () => {
        if (orgWorking) return;
        orgWorking = true;
        const btns = getBtns();
        btns.forEach(b => { b.disabled = true; });
        orgBusy.hidden = false; clear(orgBusy, el('span.spin'), ` ${text}`);
        try { await fn(); } finally {
            orgWorking = false; orgBusy.hidden = true;
            btns.forEach(b => { b.disabled = false; });
        }
    };
    const previewBtn = el('button.btn.primary', { onclick: guarded(lockWhile(() => [previewBtn], '분류 중… (끝날 때까지 잠시 기다려 주세요)', async () => {
        if (orgMode.value === 'ai') {
            await api.post('/api/fileorg/preview', { mode: 'ai', recursive: orgRecursive.checked,
                folders: aiFolders.value, by_year: byYear.checked });
            aiWaiting = true;
            toast('AI 분류를 시작했습니다. 파일 수에 따라 몇 분 걸립니다.');
            return load();
        }
        renderPlan(await api.post('/api/fileorg/preview', { mode: orgMode.value, recursive: orgRecursive.checked,
            rules: orgMode.value === 'keyword' ? orgRules.value : undefined }));
    })) }, '미리보기');
    const renderPlan = p => {
        plan = p;
        const notes = [plan.unsure ? `AI 가 자신 없어 그대로 둔 파일 ${plan.unsure}개` : '',
            plan.recent ? `최근 고친 파일 ${plan.recent}개는 그대로` : ''].filter(Boolean).join(' · ');
        if (!plan.count) return clear(orgBox, el('div.empty', `옮길 파일이 없습니다 (그대로 둘 파일 ${plan.kept}개).` + (notes ? ` ${notes}` : '')));
        const applyBtn = el('button.btn.primary', { onclick: guarded(lockWhile(() => [applyBtn, previewBtn], '옮기는 중… (끝날 때까지 잠시 기다려 주세요)', async () => {
            toast('파일을 옮기는 중입니다…');
            const r = await api.post('/api/fileorg/apply', { id: plan.id });
            plan = null;
            const back = el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                back.disabled = true;
                try { toast(`${(await api.post('/api/fileorg/undo', { id: r.record })).restored}개를 제자리로 돌렸습니다`); } catch (e) { back.disabled = false; throw e; }
                clear(orgBox); emit('tidy-changed', {}); await onMoved();
            }) }, '↩ 되돌리기');
            emit('tidy-changed', {});
            clear(orgBox, el('p', `✅ 파일 ${r.moved}개를 옮겼습니다 `, back),
                r.skipped_count > 0 && el('p.small', `건너뜀 ${r.skipped_count}개 (열려 있거나 미리보기 뒤 바뀐 파일): `
                    + r.skipped.slice(0, 5).map(x => `${x.file} — ${x.why}`).join(' · ')));
            await onMoved();
        })) }, `${plan.count}개 옮기기`);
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
    const wrap = el('div',
        el('div.td-head', el('h3', '한꺼번에 나누기'),
            el('span.muted', "[미리보기]로 먼저 보고 [옮기기]를 눌러야 옮깁니다. 지우거나 덮어쓰지 않습니다.")),
        orgMode,
        ruleBox,
        el('label.check', orgRecursive, el('span', '하위 폴더 안 파일도'),
            el('span.hint', '끄면 폴더 바로 아래 파일만 옮깁니다')),
        aiBox,
        el('div.row', { style: 'margin: 8px 0' }, previewBtn), orgBusy, orgBox,
        el('h4.td-h4', '분류 폴더 목록'),
        el('p.small.muted', '자동 정리·제안은 이 목록 안의 폴더로만 옮깁니다.'),
        aiFolders,
        el('div.row', { style: 'gap: 8px; align-items: center; margin-top: 6px' },
            el('label.check', byYear, el('span', '학년도 폴더 아래로'), el('span.hint', '예: 2026학년도/과학과·협의회 (3월 시작)')),
            saveFolders));
    guarded(load)();
    return wrap;
}

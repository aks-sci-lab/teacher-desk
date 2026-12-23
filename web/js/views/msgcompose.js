// 💬 메신저 쪽지 쓰는 칸 (0.6.134, 선생님 2026-12-04 "메신저 웹앱 안에서 메신저 형태로다 만든 다음 정보만 쿨메신저로
// 보내는건 어때" → 결정 '모두 바로 보내기'). 받는 사람·내용·첨부를 여기서 다 쓰고 [보내기] 한 번이면, 업무 데스크가
// 쿨메신저 쓰기 창을 앞으로 가져오지 않고 뒤에서 채워 보냄(여러 명·첨부·답장 모두). 보낸 뒤 쿨메신저 보낸 쪽지 기록과 맞춰 봄.
// 사람은 왼쪽 주소록에서 끌어 놓거나 이름으로 더하고, 파일은 [📎 파일 첨부]나 끌어 놓기.
import { api } from '../api.js';
import { el, clear, toast } from '../ui.js';
import { quickRow } from './msgquick.js';

export const PERSON_TYPE = 'application/x-desk-person';
const UPLOAD_MAX = 190 * 1024 * 1024;   // 서버가 파일 그대로 받는 한도(200MB)보다 조금 작게
const SUGGEST = 8;

export const personKey = p => `${p.label}\u0000${p.dept}`;

// D-a 쓰기 칸 위 '📎 열린 문서 첨부' 칩 줄을 만드는 함수 (msgattach.js openDocRow 가 넣어 줌 — 서로 부르지 않게)
let docRowMaker = null;
export const setOpenDocs = fn => { docRowMaker = fn; };

export function newDraft() {
    return { to: [], title: '', body: '', files: [] };
}

// 파일 종류 표시 (한글·엑셀·PDF·그림…)
export function fileMark(name) {
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
    if (['hwp', 'hwpx'].includes(ext)) return el('span.md-ext.hwp', '한');
    if (['xls', 'xlsx', 'csv'].includes(ext)) return el('span.md-ext.xls', 'X');
    if (ext === 'pdf') return el('span.md-ext.pdf', 'P');
    if (['doc', 'docx'].includes(ext)) return el('span.md-ext.doc', 'W');
    if (['ppt', 'pptx'].includes(ext)) return el('span.md-ext.ppt', 'P');
    if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'].includes(ext)) return el('span.md-ext.img', '▣');
    return el('span.md-ext', '•');
}

function sizeText(n) {
    if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)}MB`;
    return `${Math.max(1, Math.round(n / 1024))}KB`;
}

function namesText(names) {
    if (!names.length) return '';
    return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}명`;
}

// 쿨메신저가 접근성 옵션 없이 켜져 본문을 못 넣었을 때(423) 한 번에 다시 켜기 (0.6.125)
function restartButton(status, fix) {
    const again = el('button.btn', { type: 'button' }, '🔄 쿨메신저 다시 켜기');
    again.onclick = async () => {
        again.disabled = true;
        status.textContent = '쿨메신저를 다시 켜는 중… (1~2분, 로그인까지 기다립니다)';
        try {
            const r = await api.post('/api/cool/restart', {});
            clear(fix);
            status.textContent = `${r.text} [보내기]를 다시 눌러 주세요.`;
        } catch (err) {
            status.textContent = err.message || String(err);
            again.disabled = false;
        }
    };
    clear(fix, again);
}

/**
 * 쪽지 쓰는 칸.
 * opts.draft: {to, title, body, files} — 다른 쪽지를 봤다 와도 쓰던 것이 남게 부르는 쪽이 들고 있음
 * opts.people: 주소록 (이름으로 더하기)
 * opts.reply: {id, title, sender} 받은 쪽지에 답장이면 (원래 보낸 분은 빼지 못하는 첫 칩, 제목은 'RE: …')
 * opts.onSent(r): 보낸 뒤
 * opts.tall: 새 쪽지처럼 칸 전체를 쓰는 큰 쓰기 칸 (내용 칸이 남은 높이를 다 씀)
 * opts.prepare(draft): [보내기] 바로 전 (0.6.146 열린 문서에서 붙인 파일을 저장한 내용으로 다시 붙임, msgattach.js)
 */
export function composer({ draft, people, reply = null, onSent = () => {}, tall = false, prepare = null }) {
    const box = el(tall ? 'div.mc.tall' : 'div.mc');
    const chips = el('div.mc-chips');
    const add = el('input.mc-add', { type: 'search', placeholder: '＋ 이름으로 더하기', 'aria-label': '받는 사람 더하기' });
    const sug = el('div.mc-sug');
    const title = reply ? null : el('input.mc-title', {
        type: 'text', maxLength: 120, value: draft.title, placeholder: '비워 두면 내용 첫머리가 제목',
        oninput: e => { draft.title = e.target.value; },
    });
    const text = el('textarea.mc-body', {
        rows: 3, maxLength: 4000, value: draft.body,
        placeholder: reply ? `${reply.sender} 선생님께 답장 (Ctrl+Enter 로 보내기)` : '내용 (Ctrl+Enter 로 보내기)',
    });
    const files = el('div.mc-files');
    // 답장이면 그 쪽지 번호도 넘김 → 파일 고르기 창 맨 위에 그 쪽지에 맞는 파일 (uploadpick.js, 12-08)
    const picker = el('input', { type: 'file', multiple: true, hidden: true,
        dataset: { suggest: 'msg', suggestTitle: '📎 어떤 파일을 붙일까요?', ...(reply?.id ? { suggestItem: String(reply.id) } : {}) } });
    const status = el('p.mc-status.small.muted', { role: 'status' }, '');
    const fix = el('div.md-fix');
    const go = el('button.btn.primary.mc-send', { type: 'button' });
    const docs = docRowMaker ? docRowMaker(draft, () => paint()) : null;
    let busy = false;

    const names = () => [...(reply ? [reply.sender] : []), ...draft.to.map(p => p.name)];
    const grow = () => {   // 답장 칸은 쓴 만큼 늘어남 (큰 쓰기 칸은 그대로)
        if (tall) return;
        text.style.height = 'auto';
        text.style.height = `${Math.min(text.scrollHeight + 2, 260)}px`;
    };

    function paint() {
        clear(chips,
            reply ? el('span.mc-chip.fixed', { title: '원래 보낸 분 (쿨메신저 [회신] — 원래 글이 아래에 붙음)' }, '↩ ', reply.sender) : null,
            draft.to.map(p => el('span.mc-chip', { title: p.dept },
                p.name, el('span.mc-dept', p.dept),
                el('button.mc-x', {
                    type: 'button', title: '빼기', 'aria-label': `${p.name} 빼기`,
                    onclick: () => { draft.to = draft.to.filter(x => personKey(x) !== personKey(p)); paint(); },
                }, '×'))),
            add);
        clear(files, draft.files.map(f => el('span.md-file', { title: f.note ? `${f.name} (${f.note})` : f.name },
            fileMark(f.name), ' ', f.name, el('span.muted.small', ` ${sizeText(f.size)}${f.note ? ` · ${f.note}` : ''}`),
            el('button.mc-x', {
                type: 'button', title: '빼기', 'aria-label': `${f.name} 빼기`,
                onclick: () => { draft.files = draft.files.filter(x => x.id !== f.id); paint(); },
            }, '×'))));
        docs?.refresh();
        const who = namesText(names());
        go.textContent = who ? `보내기 → ${who}` : '보내기';
        go.disabled = busy || !who;
    }

    function addPerson(p) {
        if (!p || (reply && p.name === reply.sender) || draft.to.some(x => personKey(x) === personKey(p))) return;
        draft.to.push({ label: p.label, dept: p.dept, name: p.name });
        add.value = '';
        clear(sug);
        paint();
        add.focus();
    }

    function suggest() {
        const q = add.value.trim().toLowerCase();
        if (!q) return clear(sug);
        const hits = people.filter(p => [p.name, p.dept, p.note].some(v => (v || '').toLowerCase().includes(q))).slice(0, SUGGEST);
        clear(sug, hits.length ? hits.map(p => el('button.mc-sug-row', { type: 'button', onmousedown: e => { e.preventDefault(); addPerson(p); } },
            el('strong', p.name), ' ', el('span.muted.small', [p.dept, p.note].filter(Boolean).join(' · '))))
            : el('div.muted.small', { style: 'padding: 4px 8px' }, '주소록에 없는 이름입니다.'));
    }

    async function upload(list) {
        for (const f of list) {
            if (f.size > UPLOAD_MAX) { toast(`${f.name}: 파일이 너무 큽니다 (190MB 까지)`, 'error'); continue; }
            status.textContent = `${f.name} 붙이는 중…`;
            try {
                const r = await api.postBytes('/api/messenger/upload', { name: f.name }, new Uint8Array(await f.arrayBuffer()));
                draft.files.push(r);
            } catch (e) {
                toast(`${f.name}: ${e.message || e}`, 'error');
            }
        }
        status.textContent = '';
        paint();
    }

    // asNew: 답장인데 쿨메신저 [회신] 창을 못 열었을 때(원래 쪽지를 메시지관리함에서 못 찾음) 고른 분께 새 쪽지로 (0.6.166)
    async function send(asNew = null) {
        if (busy) return;
        draft.body = text.value;
        if (!names().length) { status.textContent = '받는 사람을 더해 주세요.'; add.focus(); return; }
        if (!draft.body.trim()) { status.textContent = '보낼 내용을 써 주세요.'; text.focus(); return; }
        busy = true;
        paint();
        clear(fix);
        // 0.6.173 선생님 "보내는데 걸리는 시간이 너무 길어": 누르면 쓰는 칸을 바로 비우고 뒤에서 보냄 (다른 일을 해도 됨).
        // 못 보내면 쓴 것을 그대로 되돌려 놓음 (그 사이 새로 쓰기 시작했으면 알림만).
        let sent = null;
        try {
            if (prepare) {
                await prepare(draft);
                paint();
            }
            const to = [...(asNew ? [asNew] : []), ...draft.to].map(p => ({ label: p.label, dept: p.dept }));
            const payload = {
                people: to, reply_to: reply && !asNew ? reply.id : null,
                title: asNew ? `RE: ${reply.title}`.slice(0, 120) : draft.title, body: draft.body, files: draft.files.map(f => f.id),
            };
            sent = { to: [...draft.to], title: draft.title, body: draft.body, files: [...draft.files] };
            Object.assign(draft, newDraft());
            text.value = '';
            if (title) title.value = '';
            grow();
            paint();
            status.textContent = '📨 쿨메신저로 보내는 중… 다른 일을 하셔도 됩니다 (쿨메신저 창은 앞으로 나오지 않습니다)';
            const r = await api.post('/api/messenger/send', payload);
            status.textContent = '';
            const check = r.check || {};
            toast(`✅ ${r.text}${check.state === 'ok' ? ' ' + check.text : ''}`, 'info', 6000);
            if (check.state && check.state !== 'ok') toast(check.text, 'error', 12000);
            for (const n of r.notes || []) toast(n, 'info', 8000);
            onSent(r);
        } catch (e) {
            const msg = e.message || String(e);
            if (sent && !text.value.trim() && !draft.files.length) {   // 쓴 것을 되돌림
                Object.assign(draft, sent);
                text.value = sent.body;
                if (title) title.value = sent.title;
                grow();
            }
            status.textContent = msg;
            if (!box.isConnected) toast(`⚠ 쪽지를 보내지 못했습니다: ${msg}`, 'error', 12000);   // 쓰는 칸을 떠났으면 알림으로
            if (e.status === 423) restartButton(status, fix);
            if (reply && e.data?.new_memo?.length) { status.textContent = ''; newMemoButtons(e.data.new_memo); }
        } finally {
            busy = false;
            paint();
        }
    }

    // 원래 쪽지를 못 찾아 [회신]을 못 열었을 때: 같은 이름 분들 중 한 분을 눌러 같은 내용·첨부로 새 쪽지 (원래 글 인용 없음)
    function newMemoButtons(list) {
        clear(fix, el('p.small.muted', '쿨메신저 메시지관리함에서 원래 쪽지를 찾지 못해 [회신](원래 글 인용)으로 보내지 못했습니다. '
            + '받는 분을 누르면 쓴 내용과 붙인 파일 그대로 새 쪽지로 보냅니다.'), list.map(p => el('button.btn', {
            type: 'button', title: '원래 글 인용 없이, 쓴 내용과 붙인 파일 그대로 새 쪽지로 보냅니다',
            onclick: () => { clear(fix); send(p); },
        }, `✉ 새 쪽지로 보내기 → ${p.name}${list.length > 1 ? ` (${p.dept})` : ''}`)));
    }

    add.addEventListener('input', suggest);
    add.addEventListener('blur', () => setTimeout(() => clear(sug), 150));
    add.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sug.querySelector('.mc-sug-row')?.dispatchEvent(new MouseEvent('mousedown')); }
        if (e.key === 'Backspace' && !add.value && draft.to.length) { draft.to.pop(); paint(); }
    });
    text.addEventListener('input', () => { draft.body = text.value; grow(); });
    if (docs) { box.addEventListener('pointerenter', docs.refresh); box.addEventListener('focusin', docs.refresh); }   // 그 사이 연 문서도 보이게
    text.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
    picker.addEventListener('change', () => { upload([...picker.files]); picker.value = ''; });
    go.addEventListener('click', () => send());
    // 끌어 놓기: 왼쪽 주소록의 사람 → 받는 사람, PC 의 파일 → 첨부
    box.addEventListener('dragover', e => {
        const types = [...(e.dataTransfer?.types || [])];
        if (types.includes(PERSON_TYPE) || types.includes('Files')) { e.preventDefault(); box.classList.add('drop'); }
    });
    box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop'); });
    box.addEventListener('drop', e => {
        box.classList.remove('drop');
        const person = e.dataTransfer.getData(PERSON_TYPE);
        if (person) { e.preventDefault(); try { addPerson(JSON.parse(person)); } catch { /* 모양이 다른 글 */ } return; }
        if (e.dataTransfer.files?.length) { e.preventDefault(); upload([...e.dataTransfer.files]); }
    });

    // 12-08 사용성 점검 ④: 답장이면 빠른 답 칩 — 누르면 칸에 채우고 [보내기]에 초점(Enter 한 번), 바로 보내지는 않음
    const quick = reply?.id ? quickRow(reply.id, phrase => {
        text.value = text.value.trim() ? `${text.value.trimEnd()}\n${phrase}` : phrase;
        draft.body = text.value;
        grow();
        go.focus();
    }) : null;

    // 12-09 새 쪽지(답장 아님)는 quick 이 null — DOM append 는 null 을 'null' 글자로 넣으므로 빈 칸은 빼고 넣음
    box.append(...[
        // 12-23 선생님 "받는 사람 보다 제목이 더 눈에 띄어": 휴대폰 메일 쓰기처럼 이름표가 왼쪽에 줄 맞춰 선 두 줄.
        // 받는 사람은 옅은 파랑 알약, 제목은 상자 없이 조용한 줄 (모양은 messenger.css .mc-head)
        el('div.mc-head',
            el('div.mc-row.mc-to', el('span.mc-label', '받는 사람'), el('div.mc-tobox', chips, sug)),
            reply ? el('div.mc-row', el('span.mc-label', '제목'), el('span.mc-re', { title: `RE: ${reply.title}` }, `RE: ${reply.title}`))
                : el('label.mc-row', el('span.mc-label', '제목'), title)),
        quick, text, files,
        el('div.mc-foot',
            el('button.btn.small', { type: 'button', title: '업무 폴더 추천 파일이나 PC 의 파일을 첨부합니다 (끌어 놓아도 됩니다)', onclick: () => picker.click() }, '📎 파일 첨부'),
            picker, status, go),
        fix].filter(Boolean));
    if (docs) text.before(docs.node);   // D-a '📎 열린 문서 첨부' 줄은 쓰는 칸 바로 위
    paint();
    setTimeout(grow, 0);
    return { node: box, focus: () => text.focus(), addPerson };
}

// 새 쪽지 알림 [↩ 확인했습니다] (msgnotify.js): 쪽지가 열리고 답장 칸에 커서가 들어오면 글을 채우고 [보내기]에 초점.
// 보내지는 않음. 칸에 이미 쓴 글이 있으면 건드리지 않음. 칸이 늦게 뜰 수 있어 잠깐 기다려 봄(최대 약 2초).
export function fillReply(phrase, tries = 14) {
    const t = document.activeElement;
    if (t instanceof HTMLTextAreaElement && t.matches('.mc-body')) {
        if (!t.value.trim()) { t.value = phrase; t.dispatchEvent(new Event('input')); }
        t.closest('.mc')?.querySelector('.mc-send')?.focus();
        return;
    }
    if (tries > 0) setTimeout(() => fillReply(phrase, tries - 1), 150);
}

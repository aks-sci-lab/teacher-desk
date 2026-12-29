// 💬 메신저 쪽지 쓰는 칸 (0.6.134, 선생님 2026-12-04 "메신저 웹앱 안에서 메신저 형태로다 만든 다음 정보만 쿨메신저로
// 보내는건 어때" → 결정 '모두 바로 보내기'). 받는 사람·내용·첨부를 여기서 다 쓰고 [보내기] 한 번이면, 업무 데스크가
// 쿨메신저 쓰기 창을 앞으로 가져오지 않고 뒤에서 채워 보냄(여러 명·첨부·답장 모두). 보낸 뒤 쿨메신저 보낸 쪽지 기록과 맞춰 봄.
// 사람은 왼쪽 주소록에서 끌어 놓거나 이름으로 더하고, 파일은 [📎 파일 첨부]나 끌어 놓기.
import { api } from '../api.js';
import { el, clear, toast } from '../ui.js';
import { icon } from '../icons.js';
import { josa } from '../josa.js';
import { quickRow } from './msgquick.js';
import { takeDraft, giveBack, reopen, dropWaiting, waitingOf, holding, isBlank, isHeld, setView } from './msgdraft.js';

export const PERSON_TYPE = 'application/x-desk-person';
const UPLOAD_MAX = 190 * 1024 * 1024;   // 서버가 파일 그대로 받는 한도(200MB)보다 조금 작게
const SUGGEST = 8;

export const personKey = p => `${p.label}\u0000${p.dept}`;

// D-a 쓰기 칸 위 '열린 문서 첨부' 칩 줄을 만드는 함수 (msgattach.js openDocRow 가 넣어 줌 — 서로 부르지 않게)
let docRowMaker = null;
export const setOpenDocs = fn => { docRowMaker = fn; };

// 쪽지는 한 통씩 차례로 (12-24: 앞 쪽지를 보내는 중에 누른 다음 쪽지가 '보내는 중'이라 안 갔음). 앞 것이 실패해도 다음 것은 보냄
let line = Promise.resolve(), waitingSends = 0;
async function inTurn(work) {
    const before = line;
    let done;
    line = new Promise(r => { done = r; });
    waitingSends++;
    try {
        await before;
        return await work();
    } finally {
        waitingSends--;
        done();
    }
}
// 아직 보내는 쪽지가 있는데 화면을 닫으면 브라우저가 한 번 물음 (차례를 기다리던 쪽지가 말없이 사라지지 않게)
window.addEventListener('beforeunload', e => { if (waitingSends) e.preventDefault(); });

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
    const again = el('button.btn', { type: 'button' }, icon('refresh'), '쿨메신저 다시 켜기');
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

const MAX_BODY = 4000;   // 쪽지 하나에 넣는 글자 수 (서버도 같음)
// 긴 글을 붙여 넣어 뒤가 잘리면 알림 (전에는 앞 4,000자만 남고 말이 없었음, 12-28 점검 M15)
function warnCut(e) {
    const t = e.target, put = (e.clipboardData?.getData('text') || '').replace(/\r\n/g, '\n');
    const all = t.value.length - (t.selectionEnd - t.selectionStart) + put.length;
    if (all > MAX_BODY) toast(`글이 길어 뒤 ${(all - MAX_BODY).toLocaleString()}자가 잘렸어요 (쪽지 하나에 ${MAX_BODY.toLocaleString()}자까지). 긴 글은 파일로 붙여 주세요.`, 'error', 10000);
}

/**
 * 쪽지 쓰는 칸.
 * opts.draft: msgdraft.js newDraft() — 다른 쪽지를 봤다 와도 쓰던 것이 남게 부르는 쪽이 들고 있음
 * opts.people: 주소록 (이름으로 더하기)
 * opts.reply: {id, title, sender} 받은 쪽지에 답장이면 (원래 보낸 분은 빼지 못하는 첫 칩, 제목은 'RE: …')
 * opts.onSent(r): 보낸 뒤
 * opts.tall: 새 쪽지처럼 칸 전체를 쓰는 큰 쓰기 칸 (내용 칸이 남은 높이를 다 씀)
 * opts.open(): 이 쓰는 칸을 화면에 띄움 (칸을 떠난 뒤 못 보냈다는 알림의 [다시 쓰기])
 * opts.prepare(draft): [보내기] 바로 전 (0.6.146 열린 문서에서 붙인 파일을 저장한 내용으로 다시 붙임, msgattach.js)
 * opts.sentAct(): 보냈다는 알림에 붙일 단추 { label, onClick } (답장이면 [✓ 끝냄], 없으면 null)
 */
export function composer({ draft, people, reply = null, onSent = () => {}, open = () => {}, tall = false, prepare = null, sentAct = null }) {
    const box = el(tall ? 'div.mc.tall' : 'div.mc');
    const chips = el('div.mc-chips');
    const add = el('input.mc-add', { type: 'search', placeholder: '＋ 이름으로 더하기', 'aria-label': '받는 사람 더하기' });
    const sug = el('div.mc-sug');
    const title = reply ? null : el('input.mc-title', {
        type: 'text', maxLength: 120, value: draft.title, placeholder: '비워 두면 내용 첫머리가 제목',
        oninput: e => { draft.title = e.target.value; },
    });
    const text = el('textarea.mc-body', {
        rows: 3, maxLength: MAX_BODY, value: draft.body, onpaste: warnCut,
        placeholder: reply ? `${reply.sender} 선생님께 답장 (Ctrl+Enter 로 보내기)` : '내용 (Ctrl+Enter 로 보내기)',
    });
    const files = el('div.mc-files');
    // 답장이면 그 쪽지 번호도 넘김 → 파일 고르기 창 맨 위에 그 쪽지에 맞는 파일 (uploadpick.js, 12-08)
    const picker = el('input', { type: 'file', multiple: true, hidden: true,
        dataset: { suggest: 'msg', suggestTitle: '어떤 파일을 붙일까요?', ...(reply?.id ? { suggestItem: String(reply.id) } : {}) } });
    const status = el('p.mc-status.small.muted', { role: 'status' }, '');
    const fix = el('div.md-fix');
    const wait = el('div.mc-wait');
    const ask = el('div.mc-wait');        // 못 정한 받는 사람 (같은 이름이 여럿·주소록에 없음)
    const all = el('p.mc-all.small', { hidden: true });   // [보내기] 바로 위: 받는 분 모두 (단추에 다 못 적을 때, 쓰던 쪽지에 더해졌을 때)
    const go = el('button.btn.primary.mc-send', { type: 'button' });
    const docs = docRowMaker ? docRowMaker(draft, () => paint()) : null;
    let sending = 0;      // 이 칸에서 누른 쪽지 중 아직 보내는 중인 것
    let shown = '';       // 지금 화면에 그려 둔 받는 사람·첨부
    let shownFail = null;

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
            fileMark(f.name), ' ', el('span.mc-fname', f.name), el('span.muted.small', ` ${sizeText(f.size)}${f.note ? ` · ${f.note}` : ''}`),
            el('button.mc-x', {
                type: 'button', title: '빼기', 'aria-label': `${f.name} 빼기`,
                onclick: () => { draft.files = draft.files.filter(x => x.id !== f.id); paint(); },
            }, '×'))));
        docs?.refresh();
        drawWaiting();
        drawAsk();
        drawFail();
        shown = contents();
        const who = namesText(names());
        go.textContent = who ? `보내기 → ${who}` : '보내기';
        go.disabled = !who;
        const list = names();
        all.hidden = !(list.length > 2 || (draft.joined && list.length > 1));
        all.textContent = all.hidden ? '' : `${draft.joined ? '쓰던 쪽지에 받는 분을 더했어요. ' : ''}받는 분 ${list.length}명: ${list.join(', ')}`;
    }

    // 받는 사람·첨부 (화면에 그린 것과 보내려는 것이 같은지 견줌)
    const contents = () => JSON.stringify([draft.to.map(personKey), draft.files.map(f => f.id)]);

    // 초안이 이 칸 밖에서 바뀌었을 때 (못 보낸 쪽지 되돌리기·[다시 쓰기]·파일 붙이기) 칸을 초안과 똑같이
    function refresh() {
        if (!box.isConnected) return false;
        if (text.value !== draft.body) { text.value = draft.body; grow(); }
        if (title && title.value !== draft.title) title.value = draft.title;
        paint();
        return true;
    }

    // 따로 남긴 쪽지: 못 보낸 것, [다시 쓰기]로 바꿔 열어 비켜 둔 것
    function drawWaiting() {
        clear(wait, waitingOf(draft).map(m => el('div.mc-wait-row',
            el('span.mc-wait-txt', m.kind === 'failed' ? '⚠ 못 보낸 쪽지 → ' : '✎ 쓰던 쪽지 → ',
                el('b', namesText([...(reply ? [reply.sender] : []), ...m.to.map(p => p.name)]) || '받는 사람 없음'),
                ` · ${m.title || m.body.trim().split('\n')[0] || '내용 없음'}${m.files.length ? ` · 📎 ${m.files.length}` : ''}`,
                m.fail ? el('span.mc-wait-why', m.fail.msg) : null),
            el('button.btn.small', { type: 'button', title: '이 쪽지를 쓰는 칸에 엽니다 (지금 쓰던 쪽지는 여기에 남겨 둡니다)', onclick: () => { again(m); text.focus(); } }, '다시 쓰기'),
            el('button.mc-x', { type: 'button', title: '이 쪽지 지우기', 'aria-label': '남겨 둔 쪽지 지우기', onclick: () => dropWaiting(draft, m) }, '×'))));
    }
    // 말로 부탁한 이름 가운데 못 정한 분: 부서를 누르면 받는 사람에 들어감. 주소록에서 같은 이름을 골라도 없어짐
    function drawAsk() {
        draft.ask = (draft.ask || []).filter(a => !draft.to.some(p => p.name === a.name));
        clear(ask, draft.ask.map(a => el('div.mc-wait-row.mc-ask',
            el('span.mc-wait-txt', a.list.length ? `${a.name} 선생님이 ${a.list.length}분이에요. 받는 분을 골라 주세요.`
                : `주소록에서 ${josa(`'${a.name}'`, '을')} 찾지 못했어요. 이름으로 더하거나 빼 주세요.`),
            a.list.map(p => el('button.btn.small', { type: 'button', onclick: () => { addPerson(p); text.focus(); } }, [p.dept, p.note].filter(Boolean).join(' · ') || p.label)),
            el('button.mc-x', { type: 'button', title: '받는 사람에서 빼기', 'aria-label': `${a.name} 빼기`, onclick: () => { draft.ask = draft.ask.filter(x => x !== a); paint(); } }, '×'))));
    }
    function again(m) {
        if (!reopen(draft, m)) toast('파일을 붙이는 중이에요. 다 붙은 뒤 다시 눌러 주세요.', 'info', 4000);
    }

    // 되돌려 놓은 쪽지를 왜 못 보냈는지 (칸을 떠났다 와도 보이게 초안에 적어 둠)
    function drawFail() {
        if (draft.fail === shownFail) return;
        shownFail = draft.fail;
        clear(fix);
        status.textContent = shownFail?.msg || '';
        if (shownFail?.status === 423) restartButton(status, fix);
        if (shownFail?.people?.length) { status.textContent = ''; newMemoButtons(shownFail.people); }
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

    const upload = list => holding(draft, async () => {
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
    });

    // asNew: 답장인데 쿨메신저 [회신] 창을 못 열었을 때(원래 쪽지를 메시지관리함에서 못 찾음) 고른 분께 새 쪽지로 (0.6.166)
    async function send(asNew = null) {
        if (sending && isBlank(draft)) return;   // 두 번 누름
        if (contents() !== shown || (title && title.value !== draft.title)) {   // 화면에 보이는 것과 다르면 보내지 않음
            draft.body = text.value;
            refresh();
            status.textContent = '받는 사람·제목·첨부를 다시 보여 드렸어요. 확인하고 [보내기]를 눌러 주세요.';
            return;
        }
        draft.body = text.value;
        if (isHeld(draft)) { status.textContent = '파일을 붙이는 중이에요. 다 붙은 뒤 [보내기]를 눌러 주세요.'; return; }
        if (draft.ask?.length) { status.textContent = `${draft.ask.map(a => a.name).join(', ')} 선생님을 고르거나 빼 주세요.`; return; }
        if (!names().length) { status.textContent = '받는 사람을 더해 주세요.'; add.focus(); return; }
        if (!draft.body.trim()) { status.textContent = '보낼 내용을 써 주세요.'; text.focus(); return; }
        const who = namesText([...new Set([...(asNew ? [asNew.name] : reply ? [reply.sender] : []), ...draft.to.map(p => p.name)])]);
        sending++;
        // 0.6.173 선생님 "보내는데 걸리는 시간이 너무 길어": 누르면 쓰는 칸을 바로 비우고 뒤에서 보냄 (다른 일을 해도 됨).
        // 못 보내면 되돌려 놓되, 그 사이 새로 쓰기 시작했으면 그대로 두고 '못 보낸 쪽지'로 따로 남김 (msgdraft.js).
        const memo = takeDraft(draft);
        refresh();
        const going = waitingSends ? '📨 앞 쪽지를 보낸 뒤 이어서 보냅니다… 다른 일을 하셔도 됩니다'
            : '📨 쿨메신저로 보내는 중… 다른 일을 하셔도 됩니다 (쿨메신저 창은 앞으로 나오지 않습니다)';
        status.textContent = going;
        const ended = () => { sending--; status.textContent = sending ? going : ''; };
        try {
            const r = await inTurn(async () => {
                if (prepare) await prepare(memo);
                return api.post('/api/messenger/send', {
                    people: [...(asNew ? [asNew] : []), ...memo.to].map(p => ({ label: p.label, dept: p.dept })), reply_to: reply && !asNew ? reply.id : null,
                    title: asNew ? `RE: ${reply.title}`.slice(0, 120) : memo.title, body: memo.body, files: memo.files.map(f => f.id),
                });
            });
            ended();
            const check = r.check || {};
            toast(`✅ ${who} 선생님께 ${r.text}${check.state === 'ok' ? ' ' + check.text : ''}`, 'info', 6000, { action: sentAct?.() || null });
            if (check.state && check.state !== 'ok') toast(check.text, 'error', 12000);
            for (const n of r.notes || []) toast(n, 'info', 8000);
            onSent(r);
        } catch (e) {
            const msg = e.message || String(e);
            memo.fail = { msg, status: e.status, people: (reply && e.data?.new_memo) || null };
            ended();
            const { kept, seen } = giveBack(draft, memo);
            if (!seen) {   // 쓰는 칸을 떠났으면 알림으로 (칸이 보이면 거기에 적히므로 띄우지 않음 — 알림이 [보내기]를 가렸음)
                toast(`⚠ ${who} 선생님께 쓴 쪽지를 보내지 못했습니다: ${msg}`, 'error', 12000, { log: `쪽지를 보내지 못했습니다: ${msg}`,
                    action: { label: '다시 쓰기', onClick: () => { if (kept) again(kept); open(); } } });
            }
        }
        paint();
    }

    // 원래 쪽지를 못 찾아 [회신]을 못 열었을 때: 같은 이름 분들 중 한 분을 눌러 같은 내용·첨부로 새 쪽지 (원래 글 인용 없음)
    function newMemoButtons(list) {
        clear(fix, el('p.small.muted', '쿨메신저 메시지관리함에서 원래 쪽지를 찾지 못해 [회신](원래 글 인용)으로 보내지 못했습니다. '
            + '받는 분을 누르면 쓴 내용과 붙인 파일 그대로 새 쪽지로 보냅니다.'), list.map(p => el('button.btn', {
            type: 'button', title: '원래 글 인용 없이, 쓴 내용과 붙인 파일 그대로 새 쪽지로 보냅니다',
            onclick: () => send(p),
        }, icon('mail'), `새 쪽지로 보내기 → ${p.name}${list.length > 1 ? ` (${p.dept})` : ''}`)));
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
        wait,
        // 12-23 선생님 "받는 사람 보다 제목이 더 눈에 띄어": 휴대폰 메일 쓰기처럼 이름표가 왼쪽에 줄 맞춰 선 두 줄.
        // 받는 사람은 옅은 파랑 알약, 제목은 상자 없이 조용한 줄 (모양은 messenger.css .mc-head)
        el('div.mc-head',
            el('div.mc-row.mc-to', el('span.mc-label', '받는 사람'), el('div.mc-tobox', chips, sug)),
            reply ? el('div.mc-row', el('span.mc-label', '제목'), el('span.mc-re', { title: `RE: ${reply.title}` }, `RE: ${reply.title}`))
                : el('label.mc-row', el('span.mc-label', '제목'), title)),
        ask, quick, text, files, all,
        el('div.mc-foot',
            el('button.btn.small', { type: 'button', title: '업무 폴더 추천 파일이나 PC 의 파일을 첨부합니다 (끌어 놓아도 됩니다)', onclick: () => picker.click() }, icon('clip'), '파일 첨부'),
            picker, status, go),
        fix].filter(Boolean));
    setView(draft, refresh);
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

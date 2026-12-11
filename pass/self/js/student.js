// 학기 자기 평가서 — 학생 페이지. 주소 …/self/#f=서식번호 (선생님 페이지의 링크·QR)
// ① 개인 QR(반·번호가 들어 있음) → '○반 ○번 맞나요?' → ② 첫 영역 고르기 → 네 칸 → 두 번째 영역 → 네 칸 → 소감(선생님 12-09 예시 차례).
// 칸마다 [저장하고 다음](또는 [빈칸으로 넘기기])을 눌러야 다음으로 가고, 누를 때마다 클라우드에 저장돼 새로고침·화면 꺼짐에도 이어 씀.
// 붙여넣기·끌어 놓기는 막고, 여러 단어가 한꺼번에 들어오면 경고하고 그 칸은 저장하지 않는다(선생님 12-09).
import { h, clear, toast, ask, popup } from './ui.js';
import { ITEMS, FEEL, FEEL_KEY, STEPS, MAX_LEN, stepKey, parseHash, clsLabel, areaChoices, newMeter, meterInput, suspicious, parseHakbun, cleanName, cleanSecret, secretProblem, studentId } from './core.js';
import { getForm, getMine, saveMine } from './cloud.js';

const app = document.getElementById('app');
const { f: fid, k: qrKey } = parseHash(location.hash);
let sid = qrKey;   // 개인 QR 이면 주소의 열쇠, 공통 QR 이면 학번·이름·비밀 낱말로 만든 이름
const draftKey = (sid, k) => `td-self:draft:${fid}:${sid}:${k}`;
const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 저장 공간 없음 */ } },
    del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* 없음 */ } },
};

// 복사·잘라내기·오른쪽 클릭은 페이지 전체에서 막음(글을 밖으로 옮기지 않게)
for (const ev of ['copy', 'cut', 'contextmenu', 'dragstart']) document.addEventListener(ev, (e) => e.preventDefault());

function msg(title, text) {
    clear(app);
    app.append(h('div', { class: 'card', style: { marginTop: '12vh', textAlign: 'center' } }, h('h1', { style: { fontSize: '22px' } }, title), h('p', { class: 'muted', style: { marginTop: '6px' } }, text)));
}

async function start() {
    if (!fid) return msg('자기 평가서', '선생님이 보여 준 QR 을 찍어서 들어와 주세요.');
    msg('불러오는 중…', '');
    let form, mine = null;
    try { [form, mine] = await Promise.all([getForm(fid), qrKey ? getMine(fid, qrKey) : null]); } catch (e) {
        return msg('들어가지 못했어요', e.kind === 'notfound' ? 'QR 이 맞는지 선생님께 확인해 주세요.' : e.message);
    }
    document.title = form.title || '자기 평가서';
    if (!qrKey) return who(form);   // 공통 QR: 학번·이름 쓰기
    if (!mine) return msg('들어가지 못했어요', 'QR 이 맞지 않아요. 선생님께 말해 주세요.');
    if (form.status !== 'open') {
        if ((mine.st || 0) > 0) return writing(form, sid, mine, true);
        return msg(form.title || '자기 평가서', '지금은 받지 않아요(마감). 선생님께 여쭤 주세요.');
    }
    if ((mine.st || 0) > 0 || mine.ar1) writing(form, sid, mine, false);
    else confirmMe(form, mine);
}

// ① 공통 QR: 학번·이름·비밀 낱말 → '○학년 ○반 ○번 ○○○ 맞나요?' → 같은 셋이면 이어 쓰기.
// 비밀 낱말은 친구가 학번·이름만으로 내 글을 보거나 고치지 못하게 함(보안 점검 12-11). 클라우드에는 낱말이 아니라 섞은 이름만 감.
function who(form) {
    clear(app);
    const hb = h('input', { class: 'txt big-in', type: 'text', inputmode: 'numeric', maxlength: 5, autocomplete: 'off', placeholder: '예) 10315', 'aria-label': '학번' });
    const nm = h('input', { class: 'txt big-in', type: 'text', maxlength: 20, autocomplete: 'off', placeholder: '이름', 'aria-label': '이름' });
    const sc = h('input', { class: 'txt big-in', type: 'password', maxlength: 40, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '나만 아는 낱말 6글자 이상', 'aria-label': '비밀 낱말' });
    const see = h('button', { class: 'btn sm', type: 'button', style: { marginTop: '6px' } }, '보이기');
    see.addEventListener('click', () => { const on = sc.type === 'password'; sc.type = on ? 'text' : 'password'; see.textContent = on ? '가리기' : '보이기'; });
    const err = h('p', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn primary big', type: 'button', style: { width: '100%', marginTop: '14px' } }, '시작하기');
    go.addEventListener('click', async () => {
        err.textContent = '';
        const p = parseHakbun(hb.value);
        const name = cleanName(nm.value);
        if (!p) { err.textContent = '학번 다섯 자리를 써 주세요(예: 1학년 3반 15번 → 10315).'; return; }
        if (!(form.classes || []).includes(p.cls)) { err.textContent = `${clsLabel(p.cls)}은 이번 자기 평가서 대상이 아니에요. 학번을 확인해 주세요.`; return; }
        if (!name) { err.textContent = '이름을 써 주세요.'; return; }
        const bad = secretProblem(sc.value, hb.value, name);
        if (bad) { err.textContent = bad; sc.focus(); return; }
        if (!(await ask('이 학생이 맞나요?', `${clsLabel(p.cls)} ${p.no}번 ${name}`, '네, 맞아요'))) return;
        go.disabled = true; go.textContent = '들어가는 중…';
        try {
            sid = await studentId(fid, hb.value.replace(/\D/g, ''), name, sc.value);
            let mine = await getMine(fid, sid);
            // 처음이면 한 번 더 물음: 전에 썼는데 낱말을 틀렸을 수도 있어서
            if (!mine && form.status === 'open' && !(await ask('처음 시작하나요?',
                `전에 쓴 적이 있다면 비밀 낱말이 달라요. 처음이라면 비밀 낱말 「${cleanSecret(sc.value)}」을 꼭 기억해 두세요. 다시 들어올 때 이 낱말이 있어야 이어서 써요.`, '처음 시작하기'))) {
                go.disabled = false; go.textContent = '시작하기'; sc.focus(); return;
            }
            if (form.status !== 'open') {
                if (mine && (mine.st || 0) > 0) return writing(form, sid, mine, true);
                return msg(form.title || '자기 평가서', '지금은 받지 않아요(마감). 선생님께 여쭤 주세요.');
            }
            if (!mine) {
                mine = { cls: p.cls, no: p.no, name, ar1: '', ar2: '', a: {}, tm: {}, st: 0, pc: 0, fin: false, v: 2 };
                await saveMine(fid, sid, mine, true);
            } else toast('앞에서 쓰던 것을 이어서 써요.');
            writing(form, sid, mine, false);
        } catch (e) { err.textContent = e.message; go.disabled = false; go.textContent = '시작하기'; }
    });
    app.append(
        h('div', { class: 'head' }, h('h1', null, form.title || '자기 평가서'),
            h('p', null, '한 학기 수업을 돌아보며 물리·화학·생명·지구 가운데 두 영역을 골라 써요. 생활기록부를 쓸 때 참고해요.')),
        h('div', { class: 'card' },
            h('span', { class: 'lbl' }, '학번'), hb,
            h('span', { class: 'lbl', style: { marginTop: '12px' } }, '이름'), nm,
            h('span', { class: 'lbl', style: { marginTop: '12px' } }, '비밀 낱말'), sc, see, err, go,
            h('p', { class: 'muted small', style: { marginTop: '8px' } }, '처음 들어올 때 비밀 낱말을 정해요. 쓰다가 나가도 같은 학번·이름·비밀 낱말로 다시 들어오면 이어서 써요. 낱말을 잊으면 처음부터 다시 써야 하니 꼭 기억하고, 친구에게 알려 주지 마세요.')),
        h('div', { class: 'card small muted' },
            h('b', null, '이렇게 써요 '), '영역 하나 고르기 → 새로 알게 된 내용 → 발전시킨 나의 능력 → 협업 경험 → 의미 있었던 경험 → 두 번째 영역 고르기 → 같은 네 칸 → 한 학기 수업 소감 → 전체 확인',
            h('br'), '칸마다 [저장하고 다음]을 눌러야 넘어가요. 쓸 말이 없으면 [빈칸으로 넘기기]. 붙여넣기는 할 수 없어요.'));
    hb.focus();
}

// ① 나 맞나요? (반·번호는 선생님이 QR 에 넣어 둠 — 학생은 확인만)
function confirmMe(form, mine) {
    clear(app);
    const yes = h('button', { class: 'btn primary big', type: 'button', style: { width: '100%', marginTop: '14px' } }, '네, 맞아요. 시작');
    const no = h('button', { class: 'btn', type: 'button', style: { width: '100%', marginTop: '8px' } }, '아니요, 제가 아니에요');
    yes.addEventListener('click', () => writing(form, sid, mine, false));
    no.addEventListener('click', () => msg('선생님께 말해 주세요', '다른 사람의 QR 이에요. 내 QR 을 선생님께 다시 받아 주세요.'));
    app.append(
        h('div', { class: 'head' }, h('h1', null, form.title || '자기 평가서'),
            h('p', null, '한 학기 수업을 돌아보며 물리·화학·생명·지구 가운데 두 영역을 골라 써요. 생활기록부를 쓸 때 참고해요.')),
        h('div', { class: 'card', style: { textAlign: 'center' } },
            h('p', { class: 'muted' }, '이 QR 은'),
            h('p', { style: { fontSize: '28px', fontWeight: 800, margin: '4px 0' } }, `${clsLabel(mine.cls)} ${mine.no}번`),
            h('p', { class: 'muted' }, '학생의 것이에요. 맞나요?'), yes, no),
        h('div', { class: 'card small muted' },
            h('b', null, '이렇게 써요 '), '영역 하나 고르기 → 새로 알게 된 내용 → 발전시킨 나의 능력 → 협업 경험 → 의미 있었던 경험 → 두 번째 영역 고르기 → 같은 네 칸 → 한 학기 수업 소감 → 전체 확인',
            h('br'), '칸마다 [저장하고 다음]을 눌러야 넘어가요. 쓸 말이 없으면 [빈칸으로 넘기기]. 붙여넣기는 할 수 없어요. 내 QR 은 다른 사람에게 보여 주지 마세요.'));
}

// 글 칸 하나(붙여넣기 막기·단어 단위 검사·이 기기 임시 저장). → {el, ta, value(), check()}
function textBox(dk, startText, label, hint, onWarn) {
    const ta = h('textarea', { maxlength: MAX_LEN, autocomplete: 'off', spellcheck: 'false', 'aria-label': label, placeholder: '여기에 직접 써 주세요.' });
    ta.value = startText;
    const cnt = h('span', { class: 'cnt' });
    const warn = h('div', { class: 'warnbox', hidden: true });
    let meter = newMeter();
    let prev = ta.value;
    const upd = () => { cnt.textContent = `${ta.value.length}/${MAX_LEN}자`; };
    upd();
    const blocked = (why) => { meter.bad += 1; toast(why, true); };
    ta.addEventListener('paste', (e) => { e.preventDefault(); blocked('붙여넣기는 할 수 없어요. 직접 써 주세요.'); });
    ta.addEventListener('drop', (e) => { e.preventDefault(); blocked('끌어 놓기는 할 수 없어요. 직접 써 주세요.'); });
    ta.addEventListener('beforeinput', (e) => {
        if (/^insertFrom(Paste|Drop|PasteAsQuotation|YankRing)/.test(e.inputType)) { e.preventDefault(); blocked('붙여넣기는 할 수 없어요. 직접 써 주세요.'); }
    });
    ta.addEventListener('input', (e) => {
        if (meterInput(meter, Date.now(), prev, ta.value, e.inputType)) {
            warn.hidden = false;
            warn.textContent = '⚠ 여러 단어가 한꺼번에 들어왔어요. 붙여넣은 글은 저장되지 않아요 — 한 단어씩 직접 써 주세요.';
        }
        prev = ta.value;
        ls.set(dk, ta.value);
        upd();
    });
    return {
        ta, cnt, warn,
        secs: () => Math.round(meter.ms / 1000),
        // 저장해도 되면 '' — 아니면 칸을 되돌리고 까닭을 보여 줌(막힌 횟수 반환)
        check(resetTo) {
            const why = suspicious(meter);
            if (!why) return 0;
            const bad = meter.bad;
            ta.value = resetTo; prev = ta.value; ls.del(dk); upd();
            meter = newMeter();
            warn.hidden = false;
            warn.textContent = `⚠ 저장하지 않았어요: ${why} 이 칸은 지웠어요. 직접 다시 써 주세요.`;
            toast('붙여넣은 글은 저장할 수 없어요.', true);
            if (onWarn) onWarn(bad);
            ta.focus();
            return bad || 1;
        },
    };
}

// ② 단계마다 쓰고 저장
function writing(form, sid, mine, readOnly) {
    const data = { cls: mine.cls, no: mine.no, ...(mine.name ? { name: mine.name } : {}), ...(mine.v ? { v: mine.v } : {}), ar1: mine.ar1 || '', ar2: mine.ar2 || '', a: { ...(mine.a || {}) }, tm: { ...(mine.tm || {}) }, st: mine.st || 0, pc: mine.pc || 0, fin: !!mine.fin };
    const label = (s) => (s.t === 'item' ? `${data[`ar${s.i}`]} · ${s.it.name}` : s.t === 'feel' ? FEEL.name : `${s.i === 1 ? '첫' : '두'} 번째 영역`);

    async function store(change, failMsg) {
        const keep = JSON.stringify(data);
        change();
        data.fin = data.st >= STEPS.length;
        try { await saveMine(fid, sid, data, false); return true; } catch (e) {
            Object.assign(data, JSON.parse(keep));
            toast(`${failMsg || '저장하지 못했어요.'} ${e.message}`, true);
            return false;
        }
    }
    const notePaste = (bad) => { data.pc += bad; saveMine(fid, sid, data, false).catch(() => {}); };   // 막힌 횟수만 선생님께

    function render() {
        clear(app);
        const st = Math.min(data.st, STEPS.length);
        app.append(h('div', { class: 'head' }, h('h1', null, form.title || '자기 평가서'),
            h('p', null, `${clsLabel(data.cls)} ${data.no}번${data.name ? ` ${data.name}` : ''}${data.ar1 ? ` · ${[data.ar1, data.ar2].filter(Boolean).join('·')}` : ''}`)));
        app.append(h('div', { class: 'prog' }, h('span', null, `${st}/${STEPS.length}단계`), h('div', { class: 'bar' }, h('i', { style: { width: `${(st / STEPS.length) * 100}%` } }))));
        if (readOnly || data.fin) { review(); return; }
        app.append(stepCard(STEPS[st]));
        // 지난 단계(저장한 것) — 최근 것이 위
        const past = STEPS.slice(0, st).filter((s) => s.t !== 'area');
        if (past.length) {
            app.append(h('h2', { class: 'area-t' }, '저장한 칸'));
            for (const s of past.reverse()) {
                const k = stepKey(s);
                const txt = data.a[k] || '';
                const fix = !readOnly && h('button', { class: 'btn sm', type: 'button', onClick: () => fixPop(s) }, '고치기');
                app.append(h('div', { class: 'cell' },
                    h('div', { class: 'cell-h' }, h('b', null, label(s)), h('span', { class: `st ${txt ? 'ok' : 'lk'}` }, txt ? '✓ 저장됨' : '빈칸으로 넘김'), fix || null),
                    txt ? h('p', { class: 'saved' }, txt) : null));
            }
        }
        const ta = app.querySelector('.now textarea');
        if (ta) ta.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // 다 쓴 뒤(또는 마감 뒤): 전체 내용을 쓴 차례대로 한눈에 확인하고, 칸마다 [고치기]
    function review() {
        app.append(readOnly
            ? h('div', { class: 'card' }, h('b', null, '마감됐어요. '), '아래는 저장한 글이에요(고칠 수 없어요).')
            : h('div', { class: 'card done' }, h('b', null, '다 냈어요. 수고했어요! '), '아래에서 쓴 내용 전체를 확인하세요. 고칠 칸은 [고치기]를 누르면 돼요. 마지막에 저장한 글이 선생님께 가요.'));
        app.append(h('h2', { class: 'area-t' }, '전체 내용 확인'));
        const cell = (s) => {
            const k = stepKey(s);
            const txt = data.a[k] || '';
            const fix = !readOnly && h('button', { class: 'btn sm', type: 'button', onClick: () => fixPop(s) }, '고치기');
            return h('div', { class: 'cell' },
                h('div', { class: 'cell-h' }, h('b', null, s.t === 'feel' ? FEEL.name : s.it.name), h('span', { class: `st ${txt ? 'ok' : 'lk'}` }, txt ? '' : '빈칸'), fix || null),
                txt ? h('p', { class: 'saved' }, txt) : null);
        };
        for (const i of [1, 2]) {
            app.append(h('h2', { class: 'area-t' }, `${i}. ${data[`ar${i}`] || '(안 고름)'}`));
            for (const s of STEPS.filter((x) => x.t === 'item' && x.i === i)) app.append(cell(s));
        }
        app.append(h('div', { style: { height: '10px' } }), cell(STEPS[STEPS.length - 1]));
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function stepCard(s) {
        if (s.t === 'area') {
            const box = h('div', { class: 'chips', style: { marginTop: '8px' } });
            let pickA = '';
            const go = h('button', { class: 'btn primary', type: 'button', disabled: true }, '이 영역으로 쓰기');
            const draw = () => {
                clear(box).append(...areaChoices(data, s.i).map((a) => h('button', { type: 'button', class: `chip big${a === pickA ? ' on' : ''}`, onClick: () => { pickA = a; go.disabled = false; draw(); } }, a)));
            };
            draw();
            go.addEventListener('click', async () => {
                if (!(await ask(`${pickA}(으)로 쓸까요?`, '고른 영역은 바꿀 수 없어요.', '네, 쓸게요'))) return;
                go.disabled = true;
                if (await store(() => { data[`ar${s.i}`] = pickA; data.st += 1; })) render(); else go.disabled = false;
            });
            return h('div', { class: 'cell now' },
                h('div', { class: 'cell-h' }, h('b', null, `${s.i === 1 ? '첫' : '두'} 번째 영역 고르기`), h('span', { class: 'st' }, s.i === 1 ? '네 개 가운데 하나' : '남은 셋 가운데 하나')),
                h('p', { class: 'hint' }, '한 학기 동안 배운 영역 가운데 쓸 말이 많은 것을 골라요.'), box,
                h('div', { class: 'cell-f' }, h('span', { class: 'cnt' }), go));
        }
        const k = stepKey(s);
        const name = s.t === 'feel' ? FEEL.name : s.it.name;
        const hint = s.t === 'feel' ? FEEL.hint : s.it.hint;
        const dk = draftKey(sid, k);
        const tb = textBox(dk, ls.get(dk) ?? (data.a[k] || ''), label(s), hint, notePaste);
        const next = h('button', { class: 'btn primary', type: 'button' }, s.t === 'feel' ? '저장하고 끝내기' : '저장하고 다음');
        const skip = h('button', { class: 'btn', type: 'button' }, '빈칸으로 넘기기');
        const finish = async (text) => {
            next.disabled = skip.disabled = true;
            const ok = await store(() => {
                if (text) data.a[k] = text; else delete data.a[k];
                data.tm[k] = (data.tm[k] || 0) + tb.secs();
                data.st += 1;
            });
            if (!ok) { next.disabled = skip.disabled = false; return; }
            ls.del(dk);
            toast(data.fin ? '모두 냈어요. 수고했어요!' : text ? '저장했어요.' : '빈칸으로 넘겼어요.');
            render();
        };
        next.addEventListener('click', () => {
            const text = tb.ta.value.trim();
            if (!text) { toast('글이 비어 있어요. 쓸 말이 없으면 [빈칸으로 넘기기]를 눌러 주세요.', true); return; }
            if (tb.check('')) return;
            finish(text);
        });
        skip.addEventListener('click', async () => {
            if (tb.ta.value.trim() && !(await ask('쓴 글을 지우고 넘길까요?', '이 칸은 빈칸으로 저장돼요.', '지우고 넘기기', true))) return;
            finish('');
        });
        const area = s.t === 'item' ? h('span', { class: 'pill open', style: { marginRight: '6px' } }, data[`ar${s.i}`]) : null;
        return h('div', { class: 'cell now' },
            h('div', { class: 'cell-h' }, area, h('b', null, name)),
            h('p', { class: 'hint' }, hint), tb.ta, tb.warn,
            h('div', { class: 'cell-f' }, tb.cnt, skip, next));
    }

    // 저장한 칸 고치기(팝업)
    function fixPop(s) {
        const k = stepKey(s);
        const dk = draftKey(sid, `fix-${k}`);
        const tb = textBox(dk, data.a[k] || '', label(s), s.t === 'feel' ? FEEL.hint : s.it.hint, notePaste);
        tb.ta.style.width = '100%'; tb.ta.style.minHeight = '180px';
        const save = h('button', { class: 'btn primary', type: 'button' }, '저장');
        const p = popup({ title: `고치기 — ${label(s)}`, body: h('div', { class: 'cell', style: { border: 0, padding: 0 } }, tb.ta, tb.warn, h('div', { class: 'cell-f' }, tb.cnt)), foot: [save], onClose: () => ls.del(dk) });
        save.addEventListener('click', async () => {
            const text = tb.ta.value.trim();
            if (tb.check(data.a[k] || '')) return;
            save.disabled = true;
            if (await store(() => { if (text) data.a[k] = text; else delete data.a[k]; data.tm[k] = (data.tm[k] || 0) + tb.secs(); })) { p.close(); toast('고쳤어요.'); render(); } else save.disabled = false;
        });
        tb.ta.focus();
    }

    render();
}

window.addEventListener('hashchange', () => location.reload());
start();

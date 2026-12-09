// 학기 자기 평가서 — 선생님 페이지(모아 보기·분석). 데스크 '평가 클라우드'와 같은 이메일 계정으로 로그인.
// 학생은 개인 QR(반·번호가 정해진 자리 열쇠)로 들어옴 — 선생님이 명렬로 자리를 만들고 쪽지를 인쇄.
// 이름은 클라우드에 없음: [명렬]에 붙여 넣은 '학번 이름'이 이 브라우저에만 저장돼 반·번호와 맞춰진다.
import { h, clear, toast, ask, popup } from './ui.js';
import { AREAS, ITEMS, FEEL, FEEL_KEY, STEPS, key, clsLabel, clsSort, latest, parseRoster, CSV_HEAD, rows, toCsv, fmtTime, filledCount, studentHash, seatsToMake } from './core.js';
import { teacherClient, teacherSaved, teacherLogin, teacherLogout, teacherApi, rulesMark } from './cloud.js';

const app = document.getElementById('app');
const ROSTER_KEY = 'td-self:roster:v1';
const LAST_KEY = 'td-self:last-form';
const studentUrl = (fid, k) => new URL(`./${studentHash(fid, k)}`, location.href).href;
let api = null;
let roster = {};
try { roster = JSON.parse(localStorage.getItem(ROSTER_KEY) || '{}'); } catch (e) { roster = {}; }
const nameOf = (s) => s.name || roster[`${s.cls}|${s.no}`] || '';
// 확인이 필요한 학생: 명렬 이름과 다름, 같은 반·번호에 이름이 둘 이상
const rosterDiff = (s) => { const r = roster[`${s.cls}|${s.no}`]; return s.name && r && r.replace(/\s+/g, '') !== s.name ? r : ''; };
const needsCheck = (s) => !!rosterDiff(s) || (s.dup || 0) > 1;
const commonUrl = (fid) => new URL(`./#f=${fid}`, location.href).href;

function login(errText) {
    clear(app);
    const email = h('input', { class: 'txt', type: 'email', autocomplete: 'username', placeholder: '이메일' });
    const pw = h('input', { class: 'txt', type: 'password', autocomplete: 'current-password', placeholder: '비밀번호' });
    const saved = teacherSaved();
    if (saved && saved.email) email.value = saved.email;
    const err = h('p', { class: 'err', role: 'alert' }, errText || '');
    const go = h('button', { class: 'btn primary', type: 'submit', style: { width: '100%', marginTop: '10px' } }, '로그인');
    const make = h('button', { class: 'btn sm', type: 'button' }, '처음이면 계정 만들기');
    const run = async (create) => {
        err.textContent = '';
        if (create && !(await ask('새 계정을 만들까요?', '데스크 ⚙ 설정 → 평가 클라우드에 연결한 계정이 이미 있으면 그 계정으로 로그인하세요. 새 계정을 만들면 규칙을 이 계정으로 다시 게시해야 하고, 데스크 수행평가 클라우드도 같은 계정으로 다시 연결해야 해요.', '만들기', true))) return;
        go.disabled = true;
        try { await teacherLogin(email.value.trim(), pw.value, create); main(); } catch (e) { err.textContent = e.message; go.disabled = false; }
    };
    const form = h('form', { autocomplete: 'on' }, h('span', { class: 'lbl' }, '선생님 로그인'), email, pw, err, go);
    form.addEventListener('submit', (e) => { e.preventDefault(); run(false); });
    make.addEventListener('click', () => run(true));
    app.append(h('div', { class: 'card login' }, h('h1', { style: { fontSize: '20px', marginBottom: '4px' } }, '자기 평가서 모아 보기'),
        h('p', { class: 'muted small', style: { marginBottom: '10px' } }, '업무 데스크 ⚙ 설정 → 📝 평가 클라우드에 연결한 이메일·비밀번호로 들어와요.'),
        form, h('div', { class: 'row', style: { marginTop: '10px' } }, make)));
}

// 합친 규칙(desk/evalcloud.rules 를 Pages 가 rules.txt 로 올림) — 데스크 ⚙ 설정 [규칙 복사]와 똑같은 글
async function loadRules() {
    try { return await (await fetch('./rules.txt', { cache: 'no-store' })).text(); } catch (e) { return ''; }
}

async function rulesHelp(text) {
    const copy = h('button', { class: 'btn primary', type: 'button' }, '📋 규칙 복사');
    copy.addEventListener('click', async () => {
        if (!text.includes('__TEACHER_UID__')) { toast('규칙 파일을 불러오지 못했어요. 새로고침해 주세요.', true); return; }
        await navigator.clipboard.writeText(text.replace('__TEACHER_UID__', api.uid()));
        toast('복사했어요. 콘솔 규칙 칸에 전부 바꿔 붙여 넣고 [게시]를 누르세요.');
    });
    clear(app);
    app.append(h('div', { class: 'card login', style: { maxWidth: '640px' } },
        h('h1', { style: { fontSize: '20px' } }, '한 번만: Firebase 규칙 새로 게시'),
        h('p', { style: { margin: '8px 0' } }, '게시된 규칙이 예전 것이라 자기 평가서를 받을 자리가 아직 없어요. 두 단계면 끝나요.'),
        h('ol', null,
            h('li', null, '아래 [📋 규칙 복사]를 누릅니다(선생님 계정 번호가 들어가 있어요).'),
            h('li', null, h('a', { href: 'https://console.firebase.google.com/project/td-eval-90696/firestore/databases/-default-/rules', target: '_blank', rel: 'noopener' }, 'Firebase 규칙 화면'),
                ' 을 열어 규칙 칸을 전부 지우고 붙여 넣은 뒤 [게시].')),
        h('p', { class: 'muted small' }, '규칙은 하나로 합쳐져 있어요. 수행평가·수강신청·자기 평가서·전자칠판이 모두 들어 있고, 업무 데스크 ⚙ 설정 → 평가 클라우드의 [규칙 복사]와 똑같은 규칙이라 어디서 한 번만 게시하면 돼요.'),
        h('div', { class: 'row', style: { marginTop: '10px' } }, copy, h('button', { class: 'btn', type: 'button', onClick: main }, '게시했어요 — 다시 확인'))));
}

async function main() {
    if (!teacherSaved()) return login();
    api = teacherApi(teacherClient());
    clear(app).append(h('p', { class: 'muted', style: { padding: '20px' } }, '불러오는 중…'));
    try {
        const rules = await loadRules();
        if (!(await api.rulesOk(rulesMark(rules)))) return rulesHelp(rules);
        const forms = (await api.listForms()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const last = localStorage.getItem(LAST_KEY);
        const cur = forms.find((f) => f.id === last) || forms[0] || null;
        board(forms, cur);
    } catch (e) {
        if (e.kind === 'auth') { teacherLogout(); return login('로그인이 끝났어요. 다시 들어와 주세요.'); }
        clear(app).append(h('div', { class: 'card' }, `불러오지 못했어요: ${e.message} `, h('button', { class: 'btn sm', type: 'button', onClick: main }, '다시')));
    }
}

function newFormPop(onDone) {
    const y = new Date().getFullYear();
    const sem = new Date().getMonth() >= 7 ? 2 : 1;
    const title = h('input', { class: 'txt', style: { width: '100%' }, value: `${y}학년도 ${sem}학기 통합과학 자기 평가서` });
    const grade = h('input', { class: 'num', type: 'number', min: 1, max: 3, value: 1, style: { width: '72px', fontSize: '17px', height: '40px' } });
    const on = new Set();
    const box = h('div', { class: 'chips' });
    const draw = () => clear(box).append(...Array.from({ length: 15 }, (_, i) => i + 1).map((n) => h('button', { type: 'button', class: `chip${on.has(n) ? ' on' : ''}`, onClick: () => { on.has(n) ? on.delete(n) : on.add(n); draw(); } }, `${n}반`)));
    draw();
    const ok = h('button', { class: 'btn primary', type: 'button' }, '만들고 열기');
    const p = popup({ title: '새 자기 평가서', body: h('div', null,
        h('span', { class: 'lbl' }, '제목(학생 화면 맨 위)'), title,
        h('div', { class: 'row', style: { marginTop: '12px' } }, h('span', { class: 'lbl', style: { margin: 0 } }, '학년'), grade),
        h('span', { class: 'lbl', style: { marginTop: '12px' } }, '받을 반(여러 개 고르기)'), box,
        h('p', { class: 'muted small', style: { marginTop: '10px' } }, '[📱 학생 QR(공통)]을 교실 화면에 띄우면 학생이 찍고 학번·이름을 써요. [👥 명렬]을 넣으면 학번·이름이 틀린 학생과 안 한 학생이 보여요.')), foot: [ok] });
    ok.addEventListener('click', async () => {
        if (!on.size) { toast('반을 하나 이상 골라 주세요.', true); return; }
        ok.disabled = true;
        try {
            const fid = await api.createForm({ title: title.value.trim() || '자기 평가서', classes: [...on].sort((a, b) => a - b).map((n) => `${Number(grade.value) || 1}-${n}`), status: 'open', common: true });
            localStorage.setItem(LAST_KEY, fid);
            p.close(); toast('만들었어요. [📱 학생 QR(공통)]을 띄워 주세요.'); onDone();
        } catch (e) { ok.disabled = false; toast(e.message, true); }
    });
}

function rosterPop(onDone) {
    const ta = h('textarea', { class: 'roster', placeholder: '나이스·엑셀에서 복사해 붙여 넣기\n10301 김가온\n10302 이하늘\n또는  1-3  15  김가온' });
    ta.value = Object.entries(roster).map(([k, n]) => { const [c, no] = k.split('|'); return `${c}\t${no}\t${n}`; }).join('\n');
    const ok = h('button', { class: 'btn primary', type: 'button' }, '저장');
    const p = popup({ title: '명렬(이 브라우저에만 저장)', body: h('div', null,
        h('p', { class: 'muted small', style: { marginBottom: '6px' } }, '한 줄에 한 명: 학번 이름(10315 김가온) 또는 반 번호 이름(1-3 15 김가온). 이름은 인터넷에 올라가지 않아요.'), ta), foot: [
        h('button', { class: 'btn danger', type: 'button', onClick: () => { ta.value = ''; } }, '비우기'), ok] });
    ok.addEventListener('click', () => {
        roster = parseRoster(ta.value);
        localStorage.setItem(ROSTER_KEY, JSON.stringify(roster));
        p.close(); toast(`명렬 ${Object.keys(roster).length}명을 저장했어요.`); onDone();
    });
}

async function loadQr() {
    if (window.qrcode) return true;
    try {
        await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
        return true;
    } catch (e) { return false; }
}
function qrSrc(text, cell = 6) { const qr = window.qrcode(0, 'M'); qr.addData(text, 'Byte'); qr.make(); return qr.createDataURL(cell, 2); }

// 학생 한 명 QR 크게(쪽지를 잃어버렸을 때)
async function qrPop(form, s) {
    const url = studentUrl(form.id, s.id);
    const img = h('img', { class: 'qr', alt: 'QR' });
    popup({ title: `${clsLabel(s.cls)} ${s.no}번 ${nameOf(s)} QR`.replace(/\s+QR$/, ' QR'), body: h('div', null, img,
        h('p', { class: 'muted small', style: { textAlign: 'center' } }, '이 학생만 찍게 해 주세요. 주소를 쪽지로 보내도 돼요.'), h('div', { class: 'linkbox' }, url)),
    foot: [h('button', { class: 'btn primary', type: 'button', onClick: async () => { await navigator.clipboard.writeText(url); toast('주소를 복사했어요.'); } }, '주소 복사')] });
    if (await loadQr()) img.src = qrSrc(url, 8); else img.remove();
}

// 공통 QR 크게(교실 화면에 띄우기) — 학생은 찍고 학번·이름을 씀
async function commonPop(form) {
    if (!form.common) {
        if (!(await ask('공통 QR 로 받을까요?', '학생이 QR 하나를 찍고 학번·이름을 직접 써요. 학생 이름이 클라우드에 저장돼요. 개인 QR 쪽지도 그대로 쓸 수 있어요.', '공통 QR 켜기'))) return;
        try { await api.setForm(form.id, { common: true }); form.common = true; } catch (e) { toast(e.message, true); return; }
    }
    const url = commonUrl(form.id);
    const img = h('img', { class: 'qr', alt: '학생 QR', style: { width: 'min(460px, 70vh)' } });
    popup({ wide: true, title: `학생 QR — ${form.title || ''}`, body: h('div', { style: { textAlign: 'center' } }, img,
        h('p', { style: { fontSize: '20px', fontWeight: 700 } }, '카메라로 찍고 학번·이름을 써요'),
        h('div', { class: 'linkbox', style: { marginTop: '8px' } }, url)),
    foot: [h('button', { class: 'btn primary', type: 'button', onClick: async () => { await navigator.clipboard.writeText(url); toast('주소를 복사했어요.'); } }, '주소 복사')] });
    if (await loadQr()) img.src = qrSrc(url, 10); else img.remove();
}

// 개인 QR 쪽지 인쇄(선택): 명렬에 있고 자리가 없는 학생은 먼저 자리를 만든 뒤, 고른 반(없으면 모든 반) 쪽지를 A4 에 4×6 장
async function printSlips(form, list, fCls, reload) {
    const have = new Set(list.map((s) => `${s.cls}|${s.no}`));
    const make = seatsToMake(roster, form.classes, have).filter((s) => !fCls || s.cls === fCls);
    if (!Object.keys(roster).some((k) => (form.classes || []).includes(k.split('|')[0]))) {
        toast('먼저 [👥 명렬]에 이 반 학생들의 학번·이름을 붙여 넣어 주세요.', true);
        return;
    }
    if (make.length) {
        if (!(await ask(`학생 ${make.length}명의 QR 을 만들까요?`, '명렬에 있는데 아직 QR 이 없는 학생이에요. 클라우드에는 반·번호만 올라가요.', '만들기'))) return;
        try { await api.createSeats(form.id, make); } catch (e) { toast(e.message, true); return; }
        list = latest(await api.listSubs(form.id));
        reload(list);
    }
    if (!(await loadQr())) { toast('QR 도구를 불러오지 못했어요. 인터넷을 확인해 주세요.', true); return; }
    const seats = list.filter((s) => !fCls || s.cls === fCls);
    const sheet = h('div', { id: 'print' }, seats.map((s) => h('div', { class: 'slip' },
        h('div', { class: 'slip-t' }, form.title || '자기 평가서'),
        h('div', { class: 'slip-n' }, `${clsLabel(s.cls)} ${s.no}번 ${nameOf(s)}`),
        h('img', { src: qrSrc(studentUrl(form.id, s.id), 4), alt: '' }),
        h('div', { class: 'slip-h' }, '카메라로 찍어 들어가요. 다른 사람에게 보여 주지 마세요.'))));
    document.body.append(sheet);
    document.body.classList.add('printing');
    const done = () => { sheet.remove(); document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 300);
}

function board(forms, cur) {
    clear(app);
    const top = h('div', { class: 'top' }, h('h1', null, '자기 평가서 모아 보기'));
    const sel = h('select', { class: 'txt', 'aria-label': '서식 고르기' }, forms.map((f) => h('option', { value: f.id, selected: cur && f.id === cur.id }, f.title || '(제목 없음)')));
    sel.addEventListener('change', () => { localStorage.setItem(LAST_KEY, sel.value); board(forms, forms.find((f) => f.id === sel.value)); });
    if (forms.length) top.append(sel);
    top.append(h('button', { class: 'btn sm', type: 'button', onClick: () => newFormPop(main) }, '+ 새로 만들기'),
        h('span', { class: 'sp' }),
        h('button', { class: 'btn sm', type: 'button', onClick: () => rosterPop(() => board(forms, cur)) }, `👥 명렬 ${Object.keys(roster).length}명`),
        h('button', { class: 'btn sm', type: 'button', onClick: () => { teacherLogout(); login(); } }, '로그아웃'));
    app.append(top);
    if (!cur) {
        app.append(h('div', { class: 'card' }, h('b', null, '아직 만든 자기 평가서가 없어요. '), '[+ 새로 만들기]로 제목과 반을 정하면 학생 주소·QR 이 나와요.'));
        return;
    }
    const body = h('div', null, h('p', { class: 'muted', style: { padding: '12px' } }, '학생 글을 불러오는 중…'));
    app.append(body);
    api.listSubs(cur.id).then((subs) => view(body, cur, latest(subs), forms)).catch((e) => { clear(body).append(h('div', { class: 'card' }, `불러오지 못했어요: ${e.message}`)); });
}

function view(body, form, list, forms) {
    let fCls = '';
    let fAr = '';
    const open = form.status === 'open';
    const tools = h('div', { class: 'card row' },
        h('b', { style: { fontSize: '17px' } }, form.title), h('span', { class: `pill ${open ? 'open' : 'closed'}` }, open ? '받는 중' : '마감'),
        h('span', { class: 'muted small' }, (form.classes || []).slice().sort(clsSort).map(clsLabel).join(', ')),
        h('span', { style: { flex: 1 } }),
        h('button', { class: 'btn sm primary', type: 'button', onClick: () => commonPop(form) }, '📱 학생 QR(공통)'),
        h('button', { class: 'btn sm', type: 'button', onClick: () => printSlips(form, list, fCls, (l) => { list = l; draw(); }) }, '🖨 개인 QR 쪽지'),
        h('button', { class: 'btn sm', type: 'button', onClick: () => byItemPop(list, fAr) }, '항목별로 읽기'),
        h('button', { class: 'btn sm', type: 'button', onClick: () => download(form, list, fCls, fAr) }, '⬇ 엑셀로 내려받기'),
        h('button', { class: 'btn sm', type: 'button', onClick: async () => {
            if (!(await ask(open ? '마감할까요?' : '다시 열까요?', open ? '학생이 더는 쓰거나 고칠 수 없어요. 언제든 다시 열 수 있어요.' : '학생이 다시 쓰고 고칠 수 있어요.', open ? '마감' : '다시 열기'))) return;
            try { await api.setForm(form.id, { status: open ? 'closed' : 'open' }); form.status = open ? 'closed' : 'open'; view(body, form, list, forms); toast(open ? '마감했어요.' : '다시 열었어요.'); } catch (e) { toast(e.message, true); }
        } }, open ? '마감하기' : '다시 열기'),
        h('button', { class: 'btn sm', type: 'button', onClick: () => main() }, '↻ 새로고침'),
        h('button', { class: 'btn sm danger', type: 'button', onClick: async () => {
            if (!(await ask('이 자기 평가서를 지울까요?', `학생 글 ${list.length}개가 클라우드에서 모두 지워지고 되살릴 수 없어요. 먼저 [엑셀로 내려받기]를 해 두세요.`, '모두 지우기', true))) return;
            try { await api.deleteForm(form.id); localStorage.removeItem(LAST_KEY); toast('지웠어요.'); main(); } catch (e) { toast(e.message, true); }
        } }, '지우기'));
    const filt = h('div', { class: 'row', style: { marginTop: '10px' } });
    const stats = h('div', { class: 'stats', style: { margin: '8px 2px 0' } });
    const tbl = h('div', { class: 'tblwrap' });
    const draw = () => {
        const shown = list.filter((s) => (!fCls || s.cls === fCls) && (!fAr || s.ar1 === fAr || s.ar2 === fAr));
        const count = (pred) => list.filter(pred).length;
        clear(filt).append(
            h('div', { class: 'chips' }, h('button', { type: 'button', class: `chip${!fCls ? ' on' : ''}`, onClick: () => { fCls = ''; draw(); } }, '모든 반'),
                ...(form.classes || []).slice().sort(clsSort).map((c) => h('button', { type: 'button', class: `chip${fCls === c ? ' on' : ''}`, onClick: () => { fCls = c; draw(); } }, clsLabel(c), h('span', { class: 'n' }, count((s) => s.cls === c))))),
            h('span', { style: { width: '12px' } }),
            h('div', { class: 'chips' }, h('button', { type: 'button', class: `chip${!fAr ? ' on' : ''}`, onClick: () => { fAr = ''; draw(); } }, '모든 영역'),
                ...AREAS.map((a) => h('button', { type: 'button', class: `chip${fAr === a ? ' on' : ''}`, onClick: () => { fAr = a; draw(); } }, a, h('span', { class: 'n' }, count((s) => s.ar1 === a || s.ar2 === a))))));
        const inCls = (k) => !fCls || k.split('|')[0] === fCls;
        const rk = Object.keys(roster).filter((k) => (form.classes || []).includes(k.split('|')[0]) && inCls(k));
        const started = new Set(list.filter((s) => (s.st || 0) > 0).map((s) => `${s.cls}|${s.no}`));
        const missing = rk.filter((k) => !started.has(k));
        clear(stats).append(
            h('span', null, '들어옴 ', h('b', null, count((s) => !fCls || s.cls === fCls)), '명'),
            h('span', null, '시작 ', h('b', null, count((s) => (s.st || 0) > 0 && (!fCls || s.cls === fCls))), '명'),
            h('span', null, '다 냄 ', h('b', null, count((s) => s.fin && (!fCls || s.cls === fCls))), '명'),
            rk.length ? h('button', { class: 'btn sm', type: 'button', onClick: () => missingPop(form, list, missing) }, `시작 안 한 학생 ${missing.length}명`) : h('span', null, '[👥 명렬]을 넣으면 학번·이름이 틀린 학생과 안 한 학생이 보여요.'),
            count((s) => s.pc > 0) ? h('span', { class: 'pill warn' }, `붙여넣기 막힘 ${count((s) => s.pc > 0)}명`) : null,
            count(needsCheck) ? h('span', { class: 'pill warn' }, `학번·이름 확인 ${count(needsCheck)}명`) : null);
        const tb = h('tbody');
        shown.forEach((s, idx) => {
            const tr = h('tr', { class: 'click', onClick: () => studentPop(form, shown, idx, fAr) },
                h('td', null, clsLabel(s.cls)), h('td', null, s.no), h('td', null, nameOf(s) || h('span', { class: 'muted' }, '—'),
                    rosterDiff(s) ? h('span', { class: 'pill warn', style: { marginLeft: '4px' } }, `명렬: ${rosterDiff(s)}`) : null,
                    (s.dup || 0) > 1 ? h('span', { class: 'pill warn', style: { marginLeft: '4px' } }, `같은 번호 ${s.dup}명`) : null),
                h('td', null, [s.ar1, s.ar2].filter(Boolean).map((a) => h('span', { class: `pill ${a === fAr ? 'open' : 'closed'}`, style: { marginRight: '4px' } }, a))),
                h('td', null, s.fin ? h('span', { class: 'pill open' }, '다 냄') : (s.st || 0) === 0 ? h('span', { class: 'muted' }, '시작 전') : h('span', { class: 'muted' }, `${Math.min(s.st || 0, STEPS.length)}/${STEPS.length}단계`)),
                h('td', null, h('div', { class: 'peek' }, (s.a || {})[FEEL_KEY] || '')),
                h('td', { class: 'muted small' }, s.at ? fmtTime(s.at).slice(5) : ''),
                h('td', null, s.pc ? h('span', { class: 'pill warn' }, `막힘 ${s.pc}`) : ''));
            tb.append(tr);
        });
        clear(tbl).append(shown.length ? h('table', { class: 'list' }, h('thead', null, h('tr', null, ...['반', '번호', '이름', '영역', '진행', '소감', '마지막 저장', ''].map((x) => h('th', null, x)))), tb)
            : h('p', { class: 'muted', style: { padding: '16px' } }, list.length ? '고른 반·영역에 맞는 학생이 없어요.' : '아직 쓴 학생이 없어요. [📱 학생 QR(공통)]을 띄워 주세요.'));
    };
    draw();
    clear(body).append(tools, filt, stats, tbl);
}

function answerBlock(s, i, hi) {
    const ar = s[`ar${i}`];
    if (!ar) return h('div', { class: 'card ans muted' }, `${i === 1 ? '첫' : '두'} 번째 영역 아직 안 고름`);
    return h('div', { class: 'card ans', style: hi && hi === ar ? { borderColor: 'var(--acc)' } : null }, h('h3', null, `${i}. ${ar}`),
        h('dl', null, ITEMS.flatMap((it) => {
            const k = key(i, it.k);
            const t = (s.a || {})[k] || '';
            return [h('dt', null, it.name, s.tm && s.tm[k] ? h('span', { class: 'tm' }, `${Math.max(1, Math.round(s.tm[k] / 60))}분`) : null), h('dd', { class: t ? '' : 'muted' }, t || '(빈칸)')];
        })));
}
function studentText(s) {
    const out = [`${clsLabel(s.cls)} ${s.no}번 ${nameOf(s)}`.trim()];
    for (const i of [1, 2]) {
        if (!s[`ar${i}`]) continue;
        out.push('', `[${s[`ar${i}`]}]`, ...ITEMS.map((it) => `- ${it.name}: ${(s.a || {})[key(i, it.k)] || ''}`));
    }
    out.push('', `[${FEEL.name}] ${(s.a || {})[FEEL_KEY] || ''}`);
    return out.join('\n');
}
function studentPop(form, shown, idx, hi) {
    let i = idx;
    let p = null;
    const show = () => {
        const s = shown[i];
        const prev = h('button', { class: 'btn', type: 'button', disabled: i === 0, onClick: () => { i -= 1; p.close(); show(); } }, '← 앞 학생');
        const next = h('button', { class: 'btn', type: 'button', disabled: i >= shown.length - 1, onClick: () => { i += 1; p.close(); show(); } }, '다음 학생 →');
        const copy = h('button', { class: 'btn primary', type: 'button', onClick: async () => { await navigator.clipboard.writeText(studentText(s)); toast('글을 복사했어요(세특 쓸 때 붙여 넣기).'); } }, '글 복사');
        const meta = h('p', { class: 'muted small' }, `${s.fin ? '다 냄' : `${Math.min(s.st || 0, STEPS.length)}/${STEPS.length}단계 쓰는 중`} · 마지막 저장 ${s.at ? fmtTime(s.at) : '-'} · 쓴 칸 ${filledCount(s)}/9`,
            s.n > 1 ? ` · 같은 번호로 ${s.n}번 시작(마지막 것)` : '', s.pc ? ` · 붙여넣기 막힘 ${s.pc}번` : '');
        const qr = h('button', { class: 'btn', type: 'button', onClick: () => qrPop(form, s) }, '이 학생 QR');
        p = popup({ wide: true, title: `${clsLabel(s.cls)} ${s.no}번 ${nameOf(s)}`.trim(), body: h('div', null, meta,
            h('div', { class: 'two' }, answerBlock(s, 1, hi), answerBlock(s, 2, hi)),
            h('div', { class: 'card ans' }, h('h3', null, FEEL.name), h('dd', { class: (s.a || {})[FEEL_KEY] ? '' : 'muted', style: { margin: 0 } }, (s.a || {})[FEEL_KEY] || '(빈칸)'))),
        foot: [qr, prev, next, copy] });
    };
    show();
}
function byItemPop(list, ar0) {
    let ar = ar0 || AREAS.find((a) => list.some((s) => s.ar1 === a || s.ar2 === a)) || AREAS[0];
    let it = ITEMS[0].k;
    const head = h('div');
    const out = h('div', { class: 'byitem' });
    const draw = () => {
        clear(head).append(
            h('div', { class: 'chips' }, ...AREAS.map((a) => h('button', { type: 'button', class: `chip${a === ar && it !== 0 ? ' on' : ''}`, onClick: () => { ar = a; if (it === 0) it = ITEMS[0].k; draw(); } }, a))),
            h('div', { class: 'chips', style: { marginTop: '6px' } }, ...ITEMS.map((x) => h('button', { type: 'button', class: `chip${x.k === it ? ' on' : ''}`, onClick: () => { it = x.k; draw(); } }, x.name)),
                h('button', { type: 'button', class: `chip${it === 0 ? ' on' : ''}`, onClick: () => { it = 0; draw(); } }, FEEL.name)));
        const items = [];
        for (const s of list) {
            if (it === 0) { if ((s.a || {})[FEEL_KEY]) items.push([s, s.a[FEEL_KEY]]); continue; }
            const i = s.ar1 === ar ? 1 : s.ar2 === ar ? 2 : 0;
            const t = i && (s.a || {})[key(i, it)];
            if (t) items.push([s, t]);
        }
        clear(out).append(...(items.length ? items.map(([s, t]) => h('div', { class: 'one' }, h('div', { class: 'who' }, `${clsLabel(s.cls)} ${s.no}번 ${nameOf(s)}`), h('div', { class: 'tx' }, t)))
            : [h('p', { class: 'muted' }, '쓴 글이 없어요.')]));
    };
    draw();
    popup({ wide: true, title: '항목별로 읽기', body: h('div', null, head, h('div', { style: { marginTop: '10px' } }, out)) });
}
function missingPop(form, list, keys) {
    const byKey = new Map(list.map((s) => [`${s.cls}|${s.no}`, s]));
    const rowsEl = keys.sort((a, b) => { const [x, m] = a.split('|'); const [y, n] = b.split('|'); return clsSort(x, y) || m - n; }).map((k) => {
        const [c, no] = k.split('|');
        const s = byKey.get(k);
        return h('div', { class: 'row', style: { justifyContent: 'space-between', borderBottom: '1px solid var(--line)', padding: '4px 0' } },
            h('span', null, `${clsLabel(c)} ${no}번 ${roster[k]}`),
            s ? h('button', { class: 'btn sm', type: 'button', onClick: () => qrPop(form, s) }, 'QR 보기') : h('span', { class: 'muted small' }, form.common ? '' : 'QR 아직 없음'));
    });
    popup({ title: `시작 안 한 학생 ${keys.length}명`, body: keys.length ? h('div', null, rowsEl) : h('p', null, '모두 시작했어요.') });
}
function download(form, list, fCls, fAr) {
    const shown = list.filter((s) => !fCls || s.cls === fCls);
    const csv = toCsv(CSV_HEAD, rows(shown, roster, fAr));
    const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `${form.title || '자기평가서'}${fCls ? `_${clsLabel(fCls)}` : ''}${fAr ? `_${fAr}` : ''}.csv` });
    document.body.append(a); a.click(); a.remove();
    toast('내려받았어요. 엑셀로 열면 돼요.');
}

main();

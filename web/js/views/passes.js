// 🎫 조퇴증·외출증: 명단 → 작성 → 미리보기 → 인쇄 → 기록 → 학생 공유(QR)
import { api } from '../api.js';
import { IS_WEB } from '../desk-link.js';
import { el, clear, toast, guarded, markSaved, askConfirm, oneAtATime, todayIso, addDays, dayLabel, longDate, nowHm, pad, monthKey, dayHead, download, plainName } from '../ui.js';
import { refreshSide, emit, on, openPopup } from '../shell.js';
import { openSettings } from '../lazyviews.js';   // 설정 화면은 처음 열 때 받음 (12-11)
import { store, loadStudents } from '../store.js';
import { openAbsenceForm } from './absence.js';
import { slipKindSeg, guardianRow, missedRow } from './slipform.js';
import { askSave, savedToast, archiveBox } from './rosterask.js';

const KIND = { early: '조퇴', out: '외출' };
const REASONS = {
    early: ['병원 진료', '몸이 아픔 (보건실 확인)', '가정 사정', '학교 대표 활동'],
    out: ['병원 진료', '개인 용무', '가정 사정', '학교 행사 준비'],
};
let sideDate = todayIso();   // 목록이 보여 주는 달 (새 증의 날짜 기본값으로는 쓰지 않음 — 늘 오늘)
let dayPasses = [];
let showCancelled = false;   // 발급 취소한 증도 목록에 보일지 (0.6.30)

// ---------------------------------------------------------------- QR (jsdelivr 에서 필요할 때만 불러옴)
let qrLoading;
function loadQr() {
    if (window.qrcode) return Promise.resolve(true);
    qrLoading ||= new Promise(resolve => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
        s.onload = () => resolve(true);
        s.onerror = () => { qrLoading = null; resolve(false); };
        document.head.append(s);
    });
    return qrLoading;
}

export async function qrDataUrl(text) {
    if (!(await loadQr())) return null;
    const qr = window.qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    return qr.createDataURL(6, 2);
}

export function shareUrl(p) {
    const base = store.settings.pass_page_url || '';
    // pass 폴더가 teacher-desk 옆에 없으면 공유 링크를 만들 수 없음 (README 1-2 참고)
    return base && window.PassCodec ? window.PassCodec.shareUrl(base, { ...p, student_name: plainName(p.student_name) }, store.settings) : '';
}

// ---------------------------------------------------------------- 증 양식
function hm(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시 ${pad(m)}분`;
}

export function slipNode(p, copyLabel, qr) {
    const s = store.settings;
    const cls = [s.grade && `${s.grade}학년`, s.class_no && `${s.class_no}반`].filter(Boolean).join(' ');
    const rows = [
        ['학 반', `${cls || '　학년　반'}  ${p.student_number != null ? p.student_number + '번' : ''}`],
        ['성 명', plainName(p.student_name)],
        p.kind === 'out'
            ? ['외출 시간', `${longDate(p.date)}  ${hm(p.time_out)} ~ ${p.time_return ? hm(p.time_return) : '　　'}`]
            : ['조퇴 시간', `${longDate(p.date)}  ${hm(p.time_out)}`],
        ['사 유', p.reason || ''],
        ['보호자 확인', p.guardian_ok ? '☑ 연락(동의) 확인' : '☐ 연락(동의) 확인'],
    ];
    if (p.note) rows.push(['비 고', p.note]);
    return el('div.slip',
        copyLabel && el('div.copy', copyLabel),
        el('div.school', s.school_name || ''),
        el('h1', `${KIND[p.kind]}증`),
        el('table', el('tbody', rows.map(([k, v]) => el('tr', el('th', k), el('td', v))))),
        qr && el('img.qr', { src: qr, alt: '' }),
        el('div.sign',
            el('div.date', `발급 ${p.serial ? `No. ${p.serial}` : ''}`),
            el('div.who', `${longDate(p.date)}`, el('br'), `담임  ${s.teacher_name || '　　　　'}`, el('span.stamp', '(인)'))));
}

// 미리보기 칸 폭에 맞춰 양식을 줄여 보여 줌 (인쇄 크기는 그대로)
export function fitPreview(box) {   // 증·결석계 미리 보기를 칸 너비에 맞춰 줄임
    const fit = () => {
        const slip = box.querySelector('.slip, .absence-paper');
        if (!slip || !box.clientWidth) return;
        slip.style.zoom = '';
        const room = box.clientWidth - 24;
        slip.style.zoom = String(Math.min(1, room / slip.offsetWidth).toFixed(3));
    };
    new ResizeObserver(fit).observe(box);
    return fit;
}

export async function printPass(p, copies = 2) {
    const area = document.getElementById('print-area');
    const url = shareUrl(p);
    const qr = url ? await qrDataUrl(url) : null;
    clear(area);
    area.append(slipNode(p, copies > 1 ? '학생 보관용' : null, qr));
    if (copies > 1) area.append(el('hr.slip-cut'), slipNode(p, '담임 보관용', null));
    // 이미지가 다 그려진 뒤 인쇄
    await Promise.all([...area.querySelectorAll('img')].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
    window.print();
}

// ---------------------------------------------------------------- 목록 패널
async function loadDay() {
    dayPasses = await api.get(`/api/passes?month=${monthKey(sideDate)}`);
}

// 월별 통계와 같은 달을 봄 (한쪽에서 달을 바꾸면 다른 쪽도) — attendance.js 가 씀
export function passesMonth() {
    return monthKey(sideDate);
}

export async function setPassesMonth(key) {
    if (key === monthKey(sideDate)) return;
    sideDate = key === monthKey(todayIso()) ? todayIso() : `${key}-01`;
    await loadDay();
}

// 출결 한 화면(0.6.164): 왼쪽 목록 칸 대신 위 '이달 증' 칩을 누르면 뜨는 팝업 목록.
// 줄을 누르면 목록 팝업을 닫고 그 증을 엶 (팝업 위 팝업은 만들지 않음)
export function openPassList() {
    openPopup({
        id: 'pass-list', refresh: true, title: `${Number(monthKey(sideDate).slice(5))}월 조퇴증·외출증`,
        render(pane, tab) {
            const alive = dayPasses.filter(p => p.status !== 'cancelled');
            const early = alive.filter(p => p.kind === 'early').length, out = alive.filter(p => p.kind === 'out').length;
            const cancelledCount = dayPasses.length - alive.length;
            const shown = showCancelled ? dayPasses : alive;
            const list = el('ul.list.att-pop-list');
            if (!shown.length) list.append(el('li.empty', '이 달에 발급한 증이 없습니다'));
            let lastDay = null;
            for (const p of shown) {
                if (p.date !== lastDay) {
                    lastDay = p.date;
                    list.append(dayHead(dayLabel(p.date, false), alive.filter(x => x.date === p.date).length));
                }
                const st = { issued: '발급', returned: '복귀', cancelled: '취소' }[p.status];
                list.append(el('li', { onclick: () => { tab.close(); openPass(p); } },
                    el('span.ttl', `${p.student_number != null ? p.student_number + '번 ' : ''}${p.student_name}`),
                    el('span.meta', el('span', { className: `badge cat ${p.kind === 'out' ? 'cat-수업·평가' : 'cat-행사'}` }, KIND[p.kind]),
                        `${p.time_out || ''}${p.time_return ? '~' + p.time_return : ''}`,
                        el('span.badge', { style: p.status === 'cancelled' ? 'text-decoration: line-through' : '' }, st))));
            }
            pane.append(
                el('div.row.att-pop-head',
                    el('span', `조퇴 ${early}건 · 외출 ${out}건 (취소 제외)`),
                    el('span.spacer'),
                    cancelledCount > 0 && el('button.btn.small', { onclick: () => { showCancelled = !showCancelled; tab.rerender(); } },
                        showCancelled ? `취소한 증 ${cancelledCount}건 숨기기` : `취소한 증 ${cancelledCount}건 보기`),
                    el('button.btn.small', { onclick: () => { tab.close(); openForm({ kind: 'early' }); } }, '+ 조퇴증'),
                    el('button.btn.small', { onclick: () => { tab.close(); openForm({ kind: 'out' }); } }, '+ 외출증')),
                list);
        },
    });
}

// ---------------------------------------------------------------- 작성 화면
function roundedNow() {
    const [h, m] = nowHm().split(':').map(Number);
    const total = Math.ceil((h * 60 + m) / 5) * 5;
    return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

function plusHour(t) {
    const [h, m] = t.split(':').map(Number);
    return `${pad(Math.min(h + 1, 23))}:${pad(m)}`;
}

export function openForm(init = {}) {
    const editing = !!init.id;
    const p = {
        kind: init.kind || 'early',
        student_name: '', student_number: null,
        date: todayIso(),   // 열 때마다 오늘 (전에는 화면을 켠 날·마지막 저장일이 남아 다음 날 어제 날짜가 들어갔음)
        time_out: roundedNow(),
        time_return: '',
        reason: '', note: '', guardian_ok: false, share_reason: false,
        ...init,
    };
    if (p.kind === 'out' && !p.time_return) p.time_return = plusHour(p.time_out);
    const id = editing ? `pass-edit-${init.id}` : 'pass-new';
    openPopup({
        id, refresh: !editing, title: editing ? `${init.student_name} ${KIND[p.kind]}증 고치기` : `${KIND[p.kind]}증 쓰기`,
        render(pane, tab) {
            const preview = el('div.preview-box');
            const fit = fitPreview(preview);
            const guardian = guardianRow(p, () => redraw());   // 연락처 옆 [확인함] (학생을 바꾸면 연락처도 바뀜)
            const missed = missedRow(p);   // 그 시각에 우리 반 수업 (시간표가 없으면 안 보임)
            const redraw = () => {
                missed.refresh();
                clear(preview, slipNode({ ...p, serial: p.serial || '(저장하면 번호가 붙습니다)' }, null, null));
                fit();
                guardian.refresh();
                tab.setTitle(editing ? `${p.student_name} ${KIND[p.kind]}증 고치기` : `${KIND[p.kind]}증 쓰기`);
            };
            const set = (k, v) => { p[k] = v; redraw(); };

            // 증 쓰기 한 장(2026-12-09 흐름 검토): 조퇴증·외출증·결석계를 같은 자리에서 바꿈. 결석계는 학생·날짜를 들고 결석계 칸으로
            const kindSeg = slipKindSeg(p.kind, k => {
                if (k === 'absence') {
                    tab.close();
                    openAbsenceForm({ student_name: p.student_name, student_number: p.student_number, start_date: p.date, end_date: p.date });
                    return;
                }
                p.kind = k;
                if (k === 'out' && !p.time_return) p.time_return = plusHour(p.time_out || roundedNow());
                tab.rerender();
            }, { absence: !editing });

            // 학생 고르기: 명단이 있으면 선택, 없거나 '직접 입력'이면 글자 입력
            const nameInput = el('input', { type: 'text', value: p.student_name, placeholder: '이름', oninput: e => set('student_name', e.target.value) });
            const numInput = el('input.num', { type: 'text', inputMode: 'numeric', value: p.student_number ?? '', placeholder: '번호',
                oninput: e => set('student_number', /^\d+$/.test(e.target.value) ? Number(e.target.value) : null) });
            let studentField;
            if (store.students.length) {
                const sel = el('select', { onchange: e => {
                    p.guardian_ok = false;      // [확인함]은 앞에 고른 학생의 학부모와 연락했다는 뜻이라 풂 (12-28)
                    const s = store.students.find(x => String(x.id) === e.target.value);
                    if (s) { p.student_name = s.name; p.student_number = s.number; nameInput.value = s.name; numInput.value = s.number; }
                    manual.hidden = e.target.value !== 'manual';
                    redraw();
                } },
                el('option', { value: '' }, '— 학생 선택 —'),
                store.students.map(s => el('option', { value: s.id, selected: s.name === p.student_name && s.number === p.student_number }, `${s.number}번 ${s.name}`)),
                el('option', { value: 'manual' }, '직접 입력…'));
                const known = store.students.some(s => s.name === p.student_name && s.number === p.student_number);
                const manual = el('span.manual', { hidden: !(p.student_name && !known) }, numInput, nameInput);
                if (p.student_name && !known) sel.value = 'manual';
                studentField = el('div.student-row', sel, manual);
                setTimeout(() => sel.focus(), 0);
            } else {
                studentField = el('div.student-row', el('span.manual', numInput, nameInput));
                setTimeout(() => nameInput.focus(), 0);
            }

            const reasonInput = el('input', { type: 'text', value: p.reason, placeholder: '사유', oninput: e => set('reason', e.target.value) });
            const save = oneAtATime(async printAfter => {   // 저장이 끝나기 전에 또 눌러도 한 장만
                if (!p.student_name.trim()) return toast('학생을 고르거나 이름을 입력하세요', 'error');
                // 학부모 확인을 눌러야 저장(선생님 10-30 결정·텔레그램과 같은 규칙, 12-09 흐름 검토 '가')
                if (!editing && !p.guardian_ok) return toast('학부모 연락처 옆 [확인함]을 먼저 눌러 주세요', 'error');
                const body = {
                    kind: p.kind, student_name: p.student_name.trim(), student_number: p.student_number,
                    date: p.date, time_out: p.time_out || null, time_return: p.kind === 'out' ? (p.time_return || null) : null,
                    reason: p.reason, note: p.note, guardian_ok: p.guardian_ok, share_reason: p.share_reason,
                };
                if (body.time_out && body.time_return && body.time_return <= body.time_out) return toast('돌아오는 시각이 나가는 시각보다 빨라요', 'error');
                if (!(await schoolDayOk(p.date, p.date, `${KIND[p.kind]}증을`))) return;
                const saved = editing ? await api.patch(`/api/passes/${init.id}`, body) : await api.post('/api/passes', body);
                toast(`${KIND[saved.kind]}증 저장 (${saved.serial})`);
                sideDate = saved.date;
                await loadDay();
                refreshSide();
                emit('data-changed');
                emit('passes-changed');   // 월별 통계도 새로 고침
                tab.close();
                openPass(saved, true);
                if (printAfter) await printPass(saved);
            });

            // 학교·학년·반·담임 이름이 비어 있으면 양식에 빈칸으로 인쇄됨 → 안내
            const st = store.settings;
            const missing = [!st.school_name && '학교', !st.grade && '학년', !st.class_no && '반', !st.teacher_name && '담임 이름'].filter(Boolean);
            const timeField = (label, key) => el('label.field', el('span', label),
                el('input', { type: 'time', value: p[key], onchange: e => set(key, e.target.value) }));

            pane.append(
                el('p.sub', 'A4 한 장에 학생 보관용·담임 보관용 2장이 나옵니다.'),
                el('div.pass-layout',
                    el('div.pass-form',
                        el('div.field', el('span', '종류'), kindSeg),
                        el('div.field', el('span', '학생'), studentField),
                        guardian,   // 학생 바로 아래: 노트북에서도 굴리지 않고 보이게
                        el('div.pass-times', { className: p.kind === 'out' ? 'pass-times three' : 'pass-times' },
                            el('label.field', el('span', '날짜'), el('input', { type: 'date', value: p.date, onchange: e => set('date', e.target.value) })),
                            timeField(p.kind === 'out' ? '나가는 시각' : '조퇴 시각', 'time_out'),
                            p.kind === 'out' && timeField('복귀 예정', 'time_return')),
                        missed,
                        el('div.field', el('span', '사유'), reasonInput,
                            el('div.chips', REASONS[p.kind].map(r => el('button.chip', { onclick: () => { reasonInput.value = r; set('reason', r); } }, r)))),
                        el('label.field', el('span', '비고 (선택)'), el('input', { type: 'text', value: p.note, onchange: e => set('note', e.target.value) })),
                        el('div.pass-checks',
                            el('label.check', el('input', { type: 'checkbox', checked: p.share_reason, onchange: e => set('share_reason', e.target.checked) }),
                                '학생 공유 링크에 사유 포함', el('span.hint', '(기본: 빼기 — 링크가 다른 사람에게 전달될 수 있어서)')))),
                    el('div.pass-preview',
                        preview,
                        missing.length > 0 && el('p.hint.small', `${missing.join('·')} 칸이 비어 있어 빈칸으로 인쇄됩니다. `,
                            el('a', { href: '#', onclick: e => { e.preventDefault(); openSettings('school'); } }, '설정에서 넣기')))));
            // B2: 단추는 팝업 아래 줄에 — 노트북 150% 에서도 굴리지 않고 보임
            tab.setFoot(
                el('button.btn', { type: 'button', onclick: guarded(() => save(false)) }, '저장'),
                el('button.btn.primary', { type: 'button', onclick: guarded(() => save(true)) }, '저장하고 인쇄'));
            redraw();
        },
    });
}

// ---------------------------------------------------------------- 발급 기록 화면
export function openPass(p, refresh = false) {
    openPopup({
        id: `pass-${p.id}`, refresh, title: `${p.student_name} ${KIND[p.kind]}`,
        render(pane, tab) {
            const url = shareUrl(p);
            const qrBox = el('div.qr-box');
            const update = async change => {
                const saved = await api.patch(`/api/passes/${p.id}`, change);
                Object.assign(p, saved);
                await loadDay();
                refreshSide();
                emit('data-changed');
                emit('passes-changed');   // 월별 통계도 새로 고침
                tab.rerender();
            };
            const previewBox = el('div.preview-box.wide', slipNode(p, null, null));
            fitPreview(previewBox);
            const statusText = { issued: '발급됨', returned: `복귀 확인 (${(p.returned_at || '').slice(11, 16)})`, cancelled: '발급 취소됨' }[p.status];
            pane.append(
                el('h1', `${KIND[p.kind]}증 · ${p.student_name}`),
                el('p.sub', `발급 번호 ${p.serial} · ${dayLabel(p.date)} · `, el('b', statusText)),
                el('div.row',
                    el('button.btn.primary', { onclick: guarded(() => printPass(p, 2)) }, '인쇄 (2장)'),
                    el('button.btn', { onclick: guarded(() => printPass(p, 1)) }, '인쇄 (1장)'),
                    p.kind === 'out' && p.status === 'issued' && el('button.btn', { onclick: guarded(() => update({ status: 'returned' })) }, '복귀 확인'),
                    p.status !== 'issued' && el('button.btn', { onclick: guarded(() => update({ status: 'issued' })) }, '↺ 발급 상태로'),
                    el('button.btn', { onclick: () => { tab.close(); openForm({ ...p }); } }, '고치기'),
                    p.status === 'issued' && el('button.btn.danger', { onclick: guarded(async () => {
                        // B2·UI 규칙 13: 되돌릴 수 있는 일이라 묻지 않고 하고, 알림에 [되돌리기]
                        await update({ status: 'cancelled' });
                        toast(`${KIND[p.kind]}증 발급을 취소했어요 (기록은 남음)`, 'info', 6000,
                            { action: { label: '되돌리기', onClick: guarded(() => update({ status: 'issued' })) } });
                    }) }, '발급 취소')),
                el('h2', '학생에게 공유'),
                url ? el('div',
                    el('p.small.muted', 'QR 을 학생 폰으로 찍게 하거나 링크를 보내세요. 증 내용은 링크 안에만 있고 서버에 저장되지 않습니다.' +
                        (p.share_reason ? '' : ' (사유는 빠져 있습니다)')),
                    qrBox,
                    el('div.row', { style: 'margin-top: 8px' },
                        el('button.btn', { onclick: guarded(async () => { await navigator.clipboard.writeText(url); toast('링크를 복사했습니다'); }) }, '링크 복사'),
                        // 웹 화면 주소에는 학생 페이지를 두지 않음(tools/build_web.py SKIP_PASS_FILES) → 학생이 받는 주소 그대로 엶
                        el('a.btn', { href: IS_WEB ? url : `pass/#${url.split('#')[1]}`, target: '_blank', rel: 'noopener' }, '학생 화면 미리보기')))
                    : el('p.muted', '설정에서 공유 페이지 주소를 입력하면 QR 이 만들어집니다.'),
                el('h2', '미리보기'),
                previewBox);
            if (url) {
                qrBox.append(el('span.muted', 'QR 만드는 중…'));
                qrDataUrl(url).then(src => {
                    clear(qrBox, src ? el('img', { src, alt: '공유 QR 코드' }) : el('span.muted', 'QR 을 만들 수 없습니다 (인터넷 연결 확인). 링크 복사를 쓰세요.'),
                        el('div.linkbox', url));
                });
            }
        },
    });
}

// ---------------------------------------------------------------- 학생 명단
const phoneCell = v => v || '–';

// 명단을 CSV(엑셀)로 내려받기 — 이 PC 안에서만 만들고 저장 (서버·인터넷으로 보내지 않음)
function downloadRoster(rows) {
    const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['번호', '이름', '학부모 연락처', '학부모 연락처 2'],
        ...rows.map(r => [r.number, r.name, r.parent_phone || '', r.parent_phone2 || ''])]
        .map(row => row.map(cell).join(',')).join('\r\n');
    download(new Blob(['\uFEFF', lines], { type: 'text/csv;charset=utf-8' }), '학생명단.csv');
}

// 기간에 수업일이 하루도 없으면(주말·공휴일·방학) 저장 전에 한 번 물음 (12-28 점검 14·32). 결석계도 같이 씀
export async function schoolDayOk(start, end, word) {
    const { dates } = await api.post('/api/absences/preview', { start_date: start, end_date: end });
    const when = start === end ? `${dayLabel(start, false)}은` : `${dayLabel(start, false)}~${dayLabel(end, false)}은`;
    return dates.length > 0 || askConfirm(`${when} 수업이 없는 날이에요. 그래도 ${word} 저장할까요?`, { title: '날짜를 확인해 주세요', ok: '그래도 저장' });
}

export function openRoster() {
    let editing = false;
    openPopup({
        id: 'roster', title: '학생 명단',
        render(pane, tab) {
            let parsed = null;
            const area = el('textarea', { rows: 10, placeholder: '엑셀에서 번호·이름·학부모 연락처(·연락처 2)를 복사해 붙여넣으세요 (연락처는 없어도 됩니다)\n예)\n1\t김가온\t010-1234-5678\t010-9876-5432\n2\t나하늘\t+82 10-2345-6789\n3\t도윤서\t010-1111-2222 / 010-3333-4444' });
            const previewBox = el('div');
            const saveRows = async (given, pasted) => {
                const ask = await askSave(given, store.students, pasted);   // 여럿이 빠지거나 같은 번호의 이름이 달라졌으면 한 번 물음 (12-25 점검 54)
                if (!ask) return;
                const { rows, how, same, kept, votes } = ask;
                await api.put('/api/students', { rows, how, same });
                await loadStudents();
                emit('data-changed');
                editing = false;
                markSaved(pane);
                tab.rerender();
                refreshSide();
                const said = `명단 ${rows.length}명 저장${votes ? `. 받는 중이던 투표 ${votes}개는 끝냈어요` : ''}`;
                if (kept) await savedToast(`${said}. 바꾸기 전 것은 보관했어요`, () => tab.rerender());
                else toast(said);
            };
            const showPreview = guarded(async () => {
                parsed = await api.post('/api/students/parse', { text: area.value });
                const warned = parsed.filter(r => r.warning);
                clear(previewBox,
                    el('p', `${parsed.length}명을 읽었습니다. 맞으면 저장하세요 (기존 명단을 바꿉니다). 연락처를 비워 두면 같은 번호·이름의 예전 연락처를 그대로 둡니다.`),
                    warned.length ? el('p.roster-warn', `⚠ ${warned.length}명은 연락처를 다 읽지 못했습니다. 표의 ⚠ 를 보고 원본을 고치거나, 저장한 뒤 '직접 고치기'로 넣으세요.`) : null,
                    el('table.tbl', el('thead', el('tr', ['번호', '이름', '학부모 연락처', '연락처 2', ''].map(t => el('th', t)))),
                        el('tbody', parsed.map(r => el('tr', el('td', r.number), el('td', r.name),
                            el('td', phoneCell(r.parent_phone)), el('td', phoneCell(r.parent_phone2)),
                            el('td.roster-warn', r.warning ? `⚠ ${r.warning}` : ''))))),
                    el('div.row', { style: 'margin-top: 8px' }, el('button.btn.primary', { disabled: !parsed.length,
                        onclick: guarded(() => saveRows(parsed.map(({ warning, ...r }) => r), true)) }, '명단 저장')));
            });

            // 직접 고치기: 표에서 번호·이름·연락처 1·2 를 고치고, 줄을 더하거나 뺌 (연락처를 비우면 지움)
            const editBox = () => {
                const rows = store.students.map(r => ({ number: r.number, name: r.name,
                    parent_phone: r.parent_phone || '', parent_phone2: r.parent_phone2 || '' }));
                const body = el('tbody');
                const input = (r, key, attrs = {}) => el('input', { value: r[key] ?? '', ...attrs,
                    oninput: e => { r[key] = key === 'number' ? (/^\d+$/.test(e.target.value) ? Number(e.target.value) : null) : e.target.value; } });
                const draw = () => clear(body, rows.map((r, i) => el('tr',
                    el('td', input(r, 'number', { className: 'num', inputMode: 'numeric', 'aria-label': '번호' })),
                    el('td', input(r, 'name', { 'aria-label': '이름' })),
                    el('td', input(r, 'parent_phone', { placeholder: '010-0000-0000', inputMode: 'tel', 'aria-label': '학부모 연락처' })),
                    el('td', input(r, 'parent_phone2', { placeholder: '010-0000-0000', inputMode: 'tel', 'aria-label': '학부모 연락처 2' })),
                    el('td', el('button.icon-btn', { title: '이 줄 빼기', onclick: () => { rows.splice(i, 1); draw(); } }, '✕')))));
                draw();
                return el('div',
                    el('table.tbl.roster-edit', el('thead', el('tr', ['번호', '이름', '학부모 연락처', '연락처 2', ''].map(t => el('th', t)))), body),
                    el('div.row', { style: 'margin-top: 8px' },
                        el('button.btn', { onclick: () => { rows.push({ number: (Math.max(0, ...rows.map(r => r.number || 0)) + 1), name: '', parent_phone: '', parent_phone2: '' }); draw(); } }, '+ 학생 추가'),
                        el('button.btn.primary', { onclick: guarded(async () => {
                            const bad = rows.find(r => r.number == null || !String(r.name).trim());
                            if (bad) return toast('번호와 이름을 모두 입력하세요', 'error');
                            await saveRows(rows.map(r => ({ ...r, name: String(r.name).trim(),
                                parent_phone: r.parent_phone.trim(), parent_phone2: r.parent_phone2.trim() })));
                        }) }, '저장'),
                        el('button.btn', { onclick: () => { editing = false; tab.rerender(); } }, '취소')));
            };

            const s = store.settings;
            pane.append(
                el('h1', '학생 명단'),
                el('p.sub', `${[s.school_name, s.grade && s.grade + '학년', s.class_no && s.class_no + '반'].filter(Boolean).join(' ') || '학교·학급 정보는 ⚙ 설정에서 입력하세요'}`),
                el('div.field', el('span', '붙여넣기'), area),
                el('div.row', el('button.btn', { onclick: showPreview }, '읽어 보기')),
                previewBox,
                el('h2', `지금 명단 (${store.students.length}명)`),
                el('p.small.muted', '조퇴·외출 학부모 확인 알림(텔레그램)에는 첫 번째 연락처만 씁니다.'),
                editing ? editBox() : el('div',
                    store.students.length
                        ? el('table.tbl', el('thead', el('tr', ['번호', '이름', '학부모 연락처', '연락처 2'].map(t => el('th', t)))),
                            el('tbody', store.students.map(r => el('tr', el('td', `${r.number}번`), el('td', r.name),
                                el('td.muted', r.parent_phone || '연락처 없음'), el('td.muted', phoneCell(r.parent_phone2))))))
                        : el('p.muted', '아직 없습니다.'),
                    el('div.row', { style: 'margin-top: 8px' },
                        el('button.btn', { onclick: () => { editing = true; tab.rerender(); } }, store.students.length ? '직접 고치기' : '직접 입력'),
                        store.students.length ? el('button.btn', { onclick: () => downloadRoster(store.students) }, 'CSV 내려받기') : null)),
                archiveBox(() => tab.rerender()));
        },
    });
}

on('students', () => refreshSide());

export async function initPasses() {
    await loadDay();
}

// 텔레그램으로 발급하면 목록을 새로 고침
on('passes-changed', guarded(async () => { await loadDay(); refreshSide(); }));

on('telegram-print-request', guarded(async p => {
    const result = await api.post(`/api/print-requests/${p.id}/print`, {});
    if (result.started) toast('텔레그램 출력 요청을 기본 프린터로 보내는 중입니다.');
}));

// 학생 자기 평가서 ③ 받은 답 — 모아 보기 (0.6.170).
// (반 칩·열기 단추는 위쪽 openStep 한 곳에) 입장·제출 수와 [■ 마감]·답 받은 때(반 칩을 누르면 새로 받음)·[📊 엑셀로 받기][🤖 이 반 AI 요약]
// → 척도 문항마다 문장별 막대(분포·평균) → 학생 표(척도 점·글 첫머리). 줄을 누르면 그 학생 글 전체 팝업.
// AI 요약은 오른쪽 AI 채팅창 카드(데스크 AI 설정 하나, 학생 이름 없이 번호만). 학생 이름은 이 PC 화면에만.
import { api } from '../api.js';
import { el, clear, toast, guarded, modal, askConfirm } from '../ui.js';
import { runDockTask } from '../aidock.js';
import { csvButtons, qrUrl } from './evalwb-seats.js';
import { qrDataUrl } from './passes.js';
import { pullLine } from './evalwb-pull.js';
import { missingButton } from './evalmissing.js';

// 명렬 짝 이름은 '번호 이름' 모양 → 번호 칸이 따로 있으니 이름만
const nameOf = s => (s.label || '').replace(/^\d{1,3}\s+/, '') || s.code;
const LABEL = { new: '입장 전', in: '입장', writing: '쓰는 중', submitted: '제출' };
const short = (s, n = 40) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
// 척도 점수: 맨 위 단계(가장 좋음) = 단계 수, 맨 아래 = 1
const pts = (it, i) => (Number.isInteger(i) && i >= 0 && i < it.lv.length ? it.lv.length - i : null);

export function scaleStats(it, students) {
    return it.rows.map((_, r) => {
        const counts = it.lv.map(() => 0);
        let sum = 0, n = 0;
        for (const s of students) {
            const i = (s.answers[it.id] || [])[r];
            const p = pts(it, i);
            if (p === null) continue;
            counts[i]++;
            sum += p;
            n++;
        }
        return { counts, n, avg: n ? sum / n : 0 };
    });
}

function answerText(it, v) {
    if (v === undefined || v === null) return '';
    if (it.kind === 'lines') return String(v);
    if (it.kind === 'choice') return (v || []).map(i => it.opts?.[i] ?? '').filter(Boolean).join(', ');
    if (it.kind === 'scale') return it.rows.map((row, r) => (pts(it, v[r]) ? `${row}: ${it.lv[v[r]]}` : '')).filter(Boolean).join('\n');
    if (it.kind === 'table') return (v || []).map(r => r.join(' | ')).filter(x => x.replace(/[|\s]/g, '')).join('\n');
    return '';
}

// 상태 칸 (2026-12-16 설문 시뮬레이션: 쓰다가 나간 학생이 제출한 학생과 똑같이 보였음)
function stCell(s, low) {
    const has = Object.keys(s.answers).length;
    // 낸 뒤 글을 더 고친 학생(제출 시각이 남아 있음)은 낸 것 — 자리표·미제출 명단과 같은 말 (2026-12-29 '제출 안 함'으로 잘못 보였음)
    const notSent = !has || s.status === 'submitted' ? null
        : s.submitted_at ? el('span.small.muted', { title: '제출한 뒤에 글을 더 고쳤어요. 고친 글까지 저장돼 있어요' }, '제출(고치는 중)')
            : el('span.small.muted', { title: '쓴 글은 저장됐지만 [제출하기]를 누르지 않았어요' }, '제출 안 함');
    const many = s.seats ? el('span.small.muted', { title: `기기나 브라우저를 바꿔 ${s.seats.length}번 들어왔어요. 쓴 글을 한 줄로 모았어요. 줄을 누르면 따로 볼 수 있어요` },
        `${s.seats.length}번 들어옴${Object.keys(s.others).length ? ' · 다른 글 있음' : ''}`) : null;
    if (!has) return [el('span.small.muted', LABEL[s.status] || s.status), many];
    return [notSent, many, low(s) ? el('span.sv-flag', '살펴보기') : null];
}

export function selfView(wb) {
    const d = wb.cur;
    const root = el('div.sv');
    const body = el('div.sv-body', el('p.small.muted', '받은 답을 불러오는 중…'));
    const cls = (d.classes || []).find(c => c.current) || {};
    // 답 새로 받기: 화면을 그리면 뒤에서 받고(먼저 받은 답은 그대로 보임), 반 칩을 누르면 다시 (evalwb-pull.js)
    const gone = d.cloud_eval.status === 'gone';   // 클라우드에서 지운 평가: 받아 둔 답만 보여 줌
    const pullNode = gone ? null : pullLine(d.eval_id, d.cloud_eval.pulled_at, async () => {
        const r = await api.post(`/api/evalwb/${d.id}/class`, { action: 'pull' });
        await load();
        return r.pulled;
    });
    const summary = () => runDockTask({
        me: `🤖 ${cls.name || '이 반'} 자기 평가 요약해 줘`, note: '📝 받은 답 같이 보냄 · 학생 이름은 빼고 번호만',
        wait: 'AI 가 학생 글을 읽고 요약하는 중… (1~2분)',
        run: () => api.post(`/api/evalwb/${d.id}/selfsum`, {}),
    });
    // 마감: 수행평가 자리표와 같은 길(/class close). 열려 있을 때만 — 열기 전·닫힌 뒤 상태는 위쪽 카드에 이미 있음 (2026-12-16 시뮬레이션: 칩·상태가 두 번 나옴, 마감 단추 없음)
    const close = guarded(async () => {
        if (!(await askConfirm({ title: '지금 마감', message: '학생은 더 쓸 수 없어요. 필요하면 [▶ 학생에게 열기]로 다시 열 수 있어요.', ok: '마감하기' }))) return;
        await api.post(`/api/evalwb/${d.id}/class`, { action: 'close' });
        toast('마감했어요.');
        await wb.reload();
    });
    const open = d.cloud_eval.status === 'open';
    // 입장·제출 수: 열려 있으면 클라우드 자리 목록을 읽어 30초마다 새로 (2026-12-16 설문 시뮬레이션: 12명이 냈는데 [답 받아 오기] 전까지 '제출 0')
    // 공통 QR 설문: 분모는 그 반 명렬 학생 수(미리 만든 옛 인증코드 자리는 아무도 못 쓰므로 세지 않음, 2026-12-21)
    const roster = d.sheet?.mode === 'self' && d.class_roster?.length ? d.class_roster.length : 0;
    const counts = el('span.small.muted', `입장 ${d.cloud_eval.entered}/${roster || d.cloud_eval.seats} · 제출 ${d.cloud_eval.submitted}`);
    const liveCounts = async () => {
        if (!root.isConnected && started) return;
        started = true;
        // 화면이 안 보이는 동안은 읽지 않음(켜 둔 화면이 하루 무료 사용량을 채워 학생이 못 들어왔음, 2026-12-29)
        if (document.visibilityState === 'visible') try {
            const m = await api.get(`/api/evalwb/${d.id}/seatmap`);
            const s = m.seats || [];
            wb.paintRoster?.(m);
            const b = m.class_roster || [];
            if (b.length) {   // 명렬 학생만 셈(명렬에 없거나 두 번 낸 자리는 위 카드에 '확인할 학생'으로, 점검 73)
                const n = k => b.filter(x => x.status === k).length;
                counts.textContent = `입장 ${b.length - n('none')}/${b.length} · 쓰는 중 ${n('writing')} · 제출 ${n('submitted')}`;
            } else counts.textContent = `입장 ${s.filter(x => x.entered).length}/${roster || s.length} · 쓰는 중 ${s.filter(x => x.status === 'writing').length} · 제출 ${s.filter(x => x.status === 'submitted').length}`;
        } catch (e) {   // 못 읽으면 받아 둔 수 그대로, 하루 사용량이 찬 것만 알림(그동안 학생도 새로 못 들어옴)
            if (/무료 사용량/.test(e?.message || '')) counts.textContent = '하루 무료 사용량이 찼어요 · 오후 5시쯤 풀려요 · 그때까지 학생이 새로 들어오지 못해요';
        }
        if (open && root.isConnected) setTimeout(liveCounts, 30000);
    };
    let started = false;
    if (open) setTimeout(liveCounts, 0);
    root.append(
        el('div.wb-card-box.sv-top',
            el('div.wb-st',
                open ? el('span.ecl-st', { dataset: { st: 'open' } }, '열림') : null,
                counts,
                open ? el('button.btn.small', { type: 'button', onclick: close }, '■ 마감') : null,
                el('span.grow'),
                pullNode,
                missingButton(wb),
                ...csvButtons(d.id, d, `${d.title}${cls.name ? `_${cls.name}` : ''}`),
                el('button.btn', { type: 'button', title: '오른쪽 AI 채팅창에 요약 — 데스크 AI 설정 그대로, 학생 이름은 보내지 않아요', onclick: summary }, '🤖 이 반 AI 요약'))),
        body);
    // 다른 기기로 들어와 앞 글이 안 보이는 학생(2026-12-30): 글이 가장 많은 자리를 비우고, 그 자리로 들어가는 QR 을 그 학생에게만 보여 줌
    const carryOn = guarded(async s => {
        if (!(await askConfirm({ title: '새 기기에서 이어 쓰기', message: `${nameOf(s)} 학생이 지금 이 자리에 있나요? 앞 글을 쓰던 기기에서는 더 쓸 수 없게 되고, 다음에 뜨는 QR 을 찍은 기기에서 이어 써요. 쓴 글은 지워지지 않아요.`, ok: '이어 쓰기 QR 보기' }))) return;
        await api.post(`/api/evalwb/${d.id}/seat`, { action: 'release', code: s.code });
        const url = qrUrl(d.cloud_eval.url, s.code);
        const src = await qrDataUrl(url);
        modal({ title: `${nameOf(s)} · 이어 쓰기 QR`, body: el('div.sv-carry',
            src ? el('img', { src, alt: '이어 쓰기 QR', width: 260, height: 260 }) : el('p', 'QR 을 만들지 못했어요(인터넷 확인). 주소를 복사해 주세요.'),
            el('p', '학생이 이 QR 을 찍고 [입장하기]를 누르면 앞 글이 나와요.'),
            el('p.small.muted', '먼저 찍고 들어간 기기가 이 글의 주인이 돼요. 이 학생에게만 보여 주세요. 다음에도 공통 QR 말고 이 주소로 들어와야 해요.'),
            el('button.btn', { type: 'button', onclick: guarded(async () => { await navigator.clipboard.writeText(url); toast('이 학생의 이어 쓰기 주소를 복사했어요.'); }) }, '🔗 주소 복사')) });
    });
    async function load() {
        const v = await api.get(`/api/evalwb/${d.id}/selfview`);
        paint(v);
    }
    function paint(v) {
        const got = v.students.filter(s => Object.keys(s.answers).length);
        if (!got.length) {
            clear(body, el('div.wb-card-box', el('h3', '아직 받아 온 답이 없어요'),
                el('p.small', '반 칩을 누르면 학생 답을 새로 받아 와요. 받은 답은 이 PC 에만 저장돼요.')));
            return;
        }
        const scales = v.items.filter(it => it.kind === 'scale');
        const texts = v.items.filter(it => it.kind !== 'scale').slice(0, 5);   // 학기 자기 평가서 다섯 칸
        const cut = texts.length > 3 ? 22 : 40;
        const bars = scales.map(it => el('section.wb-card-box.sv-scale',
            el('div.wb-st', el('b', it.ask || '척도'), el('span.small.muted', `${got.filter(s => (s.answers[it.id] || []).some(i => pts(it, i) !== null)).length}명`)),
            scaleStats(it, got).map((st, r) => el('div.sv-bar',
                el('span.sv-q', { title: it.rows[r] }, it.rows[r]),
                el('span.sv-track', st.counts.map((c, i) => (c ? el('i', { dataset: { lv: String(Math.round(i * 3 / Math.max(1, it.lv.length - 1))) }, style: `width:${c / Math.max(1, st.n) * 100}%`, title: `${it.lv[i]} ${c}명` }) : null))),
                el('b.sv-avg', st.n ? st.avg.toFixed(1) : '–'))),
            el('div.sv-legend', it.lv.map((l, i) => el('span', el('i', { dataset: { lv: String(Math.round(i * 3 / Math.max(1, it.lv.length - 1))) } }), l)),
                el('span.small.muted', `평균은 ${it.lv.length}점 만점`))));
        const low = s => scales.some(it => {
            const p = (s.answers[it.id] || []).map(i => pts(it, i)).filter(x => x !== null);
            return p.length && p.reduce((a, b) => a + b, 0) / p.length <= (it.lv.length + 1) / 2 - 0.5;
        });
        const table = el('table.sv-table',
            el('thead', el('tr', el('th', '번호'), el('th', '이름'), scales.map(it => el('th', { title: it.ask }, it.head || it.ask || '척도')), texts.map(it => el('th', { title: it.ask || it.label }, it.head || it.label || it.ask)), el('th', ''))),
            el('tbody', v.students.map(s => el('tr', { tabIndex: 0, onclick: () => studentPopup(v, s), onkeydown: e => { if (e.key === 'Enter') studentPopup(v, s); } },
                el('td.sv-no', s.serial ?? ''), el('td.sv-name', nameOf(s)),
                scales.map(it => el('td.sv-pts', (s.answers[it.id] || []).map(i => {
                    const p = pts(it, i);
                    return el('span.sv-pt', { dataset: { low: p !== null && p <= it.lv.length / 2 ? '1' : '' } }, p === null ? '·' : String(p));
                }))),
                texts.map(it => el('td.sv-txt', short(answerText(it, s.answers[it.id]), cut))),
                el('td.sv-st', stCell(s, low))))));
        clear(body, bars, el('section.wb-card-box.sv-list', table,
            el('p.hint', `줄을 누르면 그 학생 글 전체${scales.length ? ` · 척도 점은 맨 위 단계가 ${scales[0].lv.length}점` : ''} · 학생 이름은 이 PC 에만${v.pulled_at ? ` · 받아 온 때 ${v.pulled_at.slice(5, 16).replace('T', ' ')}` : ''}`)));
    }
    function studentPopup(v, s) {
        // 세특 쓸 때 참고: 그 학생 글 전체를 한 번에 복사(문항 이름 + 답)
        const rest = it => ((s.others || {})[it.id] || []).map(x => answerText(it, x)).filter(Boolean);   // 다른 기기에 남은 다른 글
        const plain = v.items.map(it => `[${it.label || it.ask}]\n${[answerText(it, s.answers[it.id]) || '(안 씀)', ...rest(it).map(t => `(다른 기기에서 쓴 글) ${t}`)].join('\n')}`).join('\n\n');
        const when = x => (x.submitted_at || x.saved_at || '').slice(5, 16);
        const copy = guarded(async () => { await navigator.clipboard.writeText(plain); toast('세특 참고용으로 복사했어요.'); });
        modal({ title: `${s.serial ? `${s.serial}번 ` : ''}${nameOf(s)}`, wide: true, body: el('div.sv-pop',
            v.items.map(it => el('section', el('b', it.head || it.label || it.ask), it.head && it.ask && it.ask !== it.head ? el('p.small.muted', it.ask) : null, el('p', answerText(it, s.answers[it.id]) || '(안 씀)'),
                rest(it).map(t => el('div.sv-other', el('span.small.muted', '다른 기기에서 쓴 글'), el('p', t))))),
            s.seats ? el('section', el('b', `${s.seats.length}번 들어온 기록`),
                el('p.small.muted', '기기나 브라우저를 바꿔 들어오면 앞 글이 안 보여 새로 쓰게 돼요. 많이 쓴 기록을 바탕으로 빈 칸을 채워 모았고, 원래 기록은 그대로 있어요.'),
                s.seats.map(x => el('div.small', `${x.submitted_at ? '제출' : LABEL[x.status] || x.status}${when(x) ? ` ${when(x)}` : ''} · 쓴 칸 ${x.wrote} · 코드 ${x.code}`))) : null,
            el('div.row', el('span.small.muted', `${s.submitted_at && s.status !== 'submitted' ? '제출(고치는 중)' : LABEL[s.status] || s.status} · 인증코드 ${s.code}`), el('span.grow'),
                open && s.status !== 'new' ? el('button.btn.small', { type: 'button', title: '앞 글이 안 보이는 학생이 새 기기에서 이어 쓰게', onclick: () => carryOn(s) }, '📱 새 기기에서 이어 쓰기') : null,
                el('button.btn.small', { type: 'button', title: '생활기록부(세특) 쓸 때 참고하도록 이 학생 글 전체를 복사', onclick: copy }, '📋 세특 참고로 복사'))) });
    }
    load().catch(e => clear(body, el('div.wb-card-box', el('h3', '받은 답을 불러오지 못했어요'), el('p.small', e.message || String(e)))));
    return root;
}

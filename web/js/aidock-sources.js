// AI 채팅창 '업무 폴더 참고'·받은 자료 결과 (0.6.176, 선생님 2026-12-07 업무 비서 개선 요청 — aidock.js 600줄 넘지 않게 나눔)
// · 답에 쓴 파일만 보여 줌(쓰지 않았으면 목록 없음) · 파일마다 학년도(무엇으로 정했는지)·고른 까닭·일치 부분
// · 올해 자료만 찾았다·학생 개인 자료를 뺐다 알림 + [지난 학년도도 같이]·[학생 자료도 찾기] 단추로 다시 묻기
// · 바로 앞 답·지금 화면에 있던 파일 목록을 다음 질문에 같이 보냄 ('이 목록 기준이 뭐야?')
import { el } from './ui.js';
import { fileRow } from './aidock-files.js';

const LISTED_MAX = 40;

export function createSources() {
    let last = [];   // 바로 앞 답(또는 '○○ 찾아줘')에 보인 파일 [{path, why}]
    return {
        remember(files) { last = (files || []).filter(f => f && f.path).map(f => ({ path: f.path, why: f.why || '' })).slice(0, LISTED_MAX); },
        reset() { last = []; },
        // 다음 질문에 같이 보낼 파일 목록: 바로 앞 답 + 지금 화면에 보이는 파일 (끌어 놓기 되는 파일 줄)
        listed(withScreen) {
            const out = [...last];
            if (withScreen) {
                const root = [...document.querySelectorAll('.popup-pane')].pop()
                    || document.querySelector('#dw-layer .dw.focus:not([hidden])') || document.querySelector('#editor .pane.on');
                for (const n of root ? root.querySelectorAll('[data-desk-path]') : []) {
                    if (n.getClientRects().length) out.push({ path: n.dataset.deskPath, why: '' });
                }
            }
            const seen = new Set();
            return out.filter(x => !seen.has(x.path) && seen.add(x.path)).slice(0, LISTED_MAX);
        },
        // 답 아래 붙일 것. again(opts) = 같은 질문을 지난 학년도·학생 자료까지 넓혀 다시 묻기
        nodes(r, again) {
            const sources = r.sources || [];
            const f = r.folder || null;
            const out = [];
            const ex = f?.excluded || {};
            const showNotes = f && (sources.length || f.missing || (!f.read && (ex.old || ex.personal)));
            if (showNotes && (f.notes || []).length) {
                out.push(el('div.dock-note.dock-folder-note',
                    el('span', `📁 ${f.notes.join(' · ')}`),
                    ex.old ? el('button.dock-copy', { type: 'button', title: '같은 질문을 다른 학년도 자료까지 넓혀 다시 물어요', onclick: () => again({ all_years: true }) }, '다른 학년도도 같이') : null,
                    ex.personal ? el('button.dock-copy', { type: 'button', title: '학생 자기 평가서·상담 같은 학생 개인 자료까지 넓혀 다시 물어요', onclick: () => again({ personal: true }) }, '학생 자료도 찾기') : null));
            }
            if (sources.length) {
                out.push(el('div.dock-note', f ? '📁 답에 쓴 업무 폴더 파일' : '📁 함께 읽은 업무 폴더 파일'),
                    el('ul.dock-files', sources.map(s => fileRow(s, true))));
            }
            // 2026-12-09 답에 쓴 받은 쪽지·공문 → 누르면 떠 있는 쪽지 창·공문 화면 (desk/chatinbox.py)
            if ((r.inbox || []).length) {
                out.push(el('div.dock-note.dock-inbox', el('span', '💬 답에 쓴 받은 자료'),
                    ...r.inbox.map(it => el('button.dock-copy', {
                        type: 'button', title: `${it.title} 열기`,
                        onclick: async () => (await import('./views/inbox.js')).openItem(it.id),
                    }, `${it.source === 'cool' ? '💬' : '📄'} ${it.title.length > 24 ? it.title.slice(0, 24) + '…' : it.title}`))));
            }
            return out;
        },
    };
}

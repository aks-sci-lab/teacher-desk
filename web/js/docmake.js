// '여기 있는 내용으로 문서 만들기' 공통 부품 (선생님 12-08: 쪽지 내용으로 새 문서, 다음엔 업무 폴더 등 다른 자리에서도).
// 새 한글 문서를 열고 그 탭에 자료를 붙인 뒤, AI 채팅창이 자료를 읽고 쓴 글을 빈 문서에 바로 넣음(되돌리기 한 번).
// 지금은 한글(hwpx)만. 엑셀은 칸 채우기를 이은 뒤 같은 자리에서 넓힘.
import { setTabSource } from './memoctx.js';
import { offerBack } from './docback.js';
import { writeDocFrom } from './aidock.js';
import { api } from './api.js';
import { el, guarded, modal, toast } from './ui.js';

const safeName = t => (String(t || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || '새 문서');

// src: { kind, title, from, body }, task: AI 에게 시킬 일(예: '회신 문서'), name: 새 파일 이름(없으면 제목으로)
export async function makeDocFrom(src, { task = '', name = '' } = {}) {
    const fileName = `${safeName(name || src.title)}.hwpx`;
    // 한글 편집기는 쓸 때 받음 — 켤 때 받는 화면 코드를 줄임(12-11 '켤 때 화면 나눠 받기')
    const tab = await import('./views/hwpedit.js').then(m => m.openHwpEditor({ blank: true, name: fileName, float: true, winMode: 'right' }));
    if (tab?.id) setTabSource(tab.id, src);
    offerBack(tab, src);   // D-a 쪽지·공문에서 만들었으면 창 위 [↩ 쪽지로]·[↩ 답장에 붙이기]
    return writeDocFrom({ tabId: tab?.id, name: fileName, src, task });
}

// ---------- 업무 폴더에서 (선생님 12-08 '파일·폴더 둘 다') ----------
// 파일: [이 파일처럼 새로 만들기] — 그 파일의 짜임(제목·항목 순서)을 본떠 새 한글 문서. 결과는 늘 한글(hwpx).
export async function makeDocLikeFile(f) {
    const src = await api.post('/api/docmake/source', { path: f.path });
    return makeDocFrom(src, { name: `새 ${src.title}`,
        task: `「${src.title}」와 같은 짜임(제목·항목 순서·표 칸 이름)으로 올해 쓸 새 문서. 옛 날짜·숫자·이름은 그대로 옮기지 말고 (확인 필요)로 남겨` });
}

// 폴더: [이 폴더 자료로 문서 만들기] — 무엇을 만들지 한 번 묻고(예시 단추 + 직접 쓰기) 그 폴더 최근 자료로 씀.
const KINDS = ['결과 보고서', '운영 계획서', '안내문(가정통신문)', '회의록', '한 장 요약'];
export function makeDocFromFolder(dir) {
    const name = dir ? dir.split('/').pop() : '업무 폴더';
    const input = el('input', { type: 'text', placeholder: '예: 2학기 과학실 운영 결과 보고서', maxlength: 80, style: 'width:100%' });
    const go = guarded(async kind => {
        const what = (kind || input.value).trim() || '결과 보고서';
        m.close();
        const src = await api.post('/api/docmake/source', { dir });
        toast(`📂 ${name} 폴더 문서 ${src.files.length}개를 읽고 써요${src.skipped ? ` (오래된·학생 개인 자료 ${src.skipped}개 뺌)` : ''}`);
        await makeDocFrom(src, { name: `${name} ${what}`, task: `이 폴더 자료로 만든 ${what}` });
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go(); });
    const m = modal({ title: `📝 '${name}' 폴더 자료로 문서 만들기`,
        body: el('div.modal-pad', { style: 'display:grid;gap:10px' },
            el('p.small.muted', '이 폴더(아래 폴더 포함)의 최근 문서 몇 개를 AI 가 읽고 새 한글 문서에 써 넣어요. 오래된 문서·학생 개인 자료는 빼요.'),
            el('div', { style: 'display:flex;flex-wrap:wrap;gap:6px' }, KINDS.map(k => el('button.btn', { type: 'button', onclick: () => go(k) }, k))),
            input),
        actions: [el('button.btn.primary', { type: 'button', onclick: () => go() }, '만들기')] });
    setTimeout(() => input.focus(), 30);
    return m;
}

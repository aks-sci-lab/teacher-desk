// 📝 문서 만들기 — 앱 어디서 눌러도 이 파일의 함수 하나(openDocMaker)를 부름 (D-b, 12-09 업무 흐름 검토 공통 규칙 12).
// 선생님 12-09 "문서작성은 추천안으로 진행": 시안 1판 ①(아래서 올라오는 한 장)+②(AI 채팅에선 같은 칸이 카드로) · 2판 S
// ('무엇에 답하나요 · 무엇을 · 종류 · 본뜰 것 · 참고'). 한 장은 docsheet.js, 실제로 만드는 일은 아래 makeDoc 하나.
// 결과는 늘 오른쪽 떠 있는 문서 창: ① 새로 쓰기·짜임 본뜨기 = 새 한글 문서 + AI 글 바로 넣기(되돌리기 한 번)
//                                    ② 양식에 채우기 = 양식 복사본(원본 그대로) + 🪄 빈칸 채우기 미리보기
// 예전 단추(쪽지로 문서 만들기·보고서 초안·이 파일처럼 새로·이 폴더 자료로·초안 쓰기·채팅 문서 초안)는 모두 이 한 장으로.
// 텔레그램 /문서 만 서버 파일 만들기(folderdoc.Job)를 그대로 씀.
import { openHwpEditor } from './views/hwpedit.js';
import { setTabSource } from './memoctx.js';
import { offerBack } from './docback.js';
import { writeDocFrom, fillDocFrom } from './aidock.js';
import { api } from './api.js';
import { toast } from './ui.js';

const safeName = t => (String(t || '').replace(/[\\/:*?"<>|「」]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || '새 문서');

// 종류 (2판 S). 기안문·품의는 D-c 에서 같은 줄에 더함. '활동지' 는 [수업] 메뉴(L4)가 setKindMaker 로 자기 만들기를 붙일 자리
export const KINDS = ['보고서', '결과 보고서', '계획서', '회의록', '가정통신문', '한 장 요약', '활동지'];
const kindMakers = {};
// 종류마다 따로 만드는 길(예: L4 활동지). fn(v) 가 한 장의 값 { src, task, kind, model, refs } 를 받음 — 없으면 보통 문서로
export const setKindMaker = (kind, fn) => { kindMakers[kind] = fn; };
// 「받은 자료 제목」 안의 낱말은 빼고 봄 (예: 「…계획서 제출 요청」 보고서 작성 → 보고서)
export function guessKind(t) {
    const s = String(t || '').replace(/「[^」]*」/g, ' ');
    return KINDS.slice().reverse().find(k => s.includes(k)) || (/통신|안내문/.test(s) ? '가정통신문' : /협의|회의/.test(s) ? '회의록' : '');
}

// 📝 문서 만들기 한 장 열기. init: { src?(무엇에 답하나요 — memoctx 모양), task?, kind?,
//   model?: {path|bytes, name, mode:'fill'|'like'}(본뜰 것), forms?: [path](쪽지·공문 붙임 서식), refs?: [{path}|{dir}, name](참고) }
export async function openDocMaker(init = {}) {
    return (await import('./docsheet.js')).openDocSheet(init);
}

// 한 장(또는 채팅 카드)에서 [만들기]. 참고 자료는 색인에 읽어 둔 글로(/api/docmake/source, 파일을 새로 열지 않음)
export async function makeDoc({ src = null, task = '', kind = '', model = null, refs = [] } = {}) {
    if (kindMakers[kind]) return kindMakers[kind]({ src, task, kind, model, refs });
    const what = [String(task).trim(), kind && !String(task).includes(kind) ? kind : ''].filter(Boolean).join(' — ') || '문서';
    const extra = [];
    for (const r of refs.slice(0, 4)) {
        try { extra.push(await api.post('/api/docmake/source', r.dir != null ? { dir: r.dir } : { path: r.path })); }
        catch (e) { toast(`${r.name || '참고 자료'}: ${e.message || e}`, 'error', 5000); }
    }
    let like = null;
    if (model?.mode === 'like') like = await api.post('/api/docmake/source', { path: model.path });
    const base = src || { kind: like ? '파일' : '참고 자료', title: like ? like.title : what, from: '', body: '' };
    const body = [base.body, like && `## 본뜰 문서 ${like.title}\n${like.body}`, ...extra.map(x => `## ${x.kind} ${x.title}\n${x.body}`)]
        .filter(Boolean).join('\n\n').slice(0, 3000);
    const all = { ...base, body };
    if (model?.mode === 'fill') {
        const tab = await openHwpEditor(model.bytes
            ? { name: model.name, bytes: model.bytes, float: true, winMode: 'right' }
            : { path: model.path, name: model.name, copy: true, float: true, winMode: 'right' });
        if (tab?.id && body) setTabSource(tab.id, all);   // 채팅창 [🪄 ○○ 내용으로 빈칸 채우기] 가 이 자료로
        offerBack(tab, src);
        return fillDocFrom({ tabId: tab?.id, req: what });
    }
    return makeDocFrom(all, { name: what, task: like
        ? `「${like.title}」와 같은 짜임(제목·항목 순서·표 칸 이름)으로 쓴 ${what}. 옛 날짜·숫자·이름은 그대로 옮기지 말고 (확인 필요)로 남겨`
        : what });
}

// 새 한글 문서를 열고 그 탭에 자료를 붙인 뒤, AI 채팅창이 자료를 읽고 쓴 글을 빈 문서에 바로 넣음(되돌리기 한 번).
// src: { kind, title, from, body }, task: AI 에게 시킬 일, name: 새 파일 이름(없으면 제목으로)
export async function makeDocFrom(src, { task = '', name = '' } = {}) {
    const fileName = `${safeName(name || src.title)}.hwpx`;
    const tab = await openHwpEditor({ blank: true, name: fileName, float: true, winMode: 'right' });
    if (tab?.id) setTabSource(tab.id, src);
    offerBack(tab, src);   // D-a 쪽지·공문에서 만들었으면 창 위 [↩ 쪽지로]·[↩ 답장에 붙이기]
    return writeDocFrom({ tabId: tab?.id, name: fileName, src, task });
}

// 업무 폴더 파일 하나 → 한 장 (본뜰 것 = 그 파일, 짜임 본뜨기). 파일 미리 보기 칸·오른쪽 클릭 메뉴
export const makeDocLikeFile = f => openDocMaker({ model: { path: f.path, name: f.name || f.path.split('/').pop(), mode: 'like' } });
// 폴더 → 한 장 (참고 = 그 폴더 최근 자료). 업무 폴더 창 폴더 단추
export const makeDocFromFolder = dir => openDocMaker({ refs: [{ dir: dir || '', name: `📂 ${dir ? dir.split('/').pop() : '업무 폴더'} 폴더 자료` }] });

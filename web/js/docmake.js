// '여기 있는 내용으로 문서 만들기' 공통 부품 (선생님 12-08: 쪽지 내용으로 새 문서, 다음엔 업무 폴더 등 다른 자리에서도).
// 새 한글 문서를 열고 그 탭에 자료를 붙인 뒤, AI 채팅창이 자료를 읽고 쓴 글을 빈 문서에 바로 넣음(되돌리기 한 번).
// 지금은 한글(hwpx)만. 엑셀 등은 편집기가 준비되면 같은 자리에서 넓힘.
import { openHwpEditor } from './views/hwpedit.js';
import { setTabSource } from './memoctx.js';
import { writeDocFrom } from './aidock.js';

const safeName = t => (String(t || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || '새 문서');

// src: { kind, title, from, body }, task: AI 에게 시킬 일(예: '회신 문서'), name: 새 파일 이름(없으면 제목으로)
export async function makeDocFrom(src, { task = '', name = '' } = {}) {
    const fileName = `${safeName(name || src.title)}.hwpx`;
    const tab = await openHwpEditor({ blank: true, name: fileName, float: true, winMode: 'right' });
    if (tab?.id) setTabSource(tab.id, src);
    return writeDocFrom({ tabId: tab?.id, name: fileName, src, task });
}

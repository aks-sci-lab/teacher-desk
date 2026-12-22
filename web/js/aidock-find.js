// AI 채팅창 "○○ 양식 찾아줘": AI 없이 업무 폴더에서 바로 찾아 목록으로 (0.6.37, aidock.js 에서 나눔)
import { api } from './api.js';
import { el } from './ui.js';
import { fileRow } from './aidock-files.js';

// d = { bubble, question, remember(files), done(q, a, saved), scroll() }. 돌려주는 tryFind(text) 는 파일 찾기 말이 아니면 false
export function createFind(d) {
    return async text => {
        let r;
        try { r = await api.post('/api/filetags/find', { question: text }); } catch { return false; }   // 못 찾으면 AI 가 답함
        if (!r.match) return false;
        d.bubble('me', text);
        d.question.value = '';
        const what = [r.year ? `${r.year}학년도` : '', r.form ? '양식' : ''].filter(Boolean).join(' · ');
        const head = r.files.length
            ? `업무 폴더에서 찾은 파일 ${r.files.length}개${what ? ` (${what})` : ''}`
            : !r.indexed ? '업무 폴더 파일을 아직 읽지 않았습니다. 왼쪽 아래 📂 업무 폴더에서 [업무 폴더 읽기 시작]을 눌러 주세요.'
                : `업무 폴더에서 맞는 파일을 못 찾았습니다${what ? ` (${what})` : ''}. 다른 낱말로 적어 보거나 왼쪽 아래 📂 업무 폴더에서 찾아 보세요.`;
        const m = d.bubble('ai', head);
        if (r.files.length) {
            m.node.append(el('ul.dock-files', r.files.map(f => fileRow(f, r.can_open))));
            d.remember(r.files);
            m.node.append(el('div.dock-note', el('span', 'AI 없이 이 PC 에서 읽어 둔 업무 폴더로 찾았어요 · '),   // 12-09 옛 낱말 '태그' 뺌
                el('button.dock-copy', { type: 'button', onclick: async () => (await import('./views/files.js')).openFolderWin() }, '📂 업무 폴더 창')));
        }
        d.done(text, head, head + (r.files.length ? '\n' + r.files.map(f => `- ${f.name || f.path}`).join('\n') : ''));
        d.scroll();
        return true;
    };
}

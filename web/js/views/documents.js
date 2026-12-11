// 📝 문서 작성 (0.6.149 다시 짬, 선생님 "문서작성 들어갔을때 기본은 새문서로 하고 빈공간에 여러가지 기능 넣어"):
// 메뉴를 누르면 첫 화면 카드 대신 바로 새 문서(한글 편집기)가 열림. 예전 카드 세 개
// (✎ 직접 쓰기 · ✦ AI 채팅으로 양식 채우기 · 📁 만든 문서)는 편집기 쪽 오른쪽 '새로 시작' 칸 하나로 옮김 (hwpstart.js).
import { registerView, showView, closeTab, findTab } from '../shell.js';
import { toast } from '../ui.js';
import { startFormChat } from '../aidock.js';

// 한글 편집기(hwpedit.js, 그것이 부르는 엔진·서식 코드까지 300KB 넘음)는 [문서 작성]을 처음 열 때 받음
// — 켤 때 받는 화면 코드를 줄임 (선생님 2026-12-11 '켤 때 화면 나눠 받기'). 두 번째부터는 브라우저가 이미 가진 것을 씀.
let busy = false;
export function openDocuments(opts = {}) {
    if (busy) return;   // showView → open → 여기로 다시 들어오는 것 막기 (편집기를 받는 동안 또 누른 것도)
    busy = true;
    try {
        if (document.getElementById('app')?.dataset.view !== 'documents') showView('documents');
        // 다른 메뉴의 공용 탭(브리핑 등)이 문서 작성 안에 남지 않게 닫음 (그 메뉴로 돌아가면 다시 그려짐)
        if (findTab('menu')) closeTab('menu');
    } catch (e) {
        busy = false;
        throw e;
    }
    return import('./hwpedit.js')
        .then(m => m.openDocHome())
        .catch(e => toast(`한글 편집기를 불러오지 못했어요: ${e.message || e}`, 'error', 6000))
        .finally(() => {
            busy = false;
            if (opts.task) startFormChat({ prompt: opts.task });
        });
}

registerView({ id: 'documents', icon: '문서', label: '문서 작성', noSide: true, renderSide() {}, open: openDocuments });

// ⚙ 설정 › 📂 업무 폴더 (파일 정리 F4, 선생님 2026-12-08 "업무 폴더도 사용을 할지 말지 선택하게 하고
// 자료 정리 기능도 켜고 끌수 있게"). 큰 스위치 둘만 둡니다.
// ① 업무 폴더 쓰기(folder_use): 끄면 찾기(Ctrl+K) 파일·업무 비서 폴더 참고·쪽지 관련 자료·올릴 파일 추천·왼쪽 아래 📂 업무 폴더 창이 숨고 멈춤
// ② 자료 정리(tidy_use): 예전 스위치 셋(쿨메신저 첨부·에듀파인 공문 파일·업무 폴더 새 파일 자동 정리, 전에는 '텔레그램' 칸)을 하나로
// 끄면 기능만 멈추고 고른 폴더·읽어 둔 내용·정리 기록은 그대로 남습니다. 서버 기준은 desk/config.py folder_on·tidy_on.
import { el } from '../ui.js';
import { icon } from '../icons.js';
import { on } from '../shell.js';
import { store, folderUse, folderOn, tidyOn } from '../store.js';
import { item, checkField } from './setfields.js';
import { workFolderLine } from './workfolder.js';

let current = null;   // 지금 그려진 칸 (설정이 바뀌면 흐리게·숨기기만 다시)

const openTidy = async () => (await import('./tidypop.js')).openTidyPop();   // F3 업무 폴더 창 옆 '🧹 정리' 팝업

function folderBuild() {
    const pathBox = el('div.set-fold-path');
    const drawPath = () => pathBox.replaceChildren(workFolderLine({ folder: store.settings.folderdoc_folder || '' }));
    drawPath();
    const useBox = el('div.set-fold-card',
        checkField('folder_use', '① 업무 폴더 쓰기',
            '업무 파일을 모아 둔 폴더 하나를 읽어 찾기(Ctrl+K)·업무 비서·쪽지 관련 자료·파일 올릴 때 추천·왼쪽 아래 📂 업무 폴더 창에 씁니다. '
            + '끄면 이것들이 모두 숨고 멈춥니다. 고른 폴더와 읽어 둔 내용은 지우지 않아서 다시 켜면 그대로 씁니다.'),
        item('업무 폴더 고르기 바꾸기 경로 찾아보기', pathBox));
    const tidyNote = el('p.small.muted.set-fold-note');
    const tidyBtn = el('button.btn.small', { type: 'button', onclick: openTidy }, icon('tidy'), '정리');
    const tidyBox = el('div.set-fold-card',
        checkField('tidy_use', '② 자료 정리 (들어온 파일을 학년도 › 분류 폴더로)',
            '쿨메신저로 받은 첨부, 에듀파인에서 PC 저장한 공문 파일, 업무 폴더 맨 위에 새로 생긴 파일을 1분 안에 학년도 › 분류 폴더로 옮깁니다. '
            + '낱말·같은 쪽지로 정한 곳은 바로 옮기고, AI 가 고른 곳은 \'정리 기다리는 파일\'로 두어 업무 폴더 창의 [🧹 정리]에서 [옮기기]를 눌러야 옮깁니다. '
            + '켜기 전에 있던 파일과 \'오래된 문서\' 폴더는 건드리지 않습니다. 끄면 옮기기·금요일 알림·정리 단추가 멈추고, 공문을 받은 자료로 읽어 오는 일은 그대로 합니다.'),
        // 12-16 선생님 "파일 정리가 저절로 되는데 윈도우에서 정리된 파일을 찾기가 어려워서" (desk/recentlinks.py)
        checkField('tidy_recent_links', '윈도우 탐색기에 \'_최근 정리된 파일\' 바로 가기 폴더 두기',
            '업무 폴더 맨 위 \'_최근 정리된 파일\' 폴더에 최근 7일 동안 저절로 옮긴 파일의 바로 가기를 둡니다. 원본은 그대로이고, '
            + '바로 가기에서 오른쪽 클릭 › \'파일 위치 열기\'를 누르면 옮겨 간 폴더가 열립니다. 7일이 지나면 바로 가기만 저절로 지웁니다.'),
        checkField('fileorg_weekly', '매주 금요일 방과 후 \'정리 기다리는 파일\' 알림을 텔레그램으로',
            '금요일 16:40 뒤 한 번, 정리를 기다리는 파일이 있으면 몇 개인지만 보냅니다. 옮기기는 업무 폴더 창 [🧹 정리]에서 합니다.'),
        item('정리 기다리는 파일 겹친 파일 되돌리기 격리', el('div.row', tidyBtn)), tidyNote);
    const sync = () => {
        const use = folderUse();
        pathBox.closest('.set-item').hidden = !use;
        tidyBox.classList.toggle('set-off', !folderOn());
        for (const inp of tidyBox.querySelectorAll('input[type=checkbox]')) inp.disabled = !folderOn();
        tidyNote.textContent = !use ? '① 업무 폴더 쓰기를 켜야 쓸 수 있어요.'
            : !folderOn() ? '먼저 위에서 업무 폴더를 골라 주세요.' : '';
        tidyNote.hidden = !tidyNote.textContent;
        tidyBtn.closest('.set-item').hidden = !tidyOn();
        const weekly = tidyBox.querySelector('input[data-key="fileorg_weekly"]');
        if (weekly) weekly.closest('.set-item').hidden = !tidyOn();
        if (pathBox.dataset.folder !== (store.settings.folderdoc_folder || '')) {
            pathBox.dataset.folder = store.settings.folderdoc_folder || '';
            drawPath();
        }
    };
    current = { sync };
    pathBox.dataset.folder = store.settings.folderdoc_folder || '';
    queueMicrotask(sync);
    return [useBox, tidyBox];
}

on('settings', () => current?.sync());
on('state', () => current?.sync());

export const folderGroup = {
    id: 'folder', icon: '📂', title: '업무 폴더', desc: '업무 파일을 모아 둔 폴더 · 찾기·추천에 쓸지, 들어온 파일을 자동으로 정리할지',
    status: s => (s.folder_use === false ? '사용 안 함' : !s.folderdoc_folder ? '폴더를 고르세요'
        : `사용 · 자료 정리 ${s.tidy_use ? '켬' : '끔'}`),
    build: folderBuild,
};

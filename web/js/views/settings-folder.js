// ⚙ 설정 › 업무 폴더 · 자료 정리의 작은 창 (파일 정리 F4, 선생님 2026-12-08 "업무 폴더도 사용을 할지 말지 선택하게 하고
// 자료 정리 기능도 켜고 끌수 있게"). 켜고 끄기는 설정 첫 화면의 스위치 둘(2026-12-25 네 칸)
// ① 업무 폴더 쓰기(folder_use): 끄면 찾기(Ctrl+K) 파일·업무 비서 폴더 참고·쪽지 관련 자료·올릴 파일 추천·왼쪽 아래 📂 업무 폴더 창이 숨고 멈춤
// ② 자료 정리(tidy_use): 예전 스위치 셋(쿨메신저 첨부·에듀파인 공문 파일·업무 폴더 새 파일 자동 정리, 전에는 '텔레그램' 칸)을 하나로
// 끄면 기능만 멈추고 고른 폴더·읽어 둔 내용·정리 기록은 그대로 남습니다. 서버 기준은 desk/config.py folder_on·tidy_on.
import { el } from '../ui.js';
import { icon } from '../icons.js';
import { store, folderUse, folderOn, tidyOn } from '../store.js';
import { item, line, switchLine, offLine, autoFields } from './setfields.js';
import { workFolderLine } from './workfolder.js';

export function workBox() {
    const folder = store.settings.folderdoc_folder || '';
    return [
        offLine('folder_use', '업무 폴더를 안 쓰고 있어요', folderUse()),
        item('업무 폴더 고르기 바꾸기 경로 찾아보기', workFolderLine({ folder, closed: edit =>
            el('div.set-line', el('span.set-lt', '고른 폴더', el('small', folder)),
                el('span.set-lc', el('button.btn.small', { type: 'button', onclick: edit }, '바꾸기'))) })),
        item('업무 폴더 쓰는 곳', el('details.set-why', el('summary', '어디에 쓰나요'),
            el('p', '찾기(Ctrl+K)·업무 비서·쪽지 관련 자료·파일 올릴 때 추천·왼쪽 아래 업무 폴더 창에 씁니다. 끄면 이것들이 모두 숨고 멈춥니다. '
                + '고른 폴더와 읽어 둔 내용은 지우지 않아서 다시 켜면 그대로 씁니다.'))),
    ];
}

// close: 이 설정 창을 닫음 (정리 창은 업무 폴더 창과 나란히 뜨는 떠 있는 창이라, 가운데 창이 남아 있으면 가려짐)
export function tidyBox(close) {
    const openTidy = async () => { close(); (await import('./tidypop.js')).openTidyPop(); };   // F3 업무 폴더 창 옆 '정리' 창
    return [
        !folderOn() ? line(folderUse() ? '업무 폴더를 먼저 골라 주세요' : '업무 폴더를 켜야 쓸 수 있어요', '설정 › 업무 폴더')
            : offLine('tidy_use', '자료 정리를 안 하고 있어요', tidyOn()),
        folderOn() && line('정리 기다리는 파일', '겹친 파일·되돌리기도 여기서',
            el('button.btn.small', { type: 'button', onclick: openTidy }, icon('tidy'), '정리')),
        // 12-16 선생님 "파일 정리가 저절로 되는데 윈도우에서 정리된 파일을 찾기가 어려워서" (desk/recentlinks.py)
        autoFields(['tidy_recent_links', () => switchLine('tidy_recent_links', "탐색기에 '_최근 정리된 파일' 두기", '',
            '업무 폴더 맨 위 \'_최근 정리된 파일\' 폴더에 최근 7일 동안 저절로 옮긴 파일의 바로 가기를 둡니다. 원본은 그대로이고, '
            + '바로 가기에서 오른쪽 클릭 › \'파일 위치 열기\'를 누르면 옮겨 간 폴더가 열립니다. 7일이 지나면 바로 가기만 저절로 지웁니다.')],
        ['fileorg_weekly', () => switchLine('fileorg_weekly', '금요일마다 정리 알림', '텔레그램으로 몇 개인지만',
            '금요일 16:40 뒤 한 번, 정리를 기다리는 파일이 있으면 몇 개인지만 보냅니다. 옮기기는 업무 폴더 창 [정리]에서 합니다.')]),
        item('자료 정리가 하는 일 분류 학년도', el('details.set-why', el('summary', '무엇을 옮기나요'),
            el('p', '쿨메신저로 받은 첨부, 에듀파인에서 PC 저장한 공문 파일, 업무 폴더 맨 위에 새로 생긴 파일을 1분 안에 학년도 › 분류 폴더로 옮깁니다. '
                + '낱말·같은 쪽지로 정한 곳은 바로 옮기고, AI 가 고른 곳은 \'정리 기다리는 파일\'로 두어 [옮기기]를 눌러야 옮깁니다. '
                + '켜기 전에 있던 파일과 \'오래된 문서\' 폴더는 건드리지 않습니다. 끄면 옮기기·금요일 알림·정리 단추가 멈추고, 공문을 받은 자료로 읽어 오는 일은 그대로 합니다.'))),
    ];
}

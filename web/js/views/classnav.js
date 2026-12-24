// 학사 화면 위 줄(← 우리 반 오늘 · 역할 칩 · 목록 팝업). 12-11 선생님 "학급 화면 왼쪽 칸 빼기":
// 왼쪽 목록 칸을 없애고, 목록·기록은 단추를 누르면 그 옆에 팝업으로, 역할 갈래는 위 줄 칩으로 보여 줍니다.
import { el, clear } from '../ui.js';
import { icon } from '../icons.js';
import { openPopover, closePopover } from '../popover.js';
import { findTab, findPopup, refreshSide } from '../shell.js';
import { createRedraw, keepFocus } from './classredraw.js';

// 자리·역할·모둠·투표·제출물·상담은 학사 첫 화면 위 큰 팝업(12-15 전체 점검 어색 3 '하위 화면이 화면 전체를 바꿈') — 다시 그릴 곳
export const SEC_POPUP = 'classroom-sec';
export const classTab = () => findPopup(SEC_POPUP) || findTab('classroom');

// 저장한 뒤 같은 화면을 다시 그릴 때는 redraw(보던 자리·쓰던 칸 그대로), 다른 학생·항목으로 옮겨 갈 때는 classTab().rerender()
export const { redraw, drawn } = createRedraw(() => findPopup(SEC_POPUP));

// 열려 있는 목록 팝업도 새 자료로 (예: 상담 목록에서 학년도를 바꾸면 그해 학생 수로)
let openList = null;   // { body, fillList }
export function refreshList() {
    refreshSide();
    if (!openList?.body.isConnected) return;
    const { body, fillList } = openList;
    const top = body.scrollTop;
    keepFocus(body, () => fillList(clear(body)));
    body.scrollTop = top;
}

const HAS_LIST = { seats: '자리 기록', votes: '투표 목록', tasks: '제출물 목록', counsel: '상담 목록' };

// opts: { section, roleTabs, roleTab, home(), pickRole(id), fillList(body) }
export function sectionBar({ section, roleTabs, roleTab, home, pickRole, fillList }) {
    const bar = el('div.cl-back',
        home && el('button.btn.small.soft', { type: 'button', onclick: home }, '← 우리 반 오늘'),
        section === 'roles' && el('span.seg.cl-subtabs', { role: 'group', 'aria-label': '역할 종류' },
            roleTabs.map(t => el('button', { type: 'button', className: t.id === roleTab ? 'on' : '', onclick: () => pickRole(t.id) }, t.label))),
        el('span.spacer'),
        HAS_LIST[section] && el('button.btn.small', { type: 'button', title: '목록을 팝업으로 열어 고르기', onclick: e => {
            const btn = e.currentTarget;
            const body = el('div.cl-pop-list');
            fillList(body);
            // 줄·단추를 고르면 닫힘. 찾기 칸·학년도·'끝난 것도'는 이어서 고르게 열어 둠 (12-25)
            body.addEventListener('click', e => { if (e.target.closest('ul.list > li, button')) setTimeout(closePopover, 0); });
            openList = { body, fillList };
            openPopover(btn, { title: HAS_LIST[section], body, width: 340 });
        } }, icon('list'), HAS_LIST[section]),
        el('span.muted.small', { title: '학급 자료는 이 PC 에만 저장되고 검색·AI·텔레그램으로 보내지 않습니다.' }, '🔐 이 PC 에만 저장'));
    return bar;
}

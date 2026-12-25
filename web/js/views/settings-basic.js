// ⚙ 설정 › 기본 칸의 작은 창들 (2026-12-25 네 칸): 학교와 우리 반 · 시간표와 학사일정 · 왼쪽 메뉴 (업무 폴더·자료 정리는 settings-folder.js, 백업은 mydata.js)
import { api } from '../api.js';
import { el, clear, toast } from '../ui.js';
import { icon } from '../icons.js';
import { menuList, setMenuOn, moveView, resetMenus, getLayout } from '../shell.js';
import { store } from '../store.js';
import { item, line, textLine, pick, actLine, moreBox, secretField, switchBox } from './setfields.js';
import { openTimetable, openPeriods } from './timetable.js';
import { openSchoolCal } from './schoolcal.js';
import { openRoster } from './passes.js';
import { openWholeRoster, rosterLine } from './roster.js';   // 학교 전체 명렬(평가·채점이 같이 씀, 12-16)

const num = (n, unit) => Array.from({ length: n }, (_, i) => [String(i + 1), `${i + 1}${unit}`]);

export function schoolBox() {
    const students = store.students.length || store.state?.counts?.students || 0;
    const whole = el('div');
    const drawWhole = st => {
        const now = rosterLine(st);
        clear(whole, actLine('학교 전체 명렬', now || '한 번 올리면 평가·설문·채점이 반별로 읽어 가요', now ? '보기' : '올리기',
            () => openWholeRoster({ onSaved: async () => drawWhole(await api.get('/api/roster')) })));
    };
    drawWhole(null);
    api.get('/api/roster').then(drawWhole).catch(() => {});
    return [
        textLine('school_name', '학교 이름', '', { placeholder: '예: ○○고등학교' }),
        textLine('teacher_name', '선생님 이름', '시간표에서 내 수업을 찾을 때도 써요'),
        line('우리 반', '', el('span.set-two', pick('grade', '학년', [['', '학년 없음'], ...num(6, '학년')]), pick('class_no', '반', [['', '반 없음'], ...num(20, '반')]))),
        actLine('우리 반 명단', students ? `${students}명` : '아직 없음', students ? '보기' : '넣기', openRoster),
        whole,
        moreBox('더 보기', textLine('pass_page_url', '학생 공유 페이지 주소', '조퇴증·외출증 QR 이 가리키는 곳. 보통 그대로 둬요')),
    ];
}

export function timeBox() {
    const box = el('div');
    const draw = st => {
        const tt = st?.timetable, per = st?.periods, cal = st?.schoolcal;
        clear(box,
            actLine('시간표', tt?.has ? `선생님 ${tt.teachers}명 · 학급 ${tt.classes}개` : '학교 시간표 엑셀을 넣어 주세요', tt?.has ? '보기' : '불러오기', openTimetable),
            tt?.has && actLine('교시 시각', per?.has ? `${per.count}교시까지 정함 · 수업 시작 알림도 여기서` : '아직 안 정함', '고치기', openPeriods),
            actLine('학사일정', cal?.has ? `${cal.years.join('·')}학년도 ${cal.count}건` : '파일이나 나이스에서 가져와요', '가져오기', openSchoolCal));
    };
    draw(null);
    api.get('/api/share').then(draw).catch(() => {});
    const school = store.settings.neis_school?.name;
    return [
        box,
        moreBox('더 보기', secretField('neis_key', '나이스 인증키',
            `나이스에서 학사일정을 가져올 때만 필요해요. open.neis.go.kr 에 가입하면 무료로 받아요.${school ? ` 고른 학교: ${school}` : ''}`, '받은 인증키')),
    ];
}

// 왼쪽 메뉴: 끌어서(또는 ▲▼) 차례를 바꾸고 스위치로 숨김. 이름 바꾸기는 없앰(12-25) — 이미 바꾼 이름은 그대로 보이고 [처음대로]로 되돌림
export function menusBox() {
    const box = el('div.set-menus', { role: 'list', 'aria-label': '메뉴 차례' });
    let drag = '';
    const redraw = (id = '', what = '') => {   // 다시 그린 뒤 누르던 단추로 초점을 돌려줌
        draw();
        box.querySelector(`[data-menu="${id}"] [data-do="${what}"]:not(:disabled)`)?.focus();
    };
    const mark = (node, after = null) => {
        node.classList.toggle('drop-before', after === false);
        node.classList.toggle('drop-after', after === true);
    };
    const row = (m, list, i) => {
        const step = (d, ico, name) => el('button.icon-btn', { type: 'button', title: name, 'aria-label': `${m.label} ${name}`, dataset: { do: name }, disabled: !list[i + d],
            onclick: () => { moveView(m.id, list[i + d].id, d > 0); redraw(m.id, name); } }, ico);
        const node = el('div.set-mrow', { role: 'listitem', draggable: true, dataset: { menu: m.id },
            ondragstart: e => { drag = m.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.id); node.classList.add('dragging'); },
            ondragend: () => { drag = ''; node.classList.remove('dragging'); },
            ondragover: e => {
                if (!drag || drag === m.id) return;
                e.preventDefault();
                const r = node.getBoundingClientRect();
                mark(node, e.clientY > r.top + r.height / 2);
            },
            ondragleave: () => mark(node),
            ondrop: e => {
                if (!drag) return;
                e.preventDefault();
                const after = node.classList.contains('drop-after');
                mark(node);
                moveView(drag, m.id, after);
                redraw();
            } },
        el('span.set-grip', { ariaHidden: 'true' }, '⠿'), icon(m.id), el('span.set-lt', m.label),
        step(-1, '▲', '위로'), step(1, '▼', '아래로'),
        switchBox({ checked: m.on, 'aria-label': `${m.label} 보이기`, onchange: e => setMenuOn(m.id, e.target.checked) }));
        return node;
    };
    const draw = () => {
        const list = menuList().filter(m => !m.fixed && !m.bottom && !m.dev);   // 설정은 늘 맨 아래, 개발 중 기능은 고급 › 업데이트
        const l = getLayout();
        const changed = !!(l.menuHidden?.length || l.viewOrder?.length || Object.keys(l.menuLabels || {}).length);
        clear(box, list.map((m, i) => row(m, list, i)),
            changed && el('div.row.set-foot', el('button.btn.small', { type: 'button', onclick: () => { resetMenus(); draw(); toast('메뉴를 처음대로 돌렸어요', 'info', 2000); } }, '처음대로')));
    };
    draw();
    return [item('메뉴 차례 메뉴 숨기기', el('p.small.muted', '끌어서 차례를 바꾸고, 스위치로 숨겨요. 숨겨도 자료는 그대로예요.'), box)];
}

// 🧭 첫 실행 설정 도우미 (0.5.79): 처음 쓰는 선생님이 꼭 필요한 설정을 차례대로 채움.
// ① 학교·학급 ② 쿨메신저·에듀파인 ③ 시간표·학사일정·명단 ④ 텔레그램(선택) ⑤ AI(선택) ⑥ 완료
// - 칸은 설정 화면과 같은 부품이라 고치면 바로 저장됩니다(다음을 누르지 않아도 남음).
// - 도우미 상태는 설정 키 setup_wizard 하나: '' 처음 · 'later' 나중에 · 'done' 마침 · 'notified' 기존 사용자에게 한 번 안내함
import { el, clear, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { openTab, findTab, closeTab, showView } from '../shell.js';
import { store, loadState, saveSettings } from '../store.js';
import { openTimetable } from './timetable.js';
import { openSchoolCal } from './schoolcal.js';
import { openRoster } from './passes.js';
import { openSettings } from '../lazyviews.js';   // 설정 화면은 처음 열 때 받음 (12-11)
import {
    item, textField, pathField, checkField, selectField, secretField, autoSave, saveStateBox,
    coolConnect, folderCheck, telegramStatus, TELEGRAM_STEPS,
} from './setfields.js';
import { setupAction } from '../setup-rules.js';
import { cloudBox, cloudLine } from './cloud.js';
import { openShareImport, shareStatus } from './share.js';
import { restorePicker } from './mydata.js';

const has = v => !!(v && String(v).trim());
// 학교 공통 설정 파일로 받은 것 (GET /api/share). 시간표·학사일정·교시 시간이 이미 있으면 3단계를 '완료' 로 (0.5.92)
let share = null;
let imported = false;
const shared = () => [share?.timetable?.has && `시간표(선생님 ${share.timetable.teachers}명)`,
    share?.schoolcal?.has && `학사일정 ${share.schoolcal.count}건`, share?.periods?.has && '교시 시간'].filter(Boolean);

// 단계: 제목, 한 줄 설명, 선택 단계인지, 채워졌는지(완료 요약용), 내용
export const STEPS = [
    {
        id: 'school', title: '학교·학급', desc: '조퇴증·외출증·결석계에 인쇄되고, 시간표에서 내 수업과 우리 반을 찾을 때 씁니다.',
        done: s => has(s.school_name) && has(s.teacher_name),
        summary: s => [s.school_name, s.grade && s.class_no ? `${s.grade}학년 ${s.class_no}반` : '담임 반 비어 있음', s.teacher_name].filter(has).join(' · '),
        build: ctx => [
            item('', el('div.card.setup-share',
                el('b', icon('doc'), ' 다른 PC 에서 쓰던 백업 파일이 있나요?'),
                el('p.small', '되살리면 학교·시간표·명단까지 한 번에 채워져 나머지 단계를 건너뛸 수 있어요.'),
                el('div.row', ...restorePicker('백업 파일로 되살리기')))),
            item('', el('div.card.setup-share',
                el('b', icon('doc'), ' 학교 공통 설정 파일이 있나요? (선택)'),
                imported
                    ? el('p.small.set-good', `불러왔습니다${shared().length ? ': ' + shared().join(' · ') : ''}. 이제 담임 이름·학년·반과 다음 단계의 쿨메신저·공문 폴더만 넣으면 됩니다.`)
                    : el('p.small', '같은 학교 선생님께 받은 "…-공통설정.deskshare.json" 파일을 불러오면 학교 이름·교시 시간·학사일정·전체 시간표가 한 번에 채워집니다. 없으면 그냥 아래 칸을 채우세요.'),
                el('div.row', el('button.btn.small', { type: 'button', onclick: () => openShareImport(ctx.afterImport) },
                    imported ? '다른 파일 불러오기' : '학교 공통 설정 불러오기')))),
            el('div.grid2',
                textField('school_name', '학교 이름', null, { placeholder: '예: ○○고등학교' }),
                textField('teacher_name', '담임 이름', null, { placeholder: '예: 홍길동' }),
                textField('grade', '학년', '숫자만', { placeholder: '예: 2', inputmode: 'numeric' }),
                textField('class_no', '반', '숫자만', { placeholder: '예: 3', inputmode: 'numeric' })),
        ],
    },
    {
        id: 'collect', title: '쪽지·공문 수집', desc: '쿨메신저 쪽지와 에듀파인 공문을 읽어 날짜·마감을 찾아 줍니다. 쓰는 것만 채우세요.',
        done: s => has(s.coolmessenger_name) || has(s.coolmessenger_path) || has(s.edufine_folder),
        summary: s => [(has(s.coolmessenger_name) || has(s.coolmessenger_path)) && '쿨메신저', has(s.edufine_folder) && '에듀파인 폴더'].filter(Boolean).join(' · '),
        build: () => [
            coolConnect(),
            pathField('edufine_folder', '에듀파인 공문 저장 폴더',
                '에듀파인에서 공문(한글·PDF)을 저장하는 폴더를 고르세요. [찾아보기]로 고르면 바로 저장됩니다.',
                'edufine', '예: C:\\Users\\선생님\\Documents\\공문', folderCheck('edufine')),
        ],
    },
    {
        id: 'schedule', title: '시간표·학사일정·명단', desc: '파일을 불러오는 일이라 각 화면이 열립니다. 이 도우미 탭은 위 탭 줄에 그대로 남아 있습니다.',
        done: s => (store.state?.counts?.students || 0) > 0 || has(s.neis_school?.name) || !!share?.timetable?.has || !!share?.schoolcal?.has,
        summary: s => [...shared(), (store.state?.counts?.students || 0) > 0 && `학생 ${store.state.counts.students}명`, s.neis_school?.name && `나이스 ${s.neis_school.name}`, s.neis_key_set && !s.neis_school?.name && '나이스 인증키'].filter(Boolean).join(' · '),
        build: () => [
            shared().length ? el('p.small.set-good', `이미 있음: ${shared().join(' · ')} — 학교 공통 설정으로 받았거나 전에 불러온 것입니다. 학생 명단만 넣으면 됩니다.`) : null,
            item('', el('div.setup-cards',
                el('div.card', el('b', icon('timetable'), ' 시간표'), el('p.small', '학교 시간표 엑셀을 불러오면 브리핑에 오늘 수업이 나옵니다.'),
                    el('button.btn.small', { type: 'button', onclick: openTimetable }, '시간표 불러오기')),
                el('div.card', el('b', icon('calendar'), ' 학사일정'), el('p.small', '학사일정 파일이나 나이스에서 가져오면 달력과 결석계 수업일 계산에 씁니다.'),
                    el('button.btn.small', { type: 'button', onclick: openSchoolCal }, '학사일정 가져오기')),
                el('div.card', el('b', icon('attendance'), ' 학생 명단'), el('p.small', `지금 ${store.state?.counts?.students ?? 0}명. 엑셀에서 번호·이름을 복사해 붙여 넣습니다.`),
                    el('button.btn.small', { type: 'button', onclick: openRoster }, '명단 붙여넣기')))),
        ],
    },
    {
        id: 'telegram', title: '텔레그램', optional: true, desc: '폰으로 새 자료 알림을 받고, 조퇴증 발급·검색 같은 명령을 보냅니다. 쓰지 않으면 건너뛰세요.',
        done: s => !!store.state?.telegram?.linked || !!s.telegram_token_set,
        summary: () => (store.state?.telegram?.linked ? '연결됨' : store.settings.telegram_token_set ? '토큰 저장됨 · 연결 코드 대기' : ''),
        build: () => [
            TELEGRAM_STEPS(),
            secretField('telegram_token', '봇 토큰', '토큰은 이 PC 의 설정 파일에만 저장되고 화면에 다시 보이지 않습니다.', 'BotFather 가 준 토큰'),
            telegramStatus(),
            selectField('telegram_detail', '수집 알림에 담을 내용',
                [['counts', '개수만 (가장 안전)'], ['titles', '제목까지 (기본)'], ['summary', '요약까지']],
                '사진·원문 전달 같은 나머지 텔레그램 설정은 ⚙ 설정 → 텔레그램에 있습니다.', 'titles'),
        ],
    },
    {
        id: 'ai', title: 'AI 요약', optional: true, desc: '브리핑과 쪽지·공문을 AI 로 요약합니다. 학생 이름·전화번호는 [학생1]·[전화1] 처럼 가려서 보내고, 답에서 이 PC 안에서만 되돌립니다.',
        done: s => !!s.ai_enabled,
        summary: s => (s.ai_enabled ? '켜짐' : ''),
        build: () => [
            item('', el('p.small', '둘 중 하나로 연결하세요 (⚙ 설정 › 쓰는 AI):'),
                el('ul.small',
                    el('li', el('b', 'CLI (추천)'), ' — Claude Code·Gemini·Codex 중 하나를 고르고 [연결] 한 번: 설치 → 로그인 창 → 확인까지 저절로 합니다. 구독 계정으로 씁니다.'),
                    el('li', el('b', 'API 키'), ' — OpenAI·Claude·Gemini 등에서 받은 키를 붙여 넣습니다. 쓴 만큼 요금이 나옵니다.')),
                el('div.row', el('button.btn.small.primary', { type: 'button', onclick: () => openSettings('ai') }, '쓰는 AI 고르기')),
                el('p.small.muted', '노트북에 LM Studio(로컬 AI)를 직접 깐 경우만 ⚙ 설정 › 이 PC 안의 AI 를 쓰세요.')),
            checkField('ai_enabled', 'AI 쓰기', '연결을 마친 뒤 켜세요. 끄면 AI 를 전혀 쓰지 않습니다.'),
        ],
    },
    {
        id: 'cloud', title: '여러 PC·백업', optional: true, desc: '학교·집 PC 에서 이어 쓰려면 선생님 본인 구글 드라이브에 암호화해 올립니다. 한 PC 만 쓰면 건너뛰세요.',
        done: s => !!s.gdrive_enabled && !!store.state?.cloud?.logged_in && !!store.state?.cloud?.key_set,
        summary: () => cloudLine(store.state?.cloud),
        build: () => [cloudBox({ compact: true })],
    },
];

function notice(text) {
    toast(el('span.setup-toast', text, ' ', el('button.btn.small', { type: 'button', onclick: () => openSetup() }, '설정 도우미 열기')), 'info', 12000);
}

export async function maybeStartSetup(s) {
    const action = setupAction(s);
    if (action === 'open') {
        openSetup();
        await saveSettings({ setup_wizard: 'later' }).catch(() => {});   // 도중에 닫으면 다음에는 안내만
    } else if (action === 'notify') {
        notice('새 설정 도우미가 생겼습니다. 지금 설정은 그대로이며, 필요하면 단계별로 다시 확인할 수 있습니다.');
        await saveSettings({ setup_wizard: 'notified' }).catch(() => {});
    } else if (action === 'remind') {
        notice('설정을 마치지 않았습니다. 이어서 하려면 설정 도우미를 여세요.');
    }
}

let current = 0;
const skipped = new Set();

function renderSetup(pane) {
    pane.classList.add('setup-pane');
    const progress = el('ol.setup-progress', { 'aria-label': '진행 단계' });
    const body = el('div.setup-body');
    const foot = el('div.setup-foot');
    const total = STEPS.length + 1;   // 마지막 '완료'

    const go = n => { current = Math.max(0, Math.min(total - 1, n)); draw(); };
    const later = guarded(async () => {
        await saveSettings({ setup_wizard: 'later' });
        toast('언제든 ⚙ 설정 › 문제 해결 › 설정 도우미에서 이어서 할 수 있습니다.', 'info', 5000);
        closeTab('setup');
    });
    const finish = guarded(async () => {
        await saveSettings({ setup_wizard: 'done' });
        await loadState();
        toast('설정을 마쳤습니다. 바꿀 것이 있으면 ⚙ 설정에서 언제든 고치세요.', 'info', 5000);
        closeTab('setup');
        showView('today');
    });

    const draw = () => {
        const s = store.settings;
        clear(progress, [...STEPS, { id: 'end', title: '완료' }].map((st, i) => el('li', {
            className: [i === current && 'on', i < current && 'past', st.done?.(s) && 'filled', skipped.has(st.id) && 'skip'].filter(Boolean).join(' '),
        }, el('button', { type: 'button', 'aria-current': i === current ? 'step' : 'false', onclick: () => go(i) },
            el('span.n', st.done?.(s) ? '✓' : String(i + 1)), el('span.t', st.title), st.optional && el('span.opt', '선택')))));

        if (current < STEPS.length) {
            const st = STEPS[current];
            clear(body,
                el('h2', `${current + 1}. ${st.title}`, st.optional ? el('span.set-badge', '선택') : null),
                el('p.set-desc', st.desc),
                st.build(ctx));
            clear(foot,
                el('button.btn', { type: 'button', disabled: current === 0, onclick: () => go(current - 1) }, '◀ 이전'),
                el('span.grow'),
                el('button.btn.small', { type: 'button', onclick: later }, '나중에 하기'),
                el('button.btn', { type: 'button', onclick: () => { skipped.add(st.id); go(current + 1); } }, '건너뛰기'),
                el('button.btn.primary', { type: 'button', onclick: () => { skipped.delete(st.id); go(current + 1); } }, '다음 ▶'));
        } else {
            clear(body,
                el('h2', `${total}. 완료`),
                el('p.set-desc', '아래는 지금 설정입니다. 비어 있는 단계는 눌러서 다시 채우거나, 나중에 ⚙ 설정에서 할 수 있습니다.'),
                el('ul.setup-summary', STEPS.map((st, i) => {
                    const ok = st.done(s);
                    return el('li', { className: ok ? 'ok' : 'empty' },
                        el('span.mark', ok ? '✓' : '–'),
                        el('b', st.title),
                        el('span.muted', ok ? (st.summary(s) || '설정됨') : (st.summary(s) ? `${st.summary(s)} (덜 채움)` : (skipped.has(st.id) ? '건너뜀' : '비어 있음') + (st.optional ? ' (선택)' : ''))),
                        el('button.btn.small', { type: 'button', onclick: () => go(i) }, ok ? '고치기' : '채우기'));
                })),
                el('p.small.muted', '이 도우미는 ⚙ 설정 › 문제 해결 › 설정 도우미에서 언제든 다시 열 수 있습니다.'));
            clear(foot,
                el('button.btn', { type: 'button', onclick: () => go(current - 1) }, '◀ 이전'),
                el('span.grow'),
                el('button.btn.small', { type: 'button', onclick: () => openSettings() }, '설정 화면 열기'),
                el('button.btn.primary', { type: 'button', onclick: finish }, '설정 마치기'));
        }
        pane.scrollTo?.(0, 0);
    };

    pane.append(
        el('div.set-head',
            el('div', el('h1.set-h', icon('compass'), '설정 도우미'),
                el('p.sub', '처음 한 번만 차례대로 채우면 됩니다. 칸을 고치면 바로 저장되고, 모르는 단계는 건너뛰어도 됩니다.')),
            el('div.set-tools', saveStateBox())),
        progress, el('div.card.setup-card', body), foot);
    autoSave(pane);
    // 공통 설정 파일을 불러오면: 받은 것 표시를 새로 읽고 1단계(이름·학급)에 남아 이어서 채우게
    const ctx = {
        afterImport: async res => {
            imported = true;
            share = res?.status || await shareStatus();
            current = 0;
            draw();
        },
    };
    draw();
    shareStatus().then(s => { share = s; draw(); });
}

export function openSetup(step = 0) {
    current = step;
    const tab = findTab('setup');
    if (tab) { tab.rerender(); }
    return openTab({ id: 'setup', title: '설정 도우미', render: renderSetup });
}

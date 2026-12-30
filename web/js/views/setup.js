// 🧭 첫 실행 설정 도우미 (L3 간소화: 3단계): 꼭 필요한 것만 차례대로 채우고 바로 시작.
// ① 학교·학급 ② 업무 폴더·시간표·명단 ③ AI 쓰기(선택) + 요약·마치기
// - 쿨메신저 이름은 PC 에서 저절로 찾고, 에듀파인 공문 폴더는 업무 폴더를 고르면 함께 정해집니다.
// - 텔레그램·구글 캘린더·여러 PC 이어 쓰기·크롬 확장은 ⚙ 설정 › 연결 · 고급에서 언제든 켤 수 있습니다.
// - 칸은 설정 화면과 같은 부품이라 고치면 바로 저장됩니다.
// - 도우미 상태는 설정 키 setup_wizard 하나: '' 처음 · 'later' 나중에 · 'done' 마침 · 'notified' 기존 사용자에게 한 번 안내함
import { api } from '../api.js';
import { el, clear, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { openTab, findTab, closeTab, showView } from '../shell.js';
import { store, loadState, saveSettings } from '../store.js';
import { openTimetable } from './timetable.js';
import { openSchoolCal } from './schoolcal.js';
import { openRoster } from './passes.js';
import { openSettings } from '../lazyviews.js';
import { item, textField, checkField, autoSave, saveStateBox } from './setfields.js';
import { setupAction } from '../setup-rules.js';
import { openShareImport, shareStatus } from './share.js';
import { restorePicker } from './mydata.js';
import { workFolderLine } from './workfolder.js';

const has = v => !!(v && String(v).trim());
const leaf = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || p;
let share = null;
let imported = false;
let coolFound = null;   // /api/cool 결과 ({ names })
let coolChecked = false;
let coolBusy = false;

const shared = () => [share?.timetable?.has && `시간표(선생님 ${share.timetable.teachers}명)`,
    share?.schoolcal?.has && `학사일정 ${share.schoolcal.count}건`, share?.periods?.has && '교시 시간'].filter(Boolean);

// 단계 3개: ① 학교·학급 ② 업무 폴더·시간표·명단 ③ AI 쓰기(선택) + 바로 마치기
export const STEPS = [
    {
        id: 'school', title: '학교·학급', desc: '조퇴증·외출증·결석계에 인쇄되고, 시간표에서 내 수업과 우리 반을 찾을 때 씁니다.',
        done: s => has(s.school_name) && has(s.teacher_name),
        summary: s => [s.school_name, s.grade && s.class_no ? `${s.grade}학년 ${s.class_no}반` : '담임 반 비어 있음', s.teacher_name].filter(has).join(' · '),
        build: ctx => [
            item('', el('details.set-why.setup-share', { open: imported },
                el('summary', el('b', icon('doc'), ' 다른 PC 백업·학교 공통 설정 파일이 있나요?')),
                imported
                    ? el('p.small.set-good', `불러왔습니다${shared().length ? ': ' + shared().join(' · ') : ''}. 아래 이름·반만 채우세요.`)
                    : el('p.small', '백업을 되살리거나 같은 학교 공통 설정(.deskshare.json)을 불러오면 학교·시간표·학사일정이 한 번에 채워집니다.'),
                el('div.row', ...restorePicker('백업 파일로 되살리기'),
                    el('button.btn.small', { type: 'button', onclick: () => openShareImport(ctx.afterImport) },
                        imported ? '다른 공통 설정 불러오기' : '학교 공통 설정 불러오기')))),
            el('div.grid2',
                textField('school_name', '학교 이름', null, { placeholder: '예: ○○고등학교' }),
                textField('teacher_name', '선생님 이름', null, { placeholder: '예: 김가온' }),
                textField('grade', '학년', '숫자만', { placeholder: '예: 2', inputmode: 'numeric' }),
                textField('class_no', '반', '숫자만', { placeholder: '예: 3', inputmode: 'numeric' })),
        ],
    },
    {
        id: 'workspace', title: '업무 폴더·시간표·명단', desc: '업무 폴더를 고르면 공문 폴더도 함께 정해집니다. 시간표·학사일정·명단은 필요한 것만 지금 넣으세요.',
        done: s => has(s.folderdoc_folder) || (store.state?.counts?.students || 0) > 0 || !!share?.timetable?.has || !!share?.schoolcal?.has,
        summary: s => [
            has(s.folderdoc_folder) && `업무 폴더 ${leaf(s.folderdoc_folder)}`,
            (has(s.coolmessenger_name) || has(s.coolmessenger_path)) && '쿨메신저',
            ...shared(),
            (store.state?.counts?.students || 0) > 0 && `학생 ${store.state.counts.students}명`,
        ].filter(Boolean).join(' · '),
        build: ctx => [
            item('업무 폴더 에듀파인',
                el('div.field', el('span', '업무 폴더'),
                    workFolderLine({ folder: store.settings.folderdoc_folder || '', onSaved: () => ctx.redraw() }),
                    el('span.hint', "고르면 공문 받는 폴더도 그 안의 '에듀파인 받은 공문'으로 자동 설정되고, 파일 읽기가 저절로 시작돼요."))),
            coolLine(ctx),
            shared().length ? el('p.small.set-good', `이미 있음: ${shared().join(' · ')}`) : null,
            item('', el('div.setup-cards',
                el('div.card', el('b', icon('timetable'), ' 시간표'), el('p.small', share?.timetable?.has ? `불러옴 (선생님 ${share.timetable.teachers}명)` : '엑셀을 불러오면 오늘 수업이 나옵니다.'),
                    el('button.btn.small', { type: 'button', onclick: openTimetable }, share?.timetable?.has ? '시간표 보기' : '시간표 불러오기')),
                el('div.card', el('b', icon('calendar'), ' 학사일정'), el('p.small', share?.schoolcal?.has ? `불러옴 (${share.schoolcal.count}건)` : '파일·나이스에서 가져옵니다.'),
                    el('button.btn.small', { type: 'button', onclick: openSchoolCal }, share?.schoolcal?.has ? '학사일정 보기' : '학사일정 가져오기')),
                el('div.card', el('b', icon('attendance'), ' 학생 명단'), el('p.small', `지금 ${store.state?.counts?.students ?? 0}명. 엑셀에서 복사해 붙여 넣습니다.`),
                    el('button.btn.small', { type: 'button', onclick: openRoster }, '명단 붙여넣기')))),
        ],
    },
    {
        id: 'ai', title: 'AI 쓰기', optional: true, desc: '브리핑과 쪽지·공문을 AI 로 요약합니다. 학생 이름·전화번호는 [학생1]·[전화1] 처럼 가려서 보냅니다. 쓰지 않으면 바로 마치세요.',
        done: s => !!s.ai_enabled,
        summary: s => (s.ai_enabled ? '켜짐' : ''),
        build: (ctx, go) => {
            const s = store.settings;
            return [
                item('', el('div.row',
                    el('button.btn.small.primary', { type: 'button', onclick: () => openSettings('which') }, '쓰는 AI 고르기')),
                el('p.small.muted', '구독 중인 CLI(Claude Code·Codex·Antigravity)나 API 키를 고르세요. 이 PC 안의 AI(LM Studio)는 ⚙ 설정 › 고급 › 이 PC 안의 AI 에서 고릅니다.')),
                checkField('ai_enabled', 'AI 쓰기', '연결한 뒤 켜세요. 끄면 AI 를 전혀 쓰지 않습니다.'),
                item('', el('ul.setup-summary', STEPS.map((st, i) => {
                    const ok = st.done(s);
                    return el('li', { className: ok ? 'ok' : 'empty' },
                        el('span.mark', ok ? '✓' : '–'),
                        el('b', st.title),
                        el('span.muted', ok ? (st.summary(s) || '설정됨') : (st.summary(s) ? `${st.summary(s)} (덜 채움)` : (skipped.has(st.id) ? '건너뜀' : '비어 있음') + (st.optional ? ' (선택)' : ''))),
                        i < STEPS.length - 1
                            ? el('button.btn.small', { type: 'button', onclick: () => go(i) }, ok ? '고치기' : '채우기')
                            : el('span'));
                }))),
                el('p.small.muted', '텔레그램·구글 캘린더·여러 PC 이어 쓰기·크롬 확장은 ⚙ 설정 › 연결 · 고급에서 언제든 켤 수 있어요. '
                    + '이 도우미는 ⚙ 설정 › 고급 › 문제 해결 › 설정 도우미에서 다시 열 수 있어요.'),
            ];
        },
    },
];

// 쿨메신저 한 줄: PC 에서 하나뿐이면 저절로 연결, 여럿이면 골라 누르기, 없으면 설정으로
function coolLine(ctx) {
    const s = store.settings;
    const saved = s.coolmessenger_name || (s.coolmessenger_path && leaf(s.coolmessenger_path));
    if (saved) {
        return item('쿨메신저', el('div.set-line',
            el('span.set-lt', '쿨메신저', el('small', `연결됨: ${saved}`)),
            el('span.set-lc', el('button.btn.small', { type: 'button', onclick: () => openSettings('cool') }, '바꾸기·확인'))));
    }
    const pick = guarded(async name => {
        await saveSettings({ coolmessenger_name: name });
        await loadState();
        toast(`쿨메신저 이름을 넣었어요: ${name}`, 'info', 4000);
        ctx.redraw();
    });
    if (!coolChecked && !coolBusy) {
        coolBusy = true;
        api.get('/api/cool').then(async r => {
            coolFound = r;
            coolChecked = true;
            if (r?.names?.length === 1 && !store.settings.coolmessenger_name && !store.settings.coolmessenger_path) {
                await saveSettings({ coolmessenger_name: r.names[0] });
                await loadState();
            }
        }).catch(() => { coolChecked = true; }).finally(() => { coolBusy = false; ctx.redraw(); });
    }
    if (!coolChecked) return item('쿨메신저', el('p.small.muted', '이 PC 에서 쿨메신저를 찾는 중…'));
    if (coolFound?.names?.length) {
        return item('쿨메신저', el('div.set-line',
            el('span.set-lt', '쿨메신저', el('small', '로그인하는 이름을 누르세요')),
            el('span.set-lc', el('div.set-names', coolFound.names.map(n =>
                el('button.chip', { type: 'button', onclick: () => pick(n) }, n))))));
    }
    return item('쿨메신저', el('div.set-line',
        el('span.set-lt', '쿨메신저', el('small', '지금 찾지 못했어요. 쓰는 분만 나중에 연결하세요')),
        el('span.set-lc', el('button.btn.small', { type: 'button', onclick: () => openSettings('cool') }, '연결하기'))));
}

function notice(text) {
    toast(el('span.setup-toast', text, ' ', el('button.btn.small', { type: 'button', onclick: () => openSetup() }, '설정 도우미 열기')), 'info', 12000);
}

export async function maybeStartSetup(s) {
    const action = setupAction(s);
    if (action === 'open') {
        openSetup();
        await saveSettings({ setup_wizard: 'later' }).catch(() => {});   // 도중에 닫으면 다음에는 안내만
    } else if (action === 'notify') {
        notice('새 설정 도우미가 생겼습니다. 지금 설정은 그대로이며, 필요하면 간단히 다시 확인할 수 있습니다.');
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
    const total = STEPS.length;

    const go = n => { current = Math.max(0, Math.min(total - 1, n)); draw(); };
    const later = guarded(async () => {
        await saveSettings({ setup_wizard: 'later' });
        toast('언제든 ⚙ 설정 › 고급 › 문제 해결 › 설정 도우미에서 이어서 할 수 있습니다.', 'info', 5000);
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
        const st = STEPS[current];
        const isLast = current === total - 1;
        clear(progress, STEPS.map((step, i) => el('li', {
            className: [i === current && 'on', i < current && 'past', step.done?.(s) && 'filled', skipped.has(step.id) && 'skip'].filter(Boolean).join(' '),
        }, el('button', { type: 'button', 'aria-current': i === current ? 'step' : 'false', onclick: () => go(i) },
            el('span.n', step.done?.(s) ? '✓' : String(i + 1)), el('span.t', step.title), step.optional && el('span.opt', '선택')))));

        clear(body,
            el('h2', `${current + 1}. ${st.title}`, st.optional ? el('span.set-badge', '선택') : null),
            el('p.set-desc', st.desc),
            st.build(ctx, go));
        clear(foot,
            el('button.btn', { type: 'button', disabled: current === 0, onclick: () => go(current - 1) }, '◀ 이전'),
            el('span.grow'),
            el('button.btn.small', { type: 'button', onclick: later }, '나중에 하기'),
            !isLast && el('button.btn', { type: 'button', onclick: () => { skipped.add(st.id); go(current + 1); } }, '건너뛰기'),
            isLast && el('button.btn.small', { type: 'button', onclick: () => openSettings() }, '설정 화면 열기'),
            isLast
                ? el('button.btn.primary', { type: 'button', onclick: finish }, '설정 마치기')
                : el('button.btn.primary', { type: 'button', onclick: () => { skipped.delete(st.id); go(current + 1); } }, '다음 ▶'));
        pane.scrollTo?.(0, 0);
    };

    const ctx = {
        redraw: () => { if (pane.isConnected) draw(); },
        afterImport: async res => {
            imported = true;
            share = res?.status || await shareStatus();
            current = 0;
            draw();
        },
    };
    pane.append(
        el('div.set-head',
            el('div', el('h1.set-h', icon('compass'), '설정 도우미'),
                el('p.sub', '처음 한 번, 3단계만 간단히 채우면 됩니다. 칸을 고치면 바로 저장됩니다.')),
            el('div.set-tools', saveStateBox())),
        progress, el('div.card.setup-card', body), foot);
    autoSave(pane);
    draw();
    shareStatus().then(s => { share = s; ctx.redraw(); }).catch(() => {});
}

export function openSetup(step = 0) {
    current = Math.max(0, Math.min(STEPS.length - 1, step));
    const tab = findTab('setup');
    if (tab) { tab.rerender(); }
    return openTab({ id: 'setup', title: '설정 도우미', render: renderSetup });
}

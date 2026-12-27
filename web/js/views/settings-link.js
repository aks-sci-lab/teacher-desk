// ⚙ 설정 › 연결 칸의 작은 창들 (2026-12-25 네 칸): 쿨메신저 · 에듀파인 공문 · 크롬 확장 · 텔레그램 · 구글 캘린더 (학생 태블릿 평가는 evalcloud.js)
import { api } from '../api.js';
import { el, clear, toast, guarded, askConfirm } from '../ui.js';
import { store, loadState, folderOn } from '../store.js';
import {
    item, line, switchLine, pick, actLine, moreBox, pathField, secretField, coolConnect, folderCheck, telegramStatus, TELEGRAM_STEPS,
    autoFields, keptLine, textAuto,
} from './setfields.js';
import { kept } from '../setauto.js';

// 0.6.108 쿨메신저 자동 켜기·끄기 (선생님 요청 2026-12-03, desk/coolpower.py). 기본 끔
function coolPowerBox() {
    const state = el('p.small.muted', '');
    const today = el('div');
    const drawToday = r => {
        if (!r.today_off) return clear(today);
        const set = guarded(async on => drawToday(await api.post('/api/cool/power/today', { on })));
        clear(today, el('p.small', r.today_forced
            ? `오늘은 학교 쉬는 날(${r.today_off})이지만, 오늘만 정한 시각대로 켜고 끕니다. `
            : `오늘은 학교 쉬는 날(${r.today_off})이라 자동 켜기·끄기를 하지 않습니다. `,
        el('button.btn.small', { type: 'button', onclick: () => set(!r.today_forced) },
            r.today_forced ? '오늘도 쉬기' : '오늘만 켜기·끄기')));
    };
    const show = guarded(async () => {
        const r = await api.get('/api/cool/power');
        drawToday(r);
        clear(state,
            !r.windows ? '윈도우 PC 에서만 동작합니다.'
                : r.exe ? `쿨메신저 위치: ${r.exe}` : el('span.set-bad', '쿨메신저 실행 파일을 아직 찾지 못했습니다. 쿨메신저를 한 번 직접 켜 두면 위치를 기억합니다.'),
            r.close_ready && r.close_ready !== '찾음' && el('span.set-bad', ` 지금 켜진 쿨메신저를 끌 창: ${r.close_ready}`),
            r.warning && el('span.set-bad', ` ${r.warning}`),
            r.last && el('span', ` · 마지막: ${r.last}`));
    });
    show();
    const tryNow = action => guarded(async ev => {
        if (action === 'stop' && !(await askConfirm('쿨메신저를 지금 끕니다 (쿨메신저 [종료]와 같은 방법). 쪽지 쓰기 창이 열려 있으면 끄지 않습니다. 계속할까요?', { title: '쿨메신저 끄기', ok: '끄기' }))) return;
        const btn = ev.currentTarget;
        btn.disabled = true;
        clear(state, action === 'start' ? '켜는 중… (20초쯤)' : '끄는 중… (1분까지 기다림)');
        try {
            const r = await api.post('/api/cool/power/test', { action });
            toast(r.message, 'info', 6000);
        } finally {
            btn.disabled = false;
            show();
        }
    });
    const times = el('div', line('켜는 때와 끄는 때', '', el('span.set-two',
        el('input', { type: 'time', value: store.settings.cool_power_on || '', 'aria-label': '켜는 때', dataset: { key: 'cool_power_on', name: '켜는 때' } }),
        el('input', { type: 'time', value: store.settings.cool_power_off || '', 'aria-label': '끄는 때', dataset: { key: 'cool_power_off', name: '끄는 때' } }))), today);
    const main = switchLine('cool_power', '출근·퇴근에 맞춰 켜고 끄기', '',
        '켜는 때에 쿨메신저가 꺼져 있으면 켜고, 끄는 때에 켜져 있으면 끕니다(하루에 한 번씩). 끌 때는 쿨메신저 [종료]와 같은 방법으로 스스로 닫히게 하고, 쪽지 쓰기 창이 열려 있으면 3분씩 미루다 30분 안에 못 끄면 켜 둔 채 알려 드립니다. '
        + '끄는 때에서 30분이 지나면 끄지 않습니다(밤에 일부러 켠 것은 그대로). 업무 데스크가 켜져 있어야 합니다.');
    const sw = main.querySelector('input');
    const test = moreBox('켜고 끄기 시험', el('div.row',
        el('button.btn.small', { type: 'button', onclick: tryNow('start') }, '지금 켜 보기'),
        el('button.btn.small', { type: 'button', onclick: tryNow('stop') }, '지금 꺼 보기')), state);
    const follow = () => { times.hidden = test.hidden = !sw.checked; };   // 켜고 끄기를 쓸 때만
    follow();
    sw.addEventListener('change', follow);
    return { main: [main, times], test };
}

// 쿨메신저: 이름·켜고 끄기. 새 쪽지는 저절로 읽으므로 읽는 때·쉬는 날 칸은 다르게 정해 둔 선생님에게만 (setauto.js)
export function coolBox() {
    const power = coolPowerBox();
    return [
        coolConnect(),
        power.main,
        autoFields(
            ['cool_power_skip_off_days', () => switchLine('cool_power_skip_off_days', '학교 쉬는 날은 켜고 끄지 않기', '', '토·일요일과 학사일정에 전교가 쉬는 날(휴업일·공휴일·방학)에는 켜지도 끄지도 않습니다. 학사일정을 가져오지 않았으면 주말만 쉽니다. 한 학년만 쉬는 행사나 체육대회·고사 날은 학교 가는 날로 보고 그대로 합니다.')],
            ['watch_enabled', () => switchLine('watch_enabled', '새 쪽지·공문 바로 읽기', '끄면 정해 둔 시각에만 읽어요', '쿨메신저 쪽지 파일과 공문 폴더가 바뀌면 바로 읽습니다. PC 에 부담이 거의 없습니다.')],
            ['collect_times', () => textAuto('collect_times', '하루 수집 시각', '쉼표로 나눕니다', v => `직접 정하신 시각: ${v.join(', ') || '없음'}`,
                { value: (store.settings.collect_times || []).join(', '), placeholder: '09:00, 12:00, 15:00' })],
            ['coolmessenger_folder', () => pathField('coolmessenger_folder', '받은 파일 폴더', '이 폴더의 파일도 받은 자료로 읽습니다. 비우면 쪽지만 읽습니다.', 'coolfolder', '', folderCheck('cool'))]),
        power.test,
    ];
}

// 에듀파인 공문: 폴더가 비어 있고 업무 폴더를 쓰면 그 안의 폴더를 권함 (업무 폴더를 처음 고를 때는 저절로 정해짐, desk/edufolder.py)
export function eduBox(st) {
    const box = el('div');
    const draw = () => clear(box,
        !store.settings.edufine_folder && folderOn() && actLine("업무 폴더 안 '에듀파인 받은 공문'", '여기에 저장한 공문을 저절로 읽어요', '이 폴더 쓰기', async () => {
            store.settings = (await api.post('/api/edufine/folder', {})).settings;
            toast('공문 받는 폴더를 정했어요. 에듀파인에서 PC 저장할 때 이 폴더를 고르세요.', 'info', 6000);
            draw();
        }),
        pathField('edufine_folder', '공문 받는 폴더', '에듀파인에서 공문(한글·PDF)을 저장하는 폴더입니다. 새 공문이 생기면 날짜·마감을 저절로 찾습니다.',
            'edufine', '예: C:\\Users\\선생님\\Documents\\공문', folderCheck('edufine')));
    draw();
    return [box, !st.pdf_ready && el('p.small.muted', 'PDF 읽기가 꺼져 있습니다. 명령 프롬프트에서 pip install pypdf 를 실행하고 다시 켜세요.')];
}

// 텔레그램: 칸 수를 줄이는 것은 텔레그램 개편 T7 과 함께 (그때까지 예전 칸을 그대로 두고 자주 안 쓰는 것만 접음)
export function telegramBox() {
    const linked = !!store.state?.telegram?.linked;
    return [
        !linked && item('텔레그램 연결 방법 BotFather 봇 만들기', TELEGRAM_STEPS()),
        secretField('telegram_token', '봇 토큰', '', 'BotFather 가 준 토큰'),
        item('텔레그램 상태 연결 코드 시험 알림 연결 끊기', telegramStatus()),
        line('새 자료 알림에 담을 내용', '‘개수만’이면 쪽지 요약·원문·사진도 보내지 않아요', pick('telegram_detail', '새 자료 알림에 담을 내용', [['counts', '개수만'], ['titles', '제목까지'], ['summary', '요약까지']], 'titles')),
        switchLine('telegram_cool_summary', '쪽지를 AI 로 요약해 받기', '', '새 쪽지마다 AI 가 보낸 사람·업무 내용·마감·첨부·긴급 여부로 요약해 보냅니다(AI 쓰기를 켠 경우만, 한 번에 3건까지). 학생 이름은 가려서 AI 에 보내고 요약에서도 가립니다. 3분 안에 요약하지 못하면 [원문] 단추만 보냅니다.'),
        switchLine('telegram_photos', '쪽지 사진 받기', '', '새 쪽지의 사진을 한 번에 10장까지 보냅니다. 사진 속 내용은 가릴 수 없으니 학생 정보가 든 사진이 걱정되면 끄세요.'),
        switchLine('telegram_remind', '다가오는 일정·할 일 알림', '', '시각이 정해진 일은 30분 전에, 날짜만 있는 일은 그날 아침 7시 30분에 한 번 묶어서 보냅니다. 같은 일은 두 번 보내지 않고, 끝낸 일은 보내지 않습니다.'),
        switchLine('telegram_cool_send', '텔레그램에서 쪽지 보내기', '', '"쪽지 이름 내용"·"답장 3 내용" 처럼 보내면 받는 사람·내용을 보여 주고, [보내기]를 누르면 이 PC 의 쿨메신저로 보냅니다. 쿨메신저가 켜져 있어야 하고, PC 화면이 잠겨 있으면 풀린 뒤에 보내며 그날 안에 풀리지 않으면 버립니다.'),
        moreBox('더 보기',
            switchLine('telegram_cool_text', '쪽지 원문 받기', '이름·내용이 그대로 갑니다', '새 쪽지의 원문을 그대로 보냅니다(한 번에 5건까지). 끄면 제목·요약만 보냅니다. 다만 100자 이하 짧은 쪽지를 AI 요약으로 보내는 경우에는 요약 대신 원문을 보냅니다.'),
            switchLine('telegram_cool_photo_fetch', '그림 첨부 저절로 받기', "쪽지가 '읽음'으로 바뀝니다", "받으려면 메시지관리함에서 그 쪽지를 눌러야 해서, 선생님이 보기 전에 '읽음'으로 바뀝니다. 꺼 두어도 텔레그램 알림의 [📎 첨부 받기]로 그때그때 받을 수 있습니다. 켜면 그림 파일이 붙은 새 쪽지를 한 번에 3건까지, 마우스·키보드를 8초 넘게 안 쓸 때만 받습니다. '쪽지 사진 받기'와 '텔레그램에서 쪽지 보내기'를 함께 켜야 합니다."),
            switchLine('telegram_docwrite', '텔레그램에서 문서 작성', '', '"/문서 2학기 과학과 협의회 회의록" 처럼 보내면 관련 파일 후보를 보여 주고, AI 로 만든 문서를 텔레그램으로 돌려보냅니다. 달라고 할 때만 보내며, 만든 문서에 학생 이름이 들어 있으면 보내지 않고 PC 에서 받으라고 안내합니다. 보낸 서식·참고자료·만든 문서는 텔레그램 서버를 거칩니다.'),
            switchLine('telegram_calllog', '통화·문자 기록 받기', '', '폰의 백업 앱이 내보낸 통화·문자 파일을 봇에게 보내면 학부모 번호와 맞는 것만 상담 초안으로 만들어 PC 의 상담 화면에 쌓아 둡니다(14일 뒤 지움, PC 에서 확인해야 저장). 연결된 선생님 채팅에서 온 파일만 받고, 처리한 뒤 봇이 그 파일 메시지를 지웁니다. 보낸 파일은 텔레그램 서버를 거칩니다.'),
            item('봇에게 보낼 수 있는 말 명령 도움말', el('details.set-adv', el('summary', '봇에게 보낼 수 있는 말'), el('ul.small',
                el('li', '브리핑: 오늘 일정·마감과 AI 요약'),
                el('li', 'AI 검색 다음 주 연수 언제야?: 맞는 자료를 찾아 AI 가 읽고 답합니다. 그냥 물으면 [이 내용으로 AI 검색] 단추가 나옵니다'),
                el('li', '검색 낱말: 제목·요약과 [원문]·[파일] 단추. 원문·원본 파일은 단추를 누르거나 "원문 2"·"파일 2" 를 보낼 때만 갑니다'),
                el('li', '조퇴 7 13:30 · 외출 7 13:30 14:30: 번호로 발급, 사유는 단추로. 사유는 텔레그램에 쓰지 않습니다'),
                el('li', '쪽지 김철수 내용 · 답장 2 내용: 쿨메신저로 보내기. [보내기]를 눌러야 보냅니다'),
                el('li', '메뉴 · 도움말 · 취소 · 상태'))))),
    ];
}

// 크롬 확장: 화면 보내기(단축키)·나이스 자동입력 확장이 데스크와 이어지는 연결. 앱 폴더의 확장은 키를 저절로 읽음
export function captureBox() {
    const box = el('div');
    const act = action => guarded(async () => { draw(await api.post('/api/capture', { action })); });
    const draw = c => {
        clear(box,
            actLine('확장 연결', c.enabled ? '켜져 있습니다' : '켜기 전에는 어떤 화면도 받지 않습니다', c.enabled ? '연결 끄기' : '연결 켜기',
                act(c.enabled ? 'disable' : 'enable'), { danger: c.enabled }),
            !c.folder_exists && el('p.small.set-bad', '확장 프로그램 폴더를 찾지 못했습니다. 업데이트 뒤에 다시 확인하세요.'),
            item('설치 방법 확장 프로그램 로드', el('details.set-adv', { open: !c.enabled }, el('summary', '설치 방법'), el('ol.small',
                el('li', '크롬 주소창에 chrome://extensions 를, 엣지는 edge://extensions 를 입력해 엽니다.'),
                el('li', '오른쪽 위 "개발자 모드"를 켭니다.'),
                el('li', '"압축해제된 확장 프로그램을 로드합니다"(엣지: "압축 풀린 항목 로드")를 누르고 이 폴더를 고릅니다: ', el('code', c.folder)),
                el('li', '처음 한 번만 하면 됩니다. 업데이트 뒤에도 확장이 스스로 다시 읽습니다. 나이스 자동입력 확장(neis-work-auto 폴더)도 같은 방법입니다.'),
                el('li', '에듀파인·나이스 화면에서 Alt+Shift+S 를 누르면 지금 보이는 글이 받은 자료로 들어옵니다. 글을 드래그로 고른 뒤 누르면 고른 글만 보냅니다. 읽은 글은 이 PC 밖으로 나가지 않습니다.')))),
            c.enabled && store.settings.dev_mode && item('연결 키 복사 새로 만들기', el('details.set-adv', el('summary', '연결 키'),
                el('p.small', '앱 폴더의 확장은 키를 저절로 읽습니다. 다른 폴더에 둔 확장만 옵션에 붙여 넣으세요. 이 키를 아는 프로그램은 화면을 보낼 수 있으니 다른 사람에게 알려 주지 마세요.'),
                el('input', { type: 'text', readonly: true, value: c.key, 'aria-label': '연결 키', onclick: ev => ev.target.select() }),
                el('p.small.muted', `업무 데스크 주소: ${c.url}`),
                el('div.row',
                    el('button.btn.small', { type: 'button', onclick: guarded(async () => { await navigator.clipboard.writeText(c.key); toast('연결 키를 복사했습니다'); }) }, '키 복사'),
                    el('button.btn.small', { type: 'button', onclick: act('renew') }, '키 새로 만들기')))));
    };
    guarded(async () => draw(await api.get('/api/capture')))();
    return box;
}

// 선생님 본인 구글 캘린더와 일정 공유 (0.5.91): 가져오기(비공개 iCal 주소) · 올리기(내 계정의 Apps Script 웹 앱)
function gcalStatusLine(g) {
    const st = g.status || {};
    const lines = [];
    if (g.import_on) {
        const s = st.import || {};
        lines.push(el('p.small.gcal-st', { className: `small gcal-st${s.ok === false ? ' bad' : ''}` },
            !g.ical_set ? '가져오기: 주소를 넣어 주세요'
                : s.ok === false ? `가져오기 실패: ${s.error} (${s.retry || ''})`
                    : s.at ? `가져오기: ${s.at} 에 ${s.count ?? 0}건 가져옴 (30분마다)` : '가져오기: 곧 가져옵니다'));
    }
    if (g.push_on) {
        const s = st.push || {};
        lines.push(el('p.small.gcal-st', { className: `small gcal-st${s.ok === false ? ' bad' : ''}` },
            !(g.push_set && g.key_set) ? '올리기: 스크립트를 만들고 웹 앱 주소를 넣어 주세요'
                : s.ok === false ? `올리기 실패: ${s.error} — 보낼 것 ${g.pending ?? '?'}건은 ${s.retry || '잠시 뒤'} 다시 보냅니다`
                    : `올리기: ${s.at ? `${s.at} 에 마지막으로 보냄` : '아직 보내지 않음'} · 보낼 것 ${g.pending ?? 0}건`));
    }
    if (!lines.length) lines.push(el('p.small.muted', g.ical_set || g.push_set ? '꺼 두셨어요. 아래에서 켜면 다시 시작합니다.' : '선생님 본인 구글 계정하고만 주고받습니다. 아래 주소를 넣으면 시작합니다.'));
    return lines;
}

export function gcalBox() {
    const status = el('div');
    const scriptArea = el('div');
    const types = el('div');
    const onOff = { import: el('div'), push: el('div') };   // 켜고 끄기는 주소를 넣은 뒤에만 (주소를 넣으면 저절로 켜짐, 지우면 꺼짐)
    let g = null;
    const draw = data => {
        g = data;
        clear(status, gcalStatusLine(g));
        buttons.hidden = erase.hidden = !(g.ical_set || g.push_set);
        clear(onOff.import, (g.ical_set || g.import_on) && switchLine('gcal_import', '구글 일정을 달력에 보이기', '30분마다 읽기만 합니다'));
        clear(onOff.push, (g.push_set || g.push_on) && switchLine('gcal_push', '내 일정을 구글에 올리기', '고치고 지운 것도 1분 안에'));
        // 올릴 종류를 고르는 칸은 없앰(12-25 네 칸). 예전에 다르게 골라 둔 선생님은 그대로 두고, 저절로 값으로 돌리는 단추만
        if (!types.childElementCount && kept(store.settings, 'gcal_push_types')) {
            types.append(keptLine('gcal_push_types', '올릴 일정 종류', v => `직접 고르셨던 대로: ${g.type_labels.filter(([k]) => v.includes(k)).map(x => x[1]).join(', ') || '없음'}`,
                { auto: '이제 직접 넣은 일정·마감·학사일정을 올려요' }));
        }
    };
    const refresh = guarded(async () => draw(await api.get('/api/gcal')));
    const act = (action, done) => guarded(async () => {
        const r = await api.post('/api/gcal', { action });
        draw(r);
        done?.(r);
    });
    const checkBtn = el('button.btn.small', { type: 'button', onclick: act('check', r => {
        const c = r.check || {};
        const msg = [
            c.import && (c.import.ok === true ? `가져오기 성공 (${c.import.count}건)` : c.import.ok === false ? `가져오기 실패: ${c.import.error}` : '가져오기는 꺼져 있음'),
            c.push && (c.push.ok ? `올리기 연결 성공 (캘린더: ${c.push.calendar})` : `올리기 실패: ${c.push.error}`),
        ].filter(Boolean).join(' · ');
        toast(msg, c.push?.ok === false || c.import?.ok === false ? 'error' : 'info', 7000);
    }) }, '연결 확인');
    const makeScript = guarded(async () => {
        if (g?.key_set && !(await askConfirm('비밀 키를 새로 만들면 이미 배포한 스크립트는 더 이상 쓸 수 없습니다. 새 스크립트를 붙여 넣고 "새 버전"으로 다시 배포해야 합니다. 새로 만들까요?', { title: '비밀 키 새로 만들기', ok: '새로 만들기', danger: true }))) return;
        const r = await api.post('/api/gcal', { action: 'script' });
        draw(r);
        const ta = el('textarea.gcal-script', { readonly: true, onclick: e => e.target.select() }, r.script);
        clear(scriptArea,
            el('p.small', '아래 글 전체를 복사해 Apps Script 편집기에 붙여 넣으세요. 이 글에는 비밀 키가 들어 있어 이 화면을 닫으면 다시 보여 주지 않습니다 (필요하면 새로 만들기).'),
            ta,
            el('div.row', el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => {
                await navigator.clipboard.writeText(r.script);
                toast('스크립트를 복사했습니다');
            }) }, '스크립트 복사')));
    });
    const buttons = el('div.row', { hidden: true }, checkBtn,
        el('button.btn.small', { type: 'button', onclick: act('import', () => toast('구글 캘린더 일정을 가져왔습니다')) }, '지금 가져오기'),
        el('button.btn.small', { type: 'button', onclick: act('push', r => toast(`${r.result.sent}건 보냈습니다${r.result.pending ? ` (남은 것 ${r.result.pending}건)` : ''}`)) }, '지금 보내기'));
    const erase = moreBox('주소 지우기', el('div.row',
        el('button.btn.small', { type: 'button', onclick: act('clear_ical', () => { loadState().then(() => icalField.sync()); toast('가져오는 주소를 지웠습니다'); }) }, '가져오는 주소 지우기'),
        el('button.btn.small', { type: 'button', onclick: act('clear_push', () => { loadState().then(() => pushField.sync()); toast('올리는 주소를 지웠습니다'); }) }, '올리는 주소 지우기')));
    erase.hidden = true;
    const icalField = secretField('gcal_ical_url', '가져오는 주소', '넣으면 구글 일정이 달력에 보입니다.', 'https://calendar.google.com/calendar/ical/…/basic.ics', refresh);
    const pushField = secretField('gcal_push_url', '올리는 주소', '넣으면 내 일정을 구글 캘린더에 올립니다.', 'https://script.google.com/macros/s/…/exec', refresh);
    refresh();
    return el('div.gcal-box',
        item('구글 캘린더 상태 연결 확인 동기화', status, buttons),
        icalField,
        item('비공개 주소 iCal 구글 캘린더 설정', el('details.set-why', el('summary', '이 주소는 어디서 복사하나요'),
            el('ol.small',
                el('li', '컴퓨터에서 구글 캘린더(calendar.google.com)를 엽니다.'),
                el('li', '왼쪽 "내 캘린더"에서 내 이름 캘린더 옆 ⋮ → "설정 및 공유"를 누릅니다.'),
                el('li', '아래쪽 "캘린더 통합"의 "비공개 주소(iCal 형식)" 옆 복사 단추를 누릅니다. ("공개 주소"가 아닙니다.)'),
                el('li', '위 칸에 붙여 넣고 [저장]을 누릅니다. 이 주소를 아는 사람은 일정을 볼 수 있으니 다른 곳에 붙여 넣지 마세요.')))),
        onOff.import,
        pushField,
        item('Apps Script 웹 앱 배포 스크립트 비밀 키', el('details.set-why', el('summary', '이 주소는 어떻게 만드나요'),
            el('ol.small',
                el('li', '아래 [스크립트 만들기]를 누르고 [스크립트 복사]를 누릅니다.'),
                el('li', '내 구글 계정으로 script.google.com 을 열고 "새 프로젝트"를 누릅니다. 이름은 "업무 데스크 일정" 처럼 정합니다.'),
                el('li', '편집기에 원래 있던 글을 모두 지우고 복사한 스크립트를 붙여 넣은 뒤 저장(💾)합니다.'),
                el('li', '오른쪽 위 "배포" → "새 배포" → 톱니(⚙) → "웹 앱"을 고릅니다.'),
                el('li', '"다음 사용자 인증 정보로 실행: 나", "액세스 권한이 있는 사용자: 모든 사용자"로 하고 "배포"를 누릅니다.'),
                el('li', '"액세스 승인" → 내 계정 → "고급" → "(안전하지 않음)으로 이동" → "허용"을 누릅니다. 내가 만든 스크립트라 이렇게 나옵니다.'),
                el('li', '나온 "웹 앱 URL"(…/exec)을 복사해 위 칸에 붙여 넣고 [저장] → 맨 위 [연결 확인]을 누릅니다.')),
            el('div.row', el('button.btn.small', { type: 'button', onclick: makeScript }, '스크립트 만들기 (새 비밀 키)')),
            scriptArea)),
        onOff.push,
        types,
        erase);
}

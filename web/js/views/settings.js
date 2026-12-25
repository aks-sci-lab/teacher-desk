// ⚙ 설정 (0.5.79 개편): 왼쪽 묶음 목록 + 오른쪽 내용, 검색 칸, 항목마다 한 줄 설명, 고급은 접기.
// 칸은 고치면 바로 저장되고(저장 상태는 위에 표시), 잘못된 값은 칸 아래에 바로 안내합니다.
// 설정 키 이름·config.json 형식은 예전 그대로입니다 (새 키는 설정 도우미 상태 setup_wizard 하나).
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, download, askConfirm } from '../ui.js';
import { openTab, findTab, on, devViews, showView, menuList, setMenuOn, setMenusHidden, moveMenuStep, setMenuLabel, resetMenus } from '../shell.js';
import { store, loadState, saveSettings } from '../store.js';
import { checkUpdate, startUpdate } from '../update.js';
import { openTimetable } from './timetable.js';
import { openSchoolCal } from './schoolcal.js';
import { openRoster } from './passes.js';
import { openWholeRoster } from './roster.js';   // 학교 전체 명렬(평가·채점이 같이 씀, 12-16)
import { openSetup } from './setup.js';
import { openShareExport, openShareImport } from './share.js';
import { cloudBox, cloudLine } from './cloud.js';
import { evalCloudBox, evalCloudLine } from './evalcloud.js';
import { mydataBoxes, mydataLine } from './mydata.js';
import { folderGroup } from './settings-folder.js';   // 📂 업무 폴더 칸 (파일 정리 F4)
import {
    item, textField, pathField, checkField, selectField, secretField, autoSave, saveStateBox,
    coolConnect, folderCheck, telegramStatus, refreshTelegramBoxes, aiCheck, aiWindowLine, localModelField, TELEGRAM_STEPS, modelPicker,
} from './setfields.js';
import { matches } from '../setup-rules.js';

// 0.6.26 CLI AI [연결] 단추 하나: 없으면 설치 → 로그인 창 → 시험 질문 → (원하면) 이 CLI 로 쓰기
const wait = ms => new Promise(r => setTimeout(r, ms));
const cliStatus = async provider => {
    const r = await api.get('/api/cli/status');
    return { ...r, tool: r.tools.find(t => t.provider === provider) };
};

function cliRow(tool, pane) {
    const pill = el('span.pill');
    const msg = el('div.small');
    const btn = el('button.btn.small.primary', { type: 'button' }, '연결');
    const paint = (t, ok = false) => {
        pill.className = 'pill' + (ok ? ' ok' : t.installed ? ' warn' : '');
        pill.textContent = ok ? '연결됨' : !t.installed ? '설치 안 됨' : t.logged_in ? '로그인 기록 있음' : '로그인 필요';
    };
    paint(tool);
    const say = (...parts) => clear(msg, ...parts);
    const alive = () => btn.isConnected;
    const useBtn = provider => el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        await saveSettings({ ai_work_provider: provider, ai_provider: provider });
        const sel = pane.querySelector('[data-key="ai_work_provider"]');
        if (sel) sel.value = provider;
        toast(`${tool.label} 를 업무자료 AI 와 일반 질문에 씁니다`);
    }) }, '업무자료 AI·일반 질문에 이 CLI 쓰기');

    // 로그인: Claude·Gemini 는 검은 창, Codex 는 로그인 주소 단추 (0.6.102). 로그인 기록이 생기면 상태를 돌려 줌
    const login = async () => {
        const before = (await cliStatus(tool.provider)).tool?.login_at || 0;
        const r = await api.post('/api/cli/login', { provider: tool.provider });
        let skip = false;
        const done = el('button.btn.small', { type: 'button', onclick: () => { skip = true; } }, '로그인 끝났어요');
        if (r.url) {
            say(el('p', el('a.btn.small.primary', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, '브라우저에서 로그인 열기')),
                el('p.small', r.guide), el('div.row', done));
        } else {
            say(el('p', '검은 창(로그인 창)을 열었습니다. 작업 표시줄에서 창을 확인하세요.'), el('p.small', r.guide), el('div.row', done));
        }
        let t;
        for (let i = 0; i < 300 && !skip && alive(); i++) {   // 최대 10분
            await wait(2000);
            ({ tool: t } = await cliStatus(tool.provider));
            if (t.logged_in && t.login_at > before) break;   // 로그인 기록이 새로 생기거나 바뀜
        }
        if (!(t?.logged_in && t.login_at > before) && !skip) { say(el('p.set-bad', '로그인을 기다리다 멈췄습니다. 다시 [연결]을 누르세요.')); return null; }
        return t || (await cliStatus(tool.provider)).tool;
    };

    btn.onclick = guarded(async () => {
        btn.disabled = true;
        try {
            let { tool: t, job } = await cliStatus(tool.provider);
            // 1) 설치
            if (!t.installed) {
                job = (await api.post('/api/cli/install', { provider: tool.provider })).job;
                while (job.running && alive()) {
                    say(el('p.muted', `${job.step}…`), job.log.length ? el('p.small.muted', job.log[job.log.length - 1]) : null);
                    await wait(2000);
                    ({ tool: t, job } = await cliStatus(tool.provider));
                }
                if (job.error) { say(el('p.set-bad', job.error)); return; }
                paint(t);
            }
            // 2) 로그인 (로그인 기록 파일이 생길 때까지 기다림, 못 알아채면 단추로 넘어가기)
            if (!t.logged_in) {
                t = await login();
                if (!t) return;
            }
            // 3) 시험 질문
            say(el('p.muted', '짧은 시험 질문으로 확인하는 중… (학교 자료는 보내지 않습니다, 1분 안팎)'));
            try {
                await api.post('/api/cli/verify', { provider: tool.provider });
            } catch (e) {
                // 0.6.102 로그인 기록 파일이 있어도 실제로는 로그인이 덜 됐을 수 있음 → 로그인 창을 다시 띄울 단추
                say(el('p.set-bad', e.message), el('p.small', '로그인이 덜 끝났으면 [로그인 다시]를 누른 뒤 [연결]을 다시 누르세요.'),
                    el('div.row', el('button.btn.small', { type: 'button', onclick: guarded(async ev => {
                        ev.currentTarget.disabled = true;
                        if (await login()) say(el('p.small', '로그인을 마쳤으면 [연결]을 다시 눌러 확인하세요.'));
                    }) }, '로그인 다시')));
                return;
            }
            paint(t, true);
            say(el('p.set-good', `${tool.label} 연결됨`), el('div.row', useBtn(tool.provider)),
                el('p.small.muted', '이 CLI 로 쓰면 쪽지·공문 내용(학생 이름은 가림)이 그 회사로 전송됩니다.'));
        } catch (e) {
            say(el('p.set-bad', e.message));
        } finally {
            btn.disabled = false;
        }
    });
    return el('div.set-cli', el('div.row', el('strong', tool.label), pill, btn), msg);
}

function cliConnect(pane) {
    const box = el('div', el('p.small.muted', 'CLI 확인 중…'));
    api.get('/api/cli/status').then(r => clear(box,
        el('p.small', '[연결]을 누르면 없을 때 설치하고, 로그인 창을 띄우고, 짧은 질문으로 확인까지 합니다. 선생님은 브라우저에서 로그인만 하시면 됩니다.'),
        ...r.tools.filter(t => !HIDE_CLI.has(t.provider) || t.provider === r.work).map(t => cliRow(t, pane)))).catch(e => clear(box, el('p.set-bad', e.message)));
    return box;
}

function aiSetup(pane) {
    const result = el('div');
    const check = el('button.btn', { onclick: guarded(async () => {
        check.disabled = true;
        clear(result, el('p.muted', '이 PC의 CPU·메모리·그래픽과 여유 공간을 확인하는 중…'));
        try {
            const spec = await api.post('/api/ai/setup/spec');
            const recommendation = spec.recommendation;
            const model = el('select', recommendation.models.map(m => el('option', {
                value: m.id, disabled: !m.eligible, selected: m.id === recommendation.selected,
            }, `${m.name}${m.eligible ? '' : ' — ' + m.reasons.join(', ')}`)));
            const port = el('input', { type: 'number', min: 1024, max: 65535, value: 1234 });
            const notice = el('p.small');
            const selectedModel = () => recommendation.models.find(m => m.id === model.value);
            const explain = () => { notice.textContent = selectedModel()?.description || ''; };
            model.onchange = explain;
            explain();
            const message = el('div');
            const apply = el('button.btn', { disabled: !recommendation.selected, onclick: guarded(async () => {
                const selection = { model: model.value, port: Number(port.value) };
                apply.disabled = true;
                model.disabled = true;
                port.disabled = true;
                pane.dataset.setupBusy = '1';
                clear(message, el('p.muted', '로컬 모델의 짧은 답변까지 확인하는 중… 모델에 따라 1~2분 걸릴 수 있습니다. 학교 자료는 보내지 않습니다.'));
                try {
                    const r = await api.post('/api/ai/setup/apply', selection);
                    for (const [key, value] of Object.entries({
                        ai_base: r.settings.ai_base, ai_model: r.settings.ai_model, ai_input_size: r.settings.ai_input_size,
                    })) {
                        const input = pane.querySelector(`[data-key="${key}"]`);
                        if (input) { input.value = value; input.dispatchEvent(new Event('input')); }
                    }
                    pane.querySelector('[data-key="ai_enabled"]').checked = true;
                    await loadState();
                    clear(message, el('p', '연결과 설정 저장을 마쳤습니다. 브리핑에서 요약하거나 텔레그램으로 질문하세요.'));
                } catch (e) {
                    clear(message, el('p', { style: 'color: var(--danger)' }, e.message));
                } finally {
                    apply.disabled = false;
                    model.disabled = false;
                    port.disabled = false;
                    delete pane.dataset.setupBusy;
                }
            }) }, '3. 연결 확인 후 적용');
            clear(result,
                el('p.small', `CPU: ${spec.cpu} · ${spec.cores}개 논리 코어`),
                el('p.small', `메모리 ${spec.ram_gb}GB / 현재 사용 가능 ${spec.free_gb}GB · 남은 디스크 ${spec.disk_gb}GB`),
                el('p.small', `그래픽: ${(spec.gpus || []).join(', ') || '확인 안 됨'}`),
                el('p.small', spec.lms_installed ? 'LM Studio 명령 도구가 있습니다. 기존 설치를 재사용합니다.' : 'LM Studio가 없으면 배치파일에서 설치 여부를 먼저 묻습니다.'),
                el('label.field', el('span', '추천 모델'), model), notice,
                !recommendation.selected && el('p', '현재 여유 사양으로는 권장할 모델이 없습니다. 다른 프로그램을 닫고 다시 확인하거나 기존 AI 설정을 사용하세요.'),
                el('label.field', el('span', 'AI 서버 포트 (업무 데스크와 달라야 함)'), port),
                el('p.small.muted', recommendation.note),
                el('button.btn', { disabled: !recommendation.selected, onclick: guarded(async () => {
                    const res = await api.post('/api/ai/setup/batch', { model: model.value, port: Number(port.value) });
                    download(await res.blob(), 'setup-local-ai.bat');
                    clear(message, el('p', '받은 배치파일을 더블클릭하세요. 모델은 수 GB라 오래 걸릴 수 있습니다. 설치 직후에는 LM Studio를 한 번 열어 초기 설정을 마친 뒤 배치파일을 다시 실행하세요.'));
                }) }, '2. 설치·실행 배치파일 받기'), apply, message);
        } catch (e) {
            clear(result, el('p', { style: 'color: var(--danger)' }, e.message));
        } finally {
            check.disabled = false;
        }
    }) }, '1. PC 사양 확인·모델 추천');
    return el('div', el('p.small', '다운로드할 때만 인터넷을 사용합니다. 학교 자료는 이 PC의 AI로만 보냅니다. 기존 AI 설정은 마지막 [적용] 전까지 바꾸지 않습니다.'), check, result);
}

// 0.6.42 개발자 모드: '지금 버전' 글자를 3초 안에 7번 누르면 켜고 끔 (선생님 "개발자용 기능은 나만 보이게").
// 켜면 위쪽 막대에 텔레그램·드라이브·기록이 보이고, 아래 기록 칸을 쓸 수 있음. 이 PC 의 config.json 에만 저장.
let devTaps = [];
const devOnly = node => { node.classList.add('dev-only'); return node; };
const devTap = guarded(async () => {
    const now = Date.now();
    devTaps = [...devTaps.filter(t => now - t < 3000), now];
    if (devTaps.length < 7) return;
    devTaps = [];
    const on = !document.body.classList.contains('dev');
    await api.put('/api/settings', { dev_mode: on });
    document.body.classList.toggle('dev', on);
    toast(on ? '개발자 모드를 켰습니다 (이 PC 만)' : '개발자 모드를 껐습니다');
});

// 업데이트: 지금 버전·배포된 최신 버전·[새 버전 확인]·[지금 업데이트] (프로그램을 따로 끌 필요 없음)
function updateBox(st) {
    const box = el('div');
    const draw = u => {
        clear(box,
            el('p.small', { onclick: devTap, tabindex: 0, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); devTap(); } } }, `지금 버전: ${st.version || ''}` + (u?.latest ? ` · 배포된 최신: ${u.latest}` : '')
                + (u?.checked_at ? ` · 확인 ${u.checked_at}` : '')),
            u?.error && el('p.small', { style: 'color: var(--danger)' }, u.error),
            u?.available
                ? el('p.small', { style: 'color: var(--ok); font-weight: 700' }, `새 버전 ${u.latest} 이 있습니다.`)
                : (u?.checked_at && !u.error && el('p.small', { style: 'color: var(--ok)' }, '최신 버전입니다.')),
            u && !u.portable && el('p.small.muted', '개발용 폴더라 화면에서 업데이트할 수 없습니다 (git 으로 받으세요).'),
            el('div.row',
                el('button.btn.small', { onclick: guarded(async () => draw(await checkUpdate())) }, '새 버전 확인'),
                u?.available && u.portable && el('button.btn.small.primary', { onclick: startUpdate }, '지금 업데이트')));
    };
    draw(store.state?.update);
    return box;
}

// 브라우저 단축키로 화면 보내기: 연결 켜기·연결 키·확장 프로그램 설치 안내
function captureBox() {
    const box = el('div');
    const act = action => guarded(async () => { draw(await api.post('/api/capture', { action })); });
    const draw = c => {
        clear(box,
            c.enabled
                ? el('div',
                    el('p', { style: 'color: var(--ok); font-weight: 700' }, '✅ 연결이 켜져 있습니다 — 앱 폴더의 확장은 키를 저절로 읽어요'),
                    el('label.field', el('span', '연결 키 (앱 폴더의 확장은 붙여 넣지 않아도 됨 — 다른 폴더의 확장만 옵션에 붙여 넣기)'),
                        el('input', { type: 'text', readonly: true, value: c.key, onclick: ev => ev.target.select() }),
                        el('span.hint', `업무 데스크 주소: ${c.url} — 이 키를 아는 프로그램만 화면을 보낼 수 있습니다. 다른 사람에게 알려 주지 마세요.`)),
                    el('div.row',
                        el('button.btn.small', { onclick: guarded(async () => { await navigator.clipboard.writeText(c.key); toast('연결 키를 복사했습니다'); }) }, '키 복사'),
                        el('button.btn.small', { onclick: act('renew') }, '키 새로 만들기'),
                        el('button.btn.small.danger', { onclick: act('disable') }, '연결 끄기')),
                    el('ol.small', { style: 'margin: 12px 0 0; padding-left: 1.2em' },
                        el('li', '크롬 또는 엣지 주소창에  chrome://extensions  (엣지는 edge://extensions) 를 입력해 엽니다.'),
                        el('li', '오른쪽 위 "개발자 모드"를 켭니다.'),
                        el('li', ['"압축해제된 확장 프로그램을 로드합니다"(엣지: "압축 풀린 항목 로드")를 누르고 이 폴더를 고릅니다: ',
                            el('code', c.folder)]),
                        el('li', '처음 한 번만 하면 됩니다. 연결 키는 데스크가 확장 폴더에 넣어 두어 저절로 연결되고, 업데이트 뒤에도 확장이 스스로 다시 읽습니다. 나이스 자동입력 확장(neis-work-auto 폴더)도 같은 방법으로 로드합니다.'),
                        el('li', '에듀파인 화면에서 Alt+Shift+S 를 누르면 지금 보이는 글이 받은 자료(출처: 에듀파인)로 들어옵니다. 글을 드래그로 고른 뒤 누르면 고른 글만 보냅니다.')),
                    !c.folder_exists && el('p.small', { style: 'color: var(--danger)' }, '확장 프로그램 폴더를 찾지 못했습니다. 업데이트 뒤에 다시 확인하세요.'))
                : el('div',
                    el('p.small', '에듀파인(*.use.go.kr)·나이스(*.neis.go.kr) 화면에서 단축키를 누르면 지금 보이는 글을 이 PC 의 업무 데스크로 보내 받은 자료에 넣고, 날짜·마감을 찾습니다. 읽은 글은 이 PC 밖으로 나가지 않습니다. 켜기 전에는 어떤 화면도 받지 않습니다.'),
                    el('div.row', el('button.btn.small.primary', { onclick: act('enable') }, '연결 켜기'))));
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
    if (!lines.length) lines.push(el('p.small.muted', '꺼져 있습니다. 아래에서 켜면 그때부터 선생님 구글 계정과 주고받습니다.'));
    return lines;
}

function gcalBox() {
    const status = el('div');
    const scriptArea = el('div');
    const types = el('div.gcal-types');
    let g = null;
    const draw = data => {
        g = data;
        clear(status, gcalStatusLine(g));
        clear(types, g.type_labels.map(([k, label]) => el('label.check',
            el('input', { type: 'checkbox', checked: g.types.includes(k), onchange: guarded(async ev => {
                const on = new Set(g.types);
                if (ev.target.checked) on.add(k); else on.delete(k);
                await saveSettings({ gcal_push_types: [...on] });
                toast(`${label}: ${ev.target.checked ? '올림' : '올리지 않음'}`, 'info', 1500);
                draw(await api.get('/api/gcal'));
            }) }),
            el('span', label))));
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
    refresh();
    return el('div.gcal-box',
        item('구글 캘린더 상태 연결 확인 동기화', el('div.field', el('span', '지금 상태')), status,
            el('div.row', checkBtn,
                el('button.btn.small', { type: 'button', onclick: act('import', () => toast('구글 캘린더 일정을 가져왔습니다')) }, '지금 가져오기'),
                el('button.btn.small', { type: 'button', onclick: act('push', r => toast(`${r.result.sent}건 보냈습니다${r.result.pending ? ` (남은 것 ${r.result.pending}건)` : ''}`)) }, '지금 보내기'))),
        el('h3', '① 가져오기: 구글 캘린더 → 업무 데스크 달력'),
        checkField('gcal_import', '구글 캘린더 일정을 달력에 보이기',
            '켜면 30분마다(켤 때도) 선생님 구글 캘린더를 읽어 달력에 "구글" 표시로 보여 줍니다. 읽기만 하며, 업무 데스크가 올린 일정은 다시 가져오지 않습니다.'),
        item('비공개 주소 iCal 구글 캘린더 설정',
            el('ol.small',
                el('li', '컴퓨터에서 구글 캘린더(calendar.google.com)를 엽니다.'),
                el('li', '왼쪽 "내 캘린더"에서 내 이름 캘린더 옆 ⋮ → "설정 및 공유"를 누릅니다.'),
                el('li', '아래쪽 "캘린더 통합"의 "비공개 주소(iCal 형식)" 옆 복사 단추를 누릅니다. ("공개 주소"가 아닙니다.)'),
                el('li', '아래 칸에 붙여 넣고 [저장]을 누릅니다. 이 주소를 아는 사람은 일정을 볼 수 있으니 다른 곳에 붙여 넣지 마세요.'))),
        secretField('gcal_ical_url', '비공개 주소(iCal 형식)', '이 PC 의 설정 파일에만 저장되고 화면에 다시 보이지 않습니다.',
            'https://calendar.google.com/calendar/ical/…/basic.ics', refresh),
        el('h3', '② 올리기: 업무 데스크 일정 → 선생님 구글 캘린더'),
        checkField('gcal_push', '업무 데스크 일정을 내 구글 캘린더에 올리기',
            '새로 만들기·고치기·지우기를 1분 안에 반영합니다. 인터넷이 끊겨도 업무 데스크는 그대로 쓰고, 못 보낸 것은 나중에 저절로 다시 보냅니다. 선생님 본인 계정에만 올라갑니다.'),
        item('Apps Script 웹 앱 배포 스크립트 비밀 키',
            el('ol.small',
                el('li', ['아래 [스크립트 만들기]를 누르고 [스크립트 복사]를 누릅니다.']),
                el('li', '내 구글 계정으로 script.google.com 을 열고 "새 프로젝트"를 누릅니다. 이름은 "업무 데스크 일정" 처럼 정합니다.'),
                el('li', '편집기에 원래 있던 글을 모두 지우고 복사한 스크립트를 붙여 넣은 뒤 저장(💾)합니다.'),
                el('li', '오른쪽 위 "배포" → "새 배포" → 톱니(⚙) → "웹 앱"을 고릅니다.'),
                el('li', '"다음 사용자 인증 정보로 실행: 나", "액세스 권한이 있는 사용자: 모든 사용자"로 하고 "배포"를 누릅니다.'),
                el('li', '"액세스 승인" → 내 계정 → "고급" → "(안전하지 않음)으로 이동" → "허용"을 누릅니다. 내가 만든 스크립트라 이렇게 나옵니다.'),
                el('li', '나온 "웹 앱 URL"(…/exec)을 복사해 아래 칸에 붙여 넣고 [저장] → 위의 [연결 확인]을 누릅니다.')),
            el('div.row', el('button.btn.small', { type: 'button', onclick: makeScript }, '스크립트 만들기 (새 비밀 키)')),
            scriptArea),
        secretField('gcal_push_url', '웹 앱 URL', '이 PC 의 설정 파일에만 저장되고 화면에 다시 보이지 않습니다.',
            'https://script.google.com/macros/s/…/exec', refresh),
        item('올릴 일정 종류 학사일정 마감 회의 직접 추가',
            el('div.field', el('span', '올릴 일정 종류'),
                el('span.hint', '한 일정이 여러 종류에 들면 하나만 켜져 있어도 올립니다. 끄면 그 종류는 구글에서도 지웁니다. 받은 자료에서 달력에 넣지 않은 일정 후보, 출결·상담 기록은 올리지 않습니다.')),
            types),
        checkField('gcal_mask', '올릴 때 학생 이름 가리기',
            '켜면 일정 제목·설명의 학생 이름(명단에 있는 이름)을 ○○○ 로 바꿔 올립니다. 선생님 본인 계정이라 기본은 끔.'),
        el('div.row', el('button.btn.small', { type: 'button', onclick: act('clear_ical', () => toast('가져오기 주소를 지웠습니다')) }, '가져오기 주소 지우기'),
            el('button.btn.small', { type: 'button', onclick: act('clear_push', () => toast('웹 앱 주소를 지웠습니다')) }, '웹 앱 주소 지우기')));
}

// 고급 항목 접기 (보통은 그대로 두는 칸)
// ---- 0.6.50 AI 설정: 'AI 쓰기' + 어디로 가는지 표 / ① 업무자료 AI(이 PC·CLI·API) / ② 보내기 전 가리기 /
//      ③ 일반 질문 AI / ④ LM Studio / ⑤ 자동 요약 / ⑥ 채팅창 (선생님 2026-12-01 "AI 설정 일관성 점검" 정리안)
const WORK_NAMES = { local: 'LM Studio(이 PC)', claude_cli: 'Claude Code CLI', gemini_cli: 'Gemini CLI', codex_cli: 'Codex CLI', agy_cli: 'Antigravity CLI',
    openai: 'OpenAI API', anthropic: 'Claude API', gemini: 'Gemini API', compat: 'OpenAI 호환 API' };
const WORK_CLI = ['claude_cli', 'gemini_cli', 'codex_cli', 'agy_cli'];
// 12-21 선생님 "AI 설정 목록에서 Gemini CLI 없애기": 고르는 목록·[연결] 줄에서 뺌. 이미 Gemini CLI 를 쓰는 PC 는 그 줄만 남겨 다른 것으로 바꿀 수 있게
const HIDE_CLI = new Set(['gemini_cli']);
const shownCli = cur => WORK_CLI.filter(v => !HIDE_CLI.has(v) || v === cur);
const WORK_API = [['openai', 'OpenAI (GPT)'], ['anthropic', 'Claude (Anthropic)'], ['gemini', 'Gemini (Google)'], ['compat', 'OpenAI 호환 주소 (OpenRouter 등)']];
const API_KEYS = { openai: 'ai_openai_key', anthropic: 'ai_anthropic_key', gemini: 'ai_gemini_key', compat: 'ai_compat_key' };
const API_MODELS = { openai: 'ai_openai_model', anthropic: 'ai_anthropic_model', gemini: 'ai_gemini_model', compat: 'ai_compat_model' };
const API_LINKS = { openai: 'https://platform.openai.com/api-keys', anthropic: 'https://console.anthropic.com/',
    gemini: 'https://aistudio.google.com/apikey', compat: 'https://openrouter.ai/keys' };
const workMode = p => (WORK_CLI.includes(p) ? 'cli' : p === 'local' ? 'local' : 'api');

function aiBlock(num, title, desc, ...children) {
    return el('div.ai-block', el('h3.ai-h', num && el('span.ai-num', num), title), desc && el('p.small.muted.ai-d', desc), children);
}

function aiFlow() {
    const box = el('div.ai-flow');
    const draw = () => {
        const s = store.settings || {};
        const w = s.ai_work_provider || s.ai_provider || 'claude_cli';
        const local = w === 'local';
        const guard = local ? '[학생1] 로 가림 · PC 밖으로 안 나감'
            : s.ai_local_guard ? '학교 자료는 이름·학번·연락처 가림 + 로컬 AI 가 더 찾아 가림' : '학교 자료는 이름·학번·연락처를 [학생1]·[학번1] 처럼 가려서 보냄';
        const row = (a, b, c) => [el('div', a), el('div', b), el('div', c)];
        clear(box, el('div.h', '적용 범위'), el('div.h', '사용 중인 AI'), el('div.h', '개인정보'),
            ...row('모든 AI 기능 (쪽지·공문·브리핑 요약, AI 검색, 문서 작성, 파일 정리, 채팅, 일반 질문, 텔레그램)', el('b', WORK_NAMES[w] || w), guard),
            el('div.foot', '답변의 [학생1] 같은 표시는 이 PC 안에서 원래 이름으로 되돌려 보여 드립니다. 사진·스캔 속 글자 읽기도 위에서 고른 AI 를 따릅니다(사진은 가리지 않고 그대로 갑니다). LM Studio 는 고급 선택입니다.'));
    };
    draw();
    const off = on('settings', () => (box.isConnected ? draw() : off()));   // 설정 화면을 닫았으면 그만 들음 (열 때마다 쌓이지 않게)
    return box;
}

// ① 사용할 AI: 기능 구분 없이 모든 AI 기능이 여기서 고른 AI 하나로 동작 (0.6.90 통일). '이 PC 만(LM Studio)'은 아래 고급에서.
function aiWork(pane) {
    const area = el('div');
    const radios = [['cli', '외부 AI — CLI (추천)', 'Claude Code·Gemini·Codex 를 이 PC 에 설치·로그인 · 구독으로 씀 · [연결] 한 번'],
        ['api', '외부 AI — API 키', 'OpenAI·Claude·Gemini·호환 주소 · 키를 붙여 넣기 · 쓴 만큼 요금']]
        .map(([v, name, hint]) => el('label.ai-tile', el('input', { type: 'radio', name: 'ai-work-mode', value: v }),
            el('span.ai-tile-t', el('b', name), el('span.small.muted', hint))));
    const set = async provider => {
        await saveSettings({ ai_work_provider: provider, ai_provider: provider });
        shown = provider;
        markAll();
        draw();
        toast(`사용할 AI: ${WORK_NAMES[provider]}`, 'info', 1600);
    };
    const markAll = () => {
        const mode = workMode(store.settings.ai_work_provider || 'claude_cli');
        for (const r of radios) {
            const inp = r.querySelector('input');
            inp.checked = inp.value === mode;
            r.classList.toggle('on', inp.checked);
        }
    };
    for (const r of radios) {
        r.querySelector('input').addEventListener('change', guarded(async ev => {
            ev.stopPropagation();
            const mode = ev.target.value;
            if (mode === workMode(store.settings.ai_work_provider || 'claude_cli')) return;
            await set(mode === 'cli' ? 'claude_cli' : 'openai');
        }));
    }
    const modelBox = provider => {
        const key = API_MODELS[provider] || `ai_${provider}_model`;
        const input = el('input', { type: 'text', value: store.settings[key] || '', maxLength: 120, autocomplete: 'off',
            placeholder: WORK_CLI.includes(provider) ? '비워 두면 그 CLI 의 기본 모델' : '모델 이름' });
        input.dataset.key = key;
        const picker = modelPicker(input, async () => (await api.post('/api/ai/models', { provider })).models,
            { label: '모델 목록', emptyLabel: WORK_CLI.includes(provider) ? '기본 모델 (CLI 가 정함)' : '' });
        return item(`AI 모델 ${provider}`, el('div.field', el('span', '모델'), picker,
            el('label.field', el('span', '목록에 없으면 직접 입력'), input),
            el('span.hint', '요약·검색·문서 작성·채팅·일반 질문 모두 이 모델을 함께 씁니다.')));
    };
    const draw = () => {
        const p = store.settings.ai_work_provider || 'claude_cli';
        const mode = workMode(p);
        if (mode === 'local') {
            clear(area, el('p.small.set-good', '지금은 아래 고급의 \'이 PC 만 (LM Studio)\' 를 씁니다. 쪽지·공문이 이 PC 밖으로 나가지 않습니다.'),
                el('p.small.muted', '외부 AI 로 바꾸려면 위 두 칸 중 하나를 고르세요.'));
        } else if (mode === 'cli') {
            const pick = el('div.ai-sub', shownCli(p).map(v => el('label.check', el('input', { type: 'radio', name: 'ai-cli', value: v, checked: v === p,
                onchange: guarded(async ev => { ev.stopPropagation(); await set(v); }) }), el('span', WORK_NAMES[v]))));
            clear(area, el('div.field', el('span', '어느 CLI'), pick), cliConnect(pane), modelBox(p),
                el('p.small.muted', 'API 키는 필요 없고 그 서비스 구독(유료·무료 계정)의 이용 한도를 씁니다.'));
        } else {
            const sel = el('select', { 'aria-label': 'API 서비스' }, WORK_API.map(([v, name]) => el('option', { value: v, selected: v === p }, name)));
            sel.addEventListener('change', guarded(async ev => { ev.stopPropagation(); await set(sel.value); }));
            clear(area,
                el('label.field', el('span', '서비스'), sel),
                p === 'compat' && textField('ai_compat_base', 'OpenAI 호환 주소', 'https:// 로 시작 (예: https://openrouter.ai/api/v1). 학교·회사가 준 주소도 됩니다.',
                    { placeholder: 'https://openrouter.ai/api/v1' }),
                secretField(API_KEYS[p], 'API 키', '이 PC 의 config.json 에만 저장, 화면에 다시 보이지 않음', 'API 키 붙여넣기'),
                el('p.small', el('a', { href: API_LINKS[p], target: '_blank', rel: 'noopener noreferrer' }, 'API 키 받는 곳 열기')),
                modelBox(p),
                el('p.small.muted', '보낸 만큼 요금이 나옵니다(구독과 별개). ', p === 'gemini'
                    ? el('b.set-bad', '무료 키는 보낸 글을 Google 이 학습에 쓸 수 있으니 결제 등록한 키를 권합니다.') : ''),
                cacheLine());
        }
    };
    markAll();
    draw();
    let shown = store.settings.ai_work_provider;
    const off = on('settings', () => {
        if (!area.isConnected) return off(); if (store.settings.ai_work_provider === shown) return;   // 설정 화면을 닫았으면 그만 들음
        shown = store.settings.ai_work_provider;   // 고급의 [이 PC 만] 단추 등 다른 곳에서 바꾼 경우만 다시 그림
        markAll();
        draw();
    });
    return item('사용할 AI 업무자료 보낼 곳 CLI API 키 OpenAI Claude Gemini 호환 OpenRouter 모델',
        el('div.ai-tiles.two', radios), area);
}

// 2026-12-08 프롬프트 캐시 진단: API 키로 쓸 때만, 최근 7일 요청의 캐시 적중 비율 한 줄 (요청이 없으면 안 보임)
function cacheLine() {
    const line = el('p.small.muted.ai-cache');
    line.hidden = true;
    api.get('/api/ai/cache').then(r => {
        if (!r.calls) return;
        line.hidden = false;
        clear(line, `최근 캐시 적중 ${r.hit_pct}% (요청 ${r.calls}번)`,
            r.reason ? ` · 자주 어긋난 까닭: ${r.reason}` : '');
    }).catch(() => {});
    return line;
}

// 2026-12-14 이름을 가릴 수 있는 학생 수(이 PC 가 아는 명단별 개수만). 명단에 없는 학생은 글 모양으로만 찾는다는 것도 그대로 알림
function aiKnownLine() {
    const line = el('p.small.muted', '이름을 가릴 수 있는 학생 수를 세는 중…');
    api.get('/api/ai/privacy').then(r => {
        const k = r.known || {};
        const parts = [['담임 명단', k.home], ['수행평가 자리표', k.seat], ['채점 앱 명렬·답안', k.exam], ['교육과정 명렬', k.cur]]
            .filter(p => p[1]).map(p => `${p[0]} ${p[1]}명`);
        clear(line, k.total
            ? `이 PC 가 이름을 아는 학생 ${k.total}명(${parts.join(' · ')})은 이름만 적혀 있어도 가립니다. 그 밖의 학생은 학번 옆, '3반' 뒤, '○○○ 학생', '이름:' 뒤처럼 글 모양으로 찾습니다.`
            : "이 PC 에 학생 명단이 없어, 이름은 학번 옆, '3반' 뒤, '○○○ 학생', '이름:' 뒤처럼 글 모양으로만 찾습니다. 이름만 적힌 글은 못 가릴 수 있습니다.");
    }).catch(() => clear(line, ''));
    return line;
}

// 0.6.98: 처음엔 묻지 않음. 고급 — 로컬 AI 를 펼치거나 [다시 확인]을 누를 때 (LM Studio 를 쓰는 설정이면 바로)
function aiGuardState() {
    const state = el('p.small.muted', '고급 — 로컬 AI 를 펼치면 확인합니다.');
    const refresh = () => api.get('/api/ai/guard').then(r => {
        const g = r.last;
        const lm = r.local_ok
            ? el('span.set-good', `● 이 PC 의 LM Studio 연결됨${r.local_model ? ' · ' + r.local_model : ''}`)
            : el('span.set-bad', '● 이 PC 에 LM Studio 가 없거나 꺼져 있음 → 규칙 가림만 하고 보냅니다');
        clear(state, lm, g ? el('span.muted', ` · 마지막 ${g.at}: ${g.state === 'ok' ? '로컬 거치기 함' : g.state === 'partial' ? '로컬 거치기 함 (' + (g.reason || '긴 글은 앞부분만 살핌') + ')' : g.state === 'fallback' ? '규칙 가림만 (' + (g.reason || '로컬 AI 응답 없음') + ')' : '규칙 가림만'}`) : '');
    }).catch(e => clear(state, el('span.set-bad', e.message)));
    const box = item('로컬 LLM 상태', el('div.row', state, el('button.btn.small', { type: 'button', onclick: () => { clear(state, '확인 중…'); refresh(); } }, '다시 확인')));
    box.check = () => { clear(state, '확인 중…'); refresh(); };
    return box;
}

// 고급 — 로컬 AI: 노트북에 LM Studio 를 직접 설치한 선생님만
function aiLocalAdvanced(pane) {
    const s = store.settings || {};
    const using = s.ai_work_provider === 'local' || !!s.ai_local_guard || s.ai_provider === 'local';
    const useLocal = el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        await saveSettings({ ai_work_provider: 'local', ai_provider: 'local' });
        toast('사용할 AI: 이 PC 의 LM Studio', 'info', 1600);
    }) }, '모든 AI 기능을 이 PC 만 (LM Studio) 으로');
    const guard = aiGuardState();
    let checked = false;
    const checkOnce = () => { if (!checked) { checked = true; guard.check(); } };
    const det = el('details.set-adv.ai-local', { open: using },
        el('summary', '고급 — 로컬 AI (노트북에 LM Studio 를 직접 설치한 경우만)'),
        el('div',
            el('p.small.muted', 'LM Studio 를 깔지 않았다면 이 칸은 그대로 두세요. 위의 외부 AI 와 규칙 가림만으로 씁니다.'),
            aiBlock('', '이 PC 만 (LM Studio)', '쪽지·공문과 모든 질문을 밖으로 보내지 않고 이 노트북의 AI 로만 처리합니다. 노트북이 느려질 수 있습니다.',
                item('이 PC 만 LM Studio 로 쓰기', el('div.row', useLocal))),
            aiBlock('', '로컬 LLM 거치기', '외부 AI 로 보내기 전에 이 노트북의 LM Studio 가 개인정보를 한 번 더 찾아 가립니다.',
                checkField('ai_local_guard', '로컬 LLM 거치기',
                    '규칙이 모르는 학부모 이름·주소 같은 것까지 찾아 가립니다. LM Studio 가 꺼져 있으면 저절로 규칙 가림만 하고 보냅니다. 한 건에 10~30초 더 걸릴 수 있습니다.'),
                guard),
            aiBlock('', 'LM Studio 연결·모델', '이 PC 만·로컬 거치기가 씁니다.',
                item('LM Studio 연결 확인', aiCheck()),
                localModelField(),
                item('LM Studio 설치 도우미 PC 사양 모델 추천 배치파일',
                    el('details.set-adv', el('summary', '설치 도우미 (PC 사양 확인·모델 추천)'), el('div', aiSetup(pane)))),
                textField('ai_base', 'LM Studio 서버 주소', '기본 http://127.0.0.1:1234/v1 — 이 PC 주소만 됩니다.'),
                selectField('ai_input_size', '보내는 양',
                    [['normal', '보통 — 최대 14,000자 (더 꼼꼼, 4~5분)'], ['short', '짧게 — 최대 6,000자 (빠름, 2분 안팎)']],
                    '오래 걸리면 "짧게"를 고르세요.', 'normal'),
                item('처음 한 번 필요한 LM Studio 설정 메모리 해제 JIT',
                    el('details.small', el('summary', '처음 한 번 필요한 LM Studio 설정'),
                        el('ol',
                            el('li', 'LM Studio를 최신 버전으로 업데이트하고 Developer → Server Settings에서 Just-in-Time Model Loading(필요할 때 모델 불러오기)을 켜세요.'),
                            el('li', '필요할 때 불러온 모델은 5분 동안 작업이 없으면 메모리에서 내립니다. 다음 요청은 조금 느릴 수 있습니다.'),
                            el('li', '설치 도우미를 썼다면 [연결 확인 후 적용]을 눌러 모델 이름을 갱신하세요.')))))));
    det.addEventListener('toggle', () => { if (det.open) checkOnce(); });
    if (using) checkOnce();
    return det;
}

function aiBuild(pane) {
    return [
        el('div.ai-block',
            checkField('ai_enabled', 'AI 쓰기', '요약·AI 검색·문서 작성·파일 정리·채팅을 이 스위치로 한 번에 켜고 끕니다.'),
            item('AI 보내는 곳 개인정보 표', aiFlow())),
        aiBlock('①', '사용할 AI', '요약·AI 검색·문서 작성·파일 정리·채팅·일반 질문 모두 여기서 고른 AI 하나로 동작합니다.', aiWork(pane)),
        aiBlock('②', '보내기 전 개인정보 가리기', '',
            el('p.small', '학교 자료를 외부로 보내기 전에 늘 가립니다: 학생 이름 → [학생1]·[이름1], 학번 → [학번1], 전화번호·주민번호·이메일 → [전화1] 처럼. 답이 오면 이 PC 안에서 원래대로 되돌립니다.'),
            aiKnownLine()),
        aiBlock('③', 'AI 채팅창', '',
            checkField('ai_chat_save', '대화 저장 (이 PC 에만, 60일)',
                '오른쪽 AI 채팅창의 질문·답을 이 PC 에 저장해 새로 고쳐도 이어 씁니다. 함께 보낸 화면 글은 저장하지 않습니다. 채팅창 🕘 에서 지울 수 있습니다.'),
            checkField('ai_external_ok', '일반 질문 외부 전송 동의 (처음 한 번 동의한 것)',
                '채팅창의 일반 질문을 외부 AI 로 보내도 되는지 매번 묻지 않습니다. 끄면 다음 질문 때 다시 한 번 묻습니다. 학생 이름·연락처가 든 글은 이 경로에서 계속 막힙니다.'),
            checkField('exam_ai_ok', '평가 채점 AI 외부 전송 동의',
                '[평가] 채점 앱의 AI 채점·세특은 학생 답안 그림을 외부 AI 로 보냅니다(활동지 이름 칸은 흰색·번호로 가림). 끄면 [평가]를 열 때 다시 묻습니다.'),
            el('p.small.muted', '쿨메신저 요약 텔레그램 보내기는 설정 → 텔레그램에서 켭니다.')),
        aiBlock('④', '자동 요약', '',
            checkField('ai_auto_item', '새 쪽지·공문을 자동으로 요약 (권장)',
                '최근 7일 안에 받은 쪽지·공문을 뒤에서 한 건씩 요약합니다. 끄면 [AI 로 요약하기]를 눌렀을 때만.'),
            checkField('ai_auto_class_only', '내 수업 시간에만',
                '로컬 AI(LM Studio·로컬 거치기)를 쓰면 요약하는 동안 PC 가 느려지므로, 누르지 않은 요약은 시간표의 내 수업 교시에만 합니다. 외부 AI 만 쓰면 꺼도 됩니다. 직접 누른 요약·텔레그램 질문은 언제든 바로.'),
            item('자동 요약 시간 다음 자동 요약 교시 수업', aiWindowLine())),
        aiLocalAdvanced(pane),
    ];
}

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
    return el('div',
        checkField('cool_power', '쿨메신저 자동 켜기·끄기',
            '아침 켜는 시각에 쿨메신저가 꺼져 있으면 켜고, 저녁 끄는 시각에 켜져 있으면 끕니다 (하루에 한 번씩). '
            + '끌 때는 쿨메신저 트레이 메뉴의 [종료]와 같은 방법으로 쿨메신저가 스스로 닫히게 하며, 강제로 끄지 않습니다. '
            + '쪽지 쓰기 창이 열려 있거나 업무 데스크가 쪽지를 보내는 중이면 3분씩 미루고, 30분 안에 못 끄면 켜 둔 채 알려 드립니다. '
            + '끄는 시각에서 30분이 지난 뒤에는 끄지 않습니다 (밤에 일부러 켠 쿨메신저는 그대로). 업무 데스크가 켜져 있어야 동작합니다.'),
        textField('cool_power_on', '켜는 시각', '이 시각부터 끄는 시각 전까지, 꺼져 있으면 켭니다.', { type: 'time' }),
        textField('cool_power_off', '끄는 시각', '이 시각부터 30분 안에, 켜져 있으면 끕니다.', { type: 'time' }),
        checkField('cool_power_skip_off_days', '학교 쉬는 날(주말·휴일·방학)에는 안 함',
            '토·일요일과 학사일정에 전교가 쉬는 날(휴업일·공휴일·방학)에는 켜지도 끄지도 않습니다. '
            + '학사일정을 가져오지 않았으면 주말만 쉽니다. 한 학년만 쉬는 행사나 체육대회·고사처럼 확인이 필요한 날은 학교 가는 날로 보고 그대로 합니다. '
            + '쉬는 날에 학교에 나가면 아래 [오늘만 켜기·끄기]를 누르세요.'),
        today,
        item('쿨메신저 자동 켜기 끄기 상태 위치 시험',
            state,
            el('div.row',
                el('button.btn.small', { type: 'button', onclick: tryNow('start') }, '지금 켜 보기'),
                el('button.btn.small', { type: 'button', onclick: tryNow('stop') }, '지금 꺼 보기')),
            el('p.small.muted', '정한 시각과 같은 방법으로 한 번 해 봅니다. 오늘 한 것으로 치지 않아 정한 시각에도 그대로 동작합니다.')));
}

function advanced(...children) {
    return el('details.set-adv', el('summary', '고급 — 보통은 그대로 두세요'), el('div', children));
}

const onOff = v => (v ? '켜짐' : '꺼짐');

const MENU_DESC = {
    brief: '오늘 일정·할 일·새 공문 한눈에 보기',
    inbox: '쿨메신저 쪽지·에듀파인 공문 모음',
    calendar: '학사일정·개인 일정 달력',
    timetable: '내 시간표·수업 교체·공동 빈 시간',
    classroom: '우리 반 자리·출결·제출물·상담, [시간표]·[달력] 팝업',
    lessons: '반별 진도표·차시마다 수업 자료·전자칠판',
    attendance: '조퇴·외출증, 결석계, 월간 출석부',
    files: '업무 폴더 검색·미리 보기·🧹 정리 (⚙ 설정 › 📂 업무 폴더에서 켜고 끔)',
    documents: '한글 편집기·만든 문서 보관함',
    curriculum: '교육과정 편제표·수강신청·반편성',
    neisfill: '나이스 화면 구조 진단·입력 칸 채우기',
    settings: '앱 설정 (항상 표시)',
};
const ESSENTIAL_MENUS = new Set(['brief', 'inbox', 'calendar', 'files', 'documents', 'timetable', 'settings']);

function menuEditorPanel() {
    const wrap = el('div.set-menu-editor');
    const draw = () => {
        const list = menuList();
        const topItems = list.filter(m => !m.bottom);
        const botItems = list.filter(m => m.bottom);
        const onCount = list.filter(m => m.on).length;
        const rowOf = (m, idx, total) => {
            const nameInput = el('input.set-menu-name', {
                type: 'text', maxLength: 20, value: m.label, placeholder: m.defaultLabel,
                'aria-label': `${m.defaultLabel} 메뉴 이름`,
                onchange: e => {
                    setMenuLabel(m.id, e.target.value);
                    draw();
                    toast('메뉴 이름을 바꿨습니다', 'info', 1400);
                },
            });
            return el(`div.set-menu-row${m.on ? '' : '.off'}`,
                el('label.check.set-menu-chk',
                    el('input', {
                        type: 'checkbox', checked: m.on, disabled: m.fixed,
                        onchange: e => {
                            setMenuOn(m.id, e.target.checked);
                            draw();
                            toast(`${m.label} 메뉴 ${e.target.checked ? '켬' : '끔'}`, 'info', 1400);
                        },
                    }),
                    el('span.set-menu-ico', icon(m.id) || '')),
                el('div.set-menu-info',
                    nameInput,
                    MENU_DESC[m.id] && el('span.small.muted', MENU_DESC[m.id])),
                el('div.set-menu-order',
                    !m.fixed && el('button.btn.small', {
                        type: 'button', title: '앞으로 옮기기', disabled: idx === 0,
                        onclick: () => { moveMenuStep(m.id, -1); draw(); },
                    }, '▲'),
                    !m.fixed && el('button.btn.small', {
                        type: 'button', title: '뒤로 옮기기', disabled: idx === total - 1,
                        onclick: () => { moveMenuStep(m.id, 1); draw(); },
                    }, '▼'),
                    m.fixed && el('span.small.muted', '항상 보임')));
        };
        clear(wrap,
            el('div.row', { style: 'justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 10px' },
                el('span.small.muted', `전체 ${list.length}개 중 ${onCount}개 표시 중 · 체크를 끄면 위쪽 메뉴 막대에서 숨겨집니다 (저장된 자료는 그대로)`),
                el('div.row', { style: 'gap: 6px' },
                    el('button.btn.small', {
                        type: 'button',
                        onclick: () => { setMenusHidden([]); draw(); toast('모든 메뉴를 켰습니다', 'info', 1600); },
                    }, '모두 켜기'),
                    el('button.btn.small', {
                        type: 'button',
                        onclick: () => {
                            const hide = list.filter(m => !ESSENTIAL_MENUS.has(m.id)).map(m => m.id);
                            setMenusHidden(hide);
                            draw();
                            toast('핵심 메뉴만 남겼습니다 (원하는 메뉴를 추가로 켜세요)', 'info', 2400);
                        },
                    }, '필수만 남기기'),
                    el('button.btn.small', {
                        type: 'button',
                        onclick: () => { resetMenus(); draw(); toast('메뉴 표시·순서·이름을 기본값으로 되돌렸습니다', 'info', 2000); },
                    }, '기본값으로'))),
            el('div.set-menu-list',
                ...topItems.map((m, i) => rowOf(m, i, topItems.length)),
                ...botItems.map((m, i) => rowOf(m, i, botItems.length))));
    };
    draw();
    return wrap;
}

// 설정 묶음: 왼쪽 목록에 이름·지금 상태, 오른쪽에 내용
const GROUPS = [
    {
        id: 'general', icon: '🏫', title: '일반', desc: '학교·학급·담임 이름, 학교 전체 명렬, 창 열기 방식(전용 창·웹 화면), 학교 공통 설정',
        status: s => (s.school_name ? `${s.school_name}${s.grade && s.class_no ? ` ${s.grade}-${s.class_no}` : ''}` : '학교 정보 없음'),
        build: () => [
            el('div.grid2',
                textField('school_name', '학교 이름', '조퇴증·외출증·결석계에 인쇄됩니다.', { placeholder: '예: ○○고등학교' }),
                textField('teacher_name', '담임 이름', '증 인쇄와 시간표에서 내 수업을 찾을 때 씁니다.'),
                textField('grade', '학년', '숫자만 (예: 2)', { placeholder: '예: 2', inputmode: 'numeric' }),
                textField('class_no', '반', '숫자만 (예: 3)', { placeholder: '예: 3', inputmode: 'numeric' })),
            // 학교 전체 명렬(12-16): 학교 기본 정보 자리 한 곳 — 평가·설문·채점이 반별로 읽어 감
            item('학교 전체 명렬 학생 명단 학번 이름 올리기 엑셀 평가 설문 채점',
                el('div.field', el('span', '학교 전체 명렬'), el('span.hint', '학년 전체 학번·이름을 한 번 올리면 평가·설문·채점이 반별로 읽어 가요. 명렬은 이 PC 에만 저장됩니다.')),
                el('div.row', el('button.btn.small', { type: 'button', onclick: () => openWholeRoster() }, icon('users'), '전체 명렬 보기·올리기'))),
            checkField('app_window', '전용 창으로 열기 (권장)',
                '주소창 없는 전용 창(크롬, 없으면 엣지)으로 엽니다. 끄면 기본 브라우저의 새 탭. 다음에 켤 때부터 적용.'),
            checkField('ui_web', '화면을 웹에서 받기 (권장)',
                '화면만 웹 주소에서 받고, 학생 기록·파일은 지금처럼 이 PC 에만 둡니다. 인터넷이 안 되거나 웹에 맞는 화면이 없으면 저절로 이 PC 화면으로 엽니다. 다음에 켤 때부터 적용.'),
            // 학교 공통 설정 파일 (0.5.92): 같은 학교 선생님께 나눠 줄 때
            item('학교 공통 설정 내보내기 불러오기 다른 선생님 나눠 주기 파일 시간표 학사일정 교시',
                el('div.field', el('span', '학교 공통 설정 (다른 선생님께 나눠 주기)'),
                    el('span.hint', '학교 이름·교시 시간·학사일정·전체 시간표만 한 파일로 주고받습니다. 학생 명단·비밀값·쪽지·공문은 담기지 않습니다.')),
                el('div.row',
                    el('button.btn.small', { type: 'button', onclick: () => openShareExport() }, '학교 공통 설정 내보내기'),
                    el('button.btn.small', { type: 'button', onclick: () => openShareImport() }, '학교 공통 설정 불러오기'))),
        ],
    },
    {
        id: 'menus', icon: '🧩', title: '메뉴 편집', desc: '필요한 기능만 위쪽 메뉴에 표시 · 순서·이름 바꾸기',
        status: () => {
            const list = menuList();
            return `${list.length}개 중 ${list.filter(m => m.on).length}개 켜짐`;
        },
        build: () => [
            item('메뉴 편집 사용할 메뉴 숨기기 켜기 끄기 순서 이름 위쪽 막대 교육과정 나이스 시간표 학급 출결',
                menuEditorPanel()),
        ],
    },
    {
        id: 'collect', icon: '📥', title: '수집', desc: '쿨메신저 쪽지·에듀파인 공문을 읽어 오는 곳',
        status: s => [(s.coolmessenger_name || s.coolmessenger_path) && '쿨메신저', s.edufine_folder && '에듀파인'].filter(Boolean).join('·') || '수집할 곳 없음',
        build: st => [
            coolConnect(),
            pathField('edufine_folder', '에듀파인 공문 저장 폴더',
                '에듀파인에서 공문(한글·PDF)을 저장하는 폴더. 새 공문이 생기면 날짜·마감을 저절로 찾습니다.',
                'edufine', '예: C:\\Users\\선생님\\Documents\\공문', folderCheck('edufine')),
            checkField('watch_enabled', '실시간 감시 (권장)',
                '쿨메신저 쪽지 파일과 공문 폴더가 바뀌면 바로 읽습니다. PC 에 부담이 거의 없습니다.'),
            coolPowerBox(),
            advanced(
                textField('collect_times', '하루 수집 시각',
                    '쉼표로 구분 (예: 09:00, 12:00, 15:00). 실시간 감시를 켜 두면 거의 필요 없습니다.',
                    { value: (store.settings.collect_times || []).join(', ') }),
                pathField('coolmessenger_path', '쪽지 파일 직접 지정',
                    '이름으로 쪽지 파일을 찾지 못할 때만 .udb 파일을 고르세요. 지정하면 이름보다 우선합니다.',
                    'cool', '예: D:\\CoolMessenger\\Memo\\홍길동.udb'),
                pathField('coolmessenger_folder', '쿨메신저 받은 파일 폴더',
                    '쿨메신저로 받은 한글·PDF 파일이 저장되는 폴더. 비워 두면 쪽지만 읽습니다.', 'coolfolder', '', folderCheck('cool')),
                item('PDF 읽기 pypdf', el('p.small.muted', `PDF 읽기: ${st.pdf_ready ? '준비됨' : '꺼짐 — 명령 프롬프트에서  pip install pypdf  실행 후 다시 시작'}`))),
        ],
    },
    folderGroup,
    {
        id: 'schedule', icon: '📅', title: '일정·시간표', desc: '시간표 엑셀, 학사일정(파일·나이스), 내 구글 캘린더와 공유',
        status: s => [s.neis_school?.name ? `나이스: ${s.neis_school.name}` : (s.neis_key_set ? '나이스 인증키 있음' : '파일로 불러오기'),
            (s.gcal_import || s.gcal_push) && '구글 캘린더'].filter(Boolean).join(' · '),
        build: () => [
            item('시간표 엑셀 불러오기 내 수업 수업 알림',
                el('div.field', el('span', '시간표'),
                    el('span.hint', '학교 시간표 엑셀을 불러오면 브리핑에 오늘 수업이 나오고 시간표 교체·같이 비는 시간을 찾습니다.')),
                el('div.row', el('button.btn.small', { type: 'button', onclick: openTimetable }, '시간표 화면 열기'))),
            item('학사일정 가져오기 파일 나이스 휴업일 공휴일',
                el('div.field', el('span', '학사일정'),
                    el('span.hint', '학사일정 파일(엑셀·한글)이나 나이스에서 가져오면 달력·결석계 수업일 계산에 씁니다.')),
                el('div.row', el('button.btn.small', { type: 'button', onclick: openSchoolCal }, '학사일정 가져오기'))),
            secretField('neis_key', '나이스 인증키',
                '나이스에서 학사일정을 가져올 때만 필요합니다. 교육정보 개방 포털(open.neis.go.kr)에 가입하면 무료로 받습니다.',
                'open.neis.go.kr 에서 받은 인증키'),
            item('나이스 학교', el('p.small.muted', store.settings.neis_school?.name
                ? `고른 학교: ${store.settings.neis_school.name} (학사일정 가져오기 → 🏫 나이스 에서 바꿉니다)`
                : '학교는 학사일정 가져오기 → 🏫 나이스 에서 고릅니다.')),
            el('h3.gcal-head', '내 구글 캘린더와 공유 (선택, 기본 끔)'),
            el('p.small.muted', '선생님 본인 구글 계정에만 주고받습니다. 다른 사람·공개 캘린더·다른 서버로는 보내지 않습니다.'),
            gcalBox(),
        ],
    },
    {
        id: 'attendance', icon: '☑', title: '출결', desc: '학생 명단, 조퇴증·외출증 공유 페이지',
        status: () => `학생 ${store.state?.counts?.students ?? 0}명`,
        build: st => [
            item('학생 명단 붙여넣기 번호 이름 학부모 연락처',
                el('div.field', el('span', '학생 명단'),
                    el('span.hint', `지금 ${st.counts?.students ?? 0}명. 엑셀에서 번호·이름(·학부모 연락처)을 복사해 붙여 넣습니다. 명단은 이 PC 에만 저장됩니다.`)),
                el('div.row', el('button.btn.small', { type: 'button', onclick: openRoster }, '학생 명단 열기'))),
            advanced(textField('pass_page_url', '학생 공유 페이지 주소', '조퇴증·외출증 QR 이 가리키는 주소 (보통 바꿀 필요 없음)')),
        ],
    },
    {
        id: 'telegram', icon: '📱', title: '텔레그램', desc: '폰으로 알림 받고 명령 보내기 (선택)',
        status: s => (store.state?.telegram?.linked ? '연결됨' : s.telegram_token_set ? '연결 코드 대기' : '사용 안 함'),
        build: () => [
            item('텔레그램 연결 방법 BotFather 봇 만들기', TELEGRAM_STEPS()),
            secretField('telegram_token', '봇 토큰', '토큰은 이 PC 의 설정 파일에만 저장되고 화면에 다시 보이지 않습니다.', 'BotFather 가 준 토큰'),
            item('텔레그램 상태 연결 코드 시험 알림 연결 끊기', telegramStatus()),
            selectField('telegram_detail', '수집 알림에 담을 내용',
                [['counts', '개수만 (가장 안전)'], ['titles', '제목까지 (기본)'], ['summary', '요약까지']],
                '새 자료가 들어왔을 때 저절로 보내는 알림. 공문 내용이 텔레그램 서버를 거치는 것이 걱정되면 "개수만".', 'titles'),
            checkField('telegram_remind', '다가오는 일정·할 일을 텔레그램으로 알리기',
                '시각이 정해진 일정·마감·할 일은 30분 전에, 날짜만 있는 일은 그날 아침 7시 30분에 한 번 묶어서 보냅니다. 같은 일은 두 번 보내지 않고, 끝낸(체크한) 일은 보내지 않습니다. 텔레그램에서 \'알림\' 을 보내도 켜고 끌 수 있습니다.'),
            checkField('telegram_photos', '쿨메신저 쪽지에 사진이 있으면 텔레그램으로도 보내기',
                '새 쪽지의 사진(쪽지 안 그림·인터넷 주소 사진 포함)을 한 번에 10장까지 보냅니다. 사진 속 내용은 가릴 수 없으니 학생 정보가 든 사진이 걱정되면 끄세요.'),
            checkField('telegram_cool_photo_fetch', '그림 첨부를 쿨메신저로 자동으로 받아 보내기 (쪽지가 \'읽음\'으로 바뀜)',
                '⚠ 켜면 선생님이 쿨메신저에서 보기 전에 그 쪽지가 \'읽음\'으로 바뀝니다 (받으려면 메시지관리함에서 그 쪽지를 눌러야 해서). 그래서 기본은 꺼져 있습니다. 꺼 두어도 텔레그램 알림의 [📎 첨부 받기] 단추나 \'첨부 n\' 으로 그때그때 받을 수 있습니다(그때도 그 쪽지는 읽음으로 바뀜). 켜면: jpg·png 같은 그림 파일이 붙은 새 쪽지를 이 PC 의 쿨메신저 창으로 받아 그림만 텔레그램으로 보냅니다 (한 번에 쪽지 3건까지, 마우스·키보드를 8초 넘게 안 쓸 때만, 연 메시지관리함은 받은 뒤 닫음). 위 "사진 보내기"와 아래 "쿨메신저 쪽지·답장 보내기"를 함께 켜야 하며, PC 화면이 잠겨 있으면 받지 못합니다. 다른 첨부(hwp 등)는 받은 파일 폴더에만 두고, 텔레그램에는 달라고 할 때만 보냅니다.'),
            checkField('telegram_cool_text', '쿨메신저 쪽지의 원문도 텔레그램으로 보내기',
                '새 쪽지의 원문을 그대로 보냅니다 (한 번에 최대 5건). 원문 안의 이름·내용도 그대로 나갑니다. 끄면 제목·요약만 (다만 100자 이하 짧은 쪽지를 AI 요약으로 보내는 경우에는 요약 대신 원문).'),
            checkField('telegram_cool_summary', '쿨메신저 쪽지를 AI 로 요약해 텔레그램으로 보내기',
                '새 쪽지마다 업무자료 AI(설정 → AI, 기본 이 PC 의 LM Studio)가 보낸 사람·업무 내용·마감 기한·첨부파일·긴급 여부 다섯 칸으로 요약해 보냅니다 (설정 → AI 를 켠 경우만, 한 번에 최대 3건). 학생 이름은 가려서 AI 에 보내고 요약에서도 가립니다. 3분 안에 요약하지 못하면 그 쪽지는 [원문] 단추만 보냅니다.'),
            checkField('telegram_calllog', '통화·문자 기록 파일을 텔레그램으로 받기',
                '폰의 백업 앱이 내보낸 통화·문자 파일(calls.xml·sms.xml·CSV)을 봇에게 보내면 학부모 번호와 맞는 것만 상담 초안으로 만들어 PC 의 상담 화면에 쌓아 둡니다(14일 뒤 지움, PC 에서 확인해야 저장). 연결된 선생님 채팅에서 온 파일만 받고, 처리한 뒤 봇이 그 파일 메시지를 지웁니다. 답장은 건수만. 단, 보낸 파일은 텔레그램 서버를 거치며 그쪽 보관은 막을 수 없습니다.'),
            checkField('telegram_docwrite', '텔레그램에서 문서 작성 쓰기 (/문서)',
                '"/문서 2학기 과학과 협의회 회의록" 처럼 보내면 관련 파일 후보를 보여 주고, 업무자료 AI 로 만든 문서(새 한글 문서 또는 보낸 서식에 채운 파일)를 텔레그램으로 돌려보냅니다. 문서 작성 중에 보낸 파일·사진·글("참고 내용")도 참고자료로 함께 씁니다 (이 PC 메모리에만, 사진 속 글은 설정한 AI 가 읽음). 달라고 할 때만 보내며, 만든 문서에 학생 이름이 들어 있으면 보내지 않고 PC 에서 받으라고 안내합니다. 보낸 서식·참고자료·만든 문서는 텔레그램 서버를 거칩니다.'),
            checkField('telegram_cool_send', '텔레그램에서 쿨메신저 쪽지·답장 보내기',
                '"쪽지 이름 내용"·"답장 3 내용" 처럼 보내면 받는 사람·제목·내용을 보여 주고, [보내기]를 누르면 이 PC 의 쿨메신저 창을 대신 눌러 보냅니다. 쿨메신저가 켜져 있어야 하고, 보내는 동안 쿨메신저 창이 잠깐 앞으로 나옵니다. PC 화면이 잠겨 있으면 대기해 두었다가 잠금이 풀린 뒤(잠깐 마우스·키보드를 쉴 때) 보내며, 그날 안에 풀리지 않으면 버립니다.'),
            checkField('telegram_mask_names', '텔레그램에서 학생 이름 가리기',
                '켜면 텔레그램 글의 학생 이름을 "김○○" 처럼 가립니다. 선생님 본인 채팅으로만 가므로 기본은 끔(이름 그대로). 조퇴·외출 사유는 설정과 관계없이 보내지 않습니다.'),
            item('봇에게 보낼 수 있는 말 명령 도움말', el('details.tg-help.small', el('summary', '봇에게 보낼 수 있는 말'),
                el('ul',
                    el('li', '브리핑 — 오늘 일정·마감 + AI 요약'),
                    el('li', '그냥 묻기 — "다음 주 연수 언제야?" 처럼. 맞는 자료를 찾아 업무자료 AI(기본 이 PC 의 LM Studio)가 읽고 답합니다'),
                    el('li', '검색 낱말 — 제목·요약과 [원문]·[파일] 단추. 원문·원본 파일은 단추를 누르거나 "원문 2"·"파일 2" 를 보낼 때만 갑니다'),
                    el('li', '조퇴 7 13:30 · 외출 7 13:30 14:30 — 번호로 발급, 사유는 단추로. 사유는 텔레그램에 쓰지 않습니다'),
                    el('li', '쪽지 김철수 내용 · 답장 2 내용 — 쿨메신저로 보내기. 받는 사람·내용을 보여 주고 [보내기]를 눌러야 보냅니다'),
                    el('li', '메뉴 · 도움말 · 취소 · 상태')))),
        ],
    },
    {
        id: 'ai', icon: '🤖', title: 'AI', desc: '쪽지·공문 요약, AI 검색, 문서 작성, 채팅에 쓸 AI 설정 (개인정보는 보낼 때 자동으로 가림)',
        status: s => (s.ai_enabled ? `켜짐 · ${WORK_NAMES[s.ai_work_provider || 'claude_cli'] || ''}${s.ai_work_provider !== 'local' && s.ai_local_guard ? ' · 로컬 거치기' : ''}` : '꺼짐'),
        build: (st, pane) => aiBuild(pane),
    },
    {
        id: 'capture', icon: '🌐', title: '브라우저 연결', desc: '에듀파인·나이스 화면을 단축키로 보내기 (선택)',
        status: s => (s.capture_key_set ? '켜짐' : '꺼짐'),
        build: () => [item('에듀파인 나이스 화면 보내기 브라우저 단축키 확장 프로그램 연결 키', captureBox())],
    },
    {
        id: 'cloud', icon: '☁', title: '드라이브 (여러 PC)', desc: '내 구글 드라이브에 암호화해 여러 PC 이어 쓰기·백업 (선택)',
        status: () => cloudLine(store.state?.cloud) || '사용 안 함',
        build: () => [cloudBox()],
    },
    {
        id: 'evalcloud', icon: '📝', title: '평가 클라우드', desc: '수행평가를 학생 태블릿에 열고 답을 받는 곳 — 선생님 계정 연결 (선택)',
        status: s => evalCloudLine(s),
        build: () => [evalCloudBox()],
    },
    {
        id: 'mydata', icon: '🗄', title: '내 자료', desc: '이 PC 에 쌓인 자료 용량 · 백업 파일 · 되살리기 · 키·토큰 지우기',
        status: () => mydataLine(),
        build: () => mydataBoxes(),
    },
    {
        id: 'update', icon: '🔧', title: '업데이트·고급', desc: '새 버전, 프로그램 종료',
        status: s => `${store.state?.version || ''} · 자동 업데이트 ${onOff(s.auto_update)}`,
        build: st => [
            checkField('auto_update', '켤 때 새 버전 확인',
                '켤 때 새 버전이 있으면 자동으로 바꾼 뒤 다시 켭니다 (학생 명단·기록·설정은 그대로).'),
            item('업데이트 새 버전 확인 지금 업데이트 버전', updateBox(st)),
            checkField('keep_awake', '앱이 켜져 있는 동안 절전 막기',
                'PC 가 저절로 절전(대기)에 들어가면 텔레그램 명령도, 쿨메신저 쪽지 보내기도 못 합니다. 켜 두면 업무 데스크가 켜져 있는 동안 절전에 들어가지 않게 윈도우에 알립니다. 화면 꺼짐·화면 잠금은 학교 설정 그대로이고, 시작 메뉴에서 직접 절전하는 것은 막지 않습니다.'),
            checkField('usage_log', '사용 기록 파일 남기기 (점검용)',
                '무엇을 언제 했는지(누른 메뉴·텔레그램 명령·수집·AI·오류와 걸린 시간)만 이 PC 의 data/logs 에 남깁니다. '
                + '쪽지·공문 내용, 사유, 보낸 글은 남기지 않고 학생 이름은 가립니다. 텔레그램에서 \'로그\' 를 보내면 파일로 받습니다 (모두 10MB 까지, 오래된 것부터 지움).'),
            item('사용 기록 로그 내려받기 점검',
                el('div.field', el('span', '사용 기록 파일'), el('span.hint', '최근 3일 기록을 글 파일로 내려받습니다. Claude 에게 점검을 맡길 때 올리세요.')),
                el('div.row', el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                    const res = await api.get('/api/logs/usage?days=3');
                    download(await res.blob(), `teacher-desk-log-${new Date().toISOString().slice(0, 10)}.txt`);
                }) }, '최근 3일 내려받기'))),
            item('설정 도우미 다시 하기 처음 설정',
                el('div.field', el('span', '설정 도우미'), el('span.hint', '처음 설정을 단계별로 다시 확인합니다. 지금 설정은 그대로 남습니다.')),
                el('div.row', el('button.btn.small', { type: 'button', onclick: () => openSetup() }, '설정 도우미 다시 하기'))),
            advanced(
                devOnly(item('개발 중 기능 나이스 실험',
                    el('div.field', el('span', '개발 중 기능'), el('span.hint', '만들고 시험하는 중인 기능은 개발자 모드에서만 보입니다. 학교 PC 에서 확인이 끝나면 쓰는 화면(학급 출석부·평가 등)에 단추로 옮깁니다.')),
                    el('div.row', devViews().length
                        ? devViews().map(v => el('button.btn.small', { type: 'button', onclick: () => showView(v.id, true) }, `${v.label} 열기`))
                        : el('span.small.muted', '지금은 없습니다.')))),
                item('프로그램 종료 끄기 백그라운드',
                    el('div.field', el('span', '프로그램 종료'),
                        el('span.hint', '브라우저를 닫아도 수집·텔레그램은 뒤에서 계속 동작합니다. 완전히 끄려면 [프로그램 종료].')),
                    el('div.row', el('button.btn.small.danger', { type: 'button', onclick: guarded(async () => {
                        if (!(await askConfirm('업무 데스크를 종료할까요? 자동 수집·텔레그램·수업 알림도 멈춥니다.', { title: '업무 데스크 종료', ok: '종료', danger: true }))) return;
                        await api.post('/api/shutdown', {});
                        toast('업무 데스크를 종료했습니다. 다시 쓰려면 start-desk.bat을 실행하세요.');
                    }) }, '프로그램 종료')))),
        ],
    },
];

const GROUP_KEY = 'desk.settings.group';
let activeGroup = (() => { try { return localStorage.getItem(GROUP_KEY) || 'general'; } catch { return 'general'; } })();
if (!GROUPS.some(g => g.id === activeGroup)) activeGroup = 'general';

function showGroup(pane, id) {
    activeGroup = id;
    try { localStorage.setItem(GROUP_KEY, id); } catch { /* 저장 못 해도 괜찮음 */ }
    for (const b of pane.querySelectorAll('.set-nav button')) {
        const on = b.dataset.group === id;
        b.classList.toggle('on', on);
        b.setAttribute('aria-current', on ? 'true' : 'false');
    }
    for (const sec of pane.querySelectorAll('.set-sec')) sec.hidden = sec.dataset.group !== id;
    pane.querySelector('.set-main')?.scrollTo?.(0, 0);
}

// 검색: 항목 이름·설명에 낱말이 든 칸만 묶음에 상관없이 보여 줌 (지우면 원래 묶음으로)
function applySearch(pane, query) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const note = pane.querySelector('.set-found');
    pane.classList.toggle('searching', !!words.length);
    if (!words.length) {
        for (const it of pane.querySelectorAll('.set-item')) it.hidden = false;
        clear(note);
        showGroup(pane, activeGroup);
        return;
    }
    let found = 0;
    for (const sec of pane.querySelectorAll('.set-sec')) {
        const head = sec.dataset.search;
        let n = 0;
        // 맨 바깥 칸만 셈 (고급 묶음 안의 칸도 각자 셈)
        for (const it of sec.querySelectorAll('.set-item')) {
            const hit = matches(`${it.dataset.search} ${head}`, query);
            it.hidden = !hit;
            if (hit) n++;
        }
        for (const adv of sec.querySelectorAll('details.set-adv')) {
            if ([...adv.querySelectorAll('.set-item')].some(it => !it.hidden)) adv.open = true;
        }
        sec.hidden = !n;
        found += n;
    }
    for (const b of pane.querySelectorAll('.set-nav button')) b.classList.remove('on');
    clear(note, found ? `찾은 항목 ${found}개` : '찾는 항목이 없습니다. 다른 낱말로 찾아 보세요 (예: 텔레그램, 폴더, 시각).');
}

function navStatus(g) {
    try { return g.status(store.settings) || ''; } catch { return ''; }
}

// 설정 묶음 아이콘 (이모지 대신 선 아이콘, 0.6.0)
const SET_ICON = { general: 'school', menus: 'justify', evalcloud: 'exam', mydata: 'archive', collect: 'inbox', folder: 'files', schedule: 'calendar', attendance: 'attendance', telegram: 'send',
    ai: 'spark', capture: 'globe', cloud: 'cloud', update: 'wrench' };

function renderSettings(pane) {
    const st = store.state || {};
    const search = el('input.set-search', { type: 'search', placeholder: '설정 찾기 (예: 텔레그램, 폴더, 수집 시각)', 'aria-label': '설정 찾기',
        oninput: e => applySearch(pane, e.target.value),
        onkeydown: e => { if (e.key === 'Escape') { e.target.value = ''; applySearch(pane, ''); } } });
    const nav = el('nav.set-nav', { 'aria-label': '설정 묶음' }, GROUPS.map(g => el('button', {
        type: 'button', dataset: { group: g.id },
        onclick: () => { if (search.value) { search.value = ''; applySearch(pane, ''); } showGroup(pane, g.id); },
    }, el('span.set-ico', icon(SET_ICON[g.id]) || g.icon), el('span.set-nt', el('b', g.title), el('span.set-ns', navStatus(g))))));
    const sections = GROUPS.map(g => el('section.set-sec', { dataset: { group: g.id, search: `${g.title} ${g.desc}`.toLowerCase() } },
        el('h2.set-h', icon(SET_ICON[g.id]) || g.icon, g.title), el('p.set-desc', g.desc), g.build(st, pane)));
    pane.classList.add('set-pane');
    pane.append(
        el('div.set-head.page-head',
            el('div', el('h1', '설정'),
                el('p.sub', `업무 데스크 ${st.version || ''} · 모든 자료는 이 PC 의 data 폴더에만 저장됩니다.`)),
            el('div.set-tools', saveStateBox(),
                el('button.btn.small', { type: 'button', onclick: () => openSetup() }, icon('compass'), '설정 도우미'))),
        el('div.set-searchrow', search, el('span.small.muted.set-found', { role: 'status' })),
        el('div.set-layout', nav, el('div.set-main', sections)));
    showGroup(pane, activeGroup);
    autoSave(pane);
}

// 왼쪽 목록의 상태 한 줄만 새로 씀 (입력 중인 칸은 건드리지 않음)
function refreshNav() {
    const tab = findTab('settings');
    if (!tab) return;
    for (const g of GROUPS) {
        const s = tab.pane.querySelector(`.set-nav button[data-group="${g.id}"] .set-ns`);
        if (s) s.textContent = navStatus(g);
    }
}

// query: 찾기(Ctrl+K)에서 고른 설정이면 그 낱말로 칸까지 걸러 보여 줌. 걸린 칸이 없으면 그 묶음만 (12-08 사용성 점검 ①)
export function openSettings(group, query = '') {
    if (group && GROUPS.some(g => g.id === group)) activeGroup = group;
    const tab = openTab({ id: 'settings', title: '설정', menu: true, render: renderSettings });
    const pane = tab?.pane;
    if (group && pane?.querySelector('.set-nav')) showGroup(pane, activeGroup);
    const box = pane?.querySelector('.set-search');
    if (box && query.trim()) {
        box.value = query;
        applySearch(pane, query);
        if (![...pane.querySelectorAll('.set-item')].some(it => !it.hidden)) { box.value = ''; applySearch(pane, ''); }
    }
    return tab;
}

// 찾기(Ctrl+K)용 설정 묶음 목록: id·이름·설명만 (views/search-actions.js)
export const settingsIndex = () => GROUPS.map(({ id, title, desc }) => ({ id, title, desc }));

// [설정] 메뉴 등록은 lazyviews.js — 처음 열 때 이 파일을 받음 (12-11)

// 텔레그램 연결 상태 등이 바뀌면 그 자리만 다시 그림 (예전처럼 화면 전체를 다시 그리지 않아 입력·검색이 지워지지 않음)
on('state', () => { refreshTelegramBoxes(); refreshNav(); });
on('settings', refreshNav);

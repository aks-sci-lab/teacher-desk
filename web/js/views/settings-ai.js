// ⚙ 설정 › AI 칸의 작은 창들 (2026-12-25 네 칸): 쓰는 AI · 밖으로 보내는 자료 · 이 PC 안의 AI
// 기능 구분 없이 모든 AI 기능이 여기서 고른 AI 하나로 동작 (0.6.90 통일). AI 쓰기·미리 요약·대화 보관은 설정 첫 화면의 스위치.
import { api } from '../api.js';
import { el, clear, toast, guarded, download } from '../ui.js';
import { store, loadState, saveSettings } from '../store.js';
import {
    item, line, offLine, textLine, switchLine, switchBox, pick, actLine, moreBox, secretField, aiCheck, aiWindowLine, localModelField, modelPicker, keptLine,
} from './setfields.js';
import { kept } from '../setauto.js';

const wait = ms => new Promise(r => setTimeout(r, ms));

export const WORK_NAMES = { local: '이 PC 안의 AI', claude_cli: 'Claude Code', gemini_cli: 'Gemini CLI', codex_cli: 'Codex', agy_cli: 'Antigravity',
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

// 이 PC 의 CLI 상태(설치·로그인). 설정 첫 화면의 '쓰는 AI' 줄도 같은 것을 씀
export const cliStatus = async provider => {
    const r = await api.get('/api/cli/status');
    return { ...r, tool: r.tools.find(t => t.provider === provider) };
};
const cliState = t => (!t ? ['', false] : !t.installed ? ['설치 안 됨', false] : t.logged_in ? ['로그인됨', true] : ['로그인 필요', false]);
const current = () => store.settings.ai_work_provider || 'claude_cli';

// 첫 화면 '쓰는 AI' 줄의 글. tools: 받아 둔 CLI 상태(아직이면 이름만)
export function whichLine(s, tools) {
    const p = s.ai_work_provider || 'claude_cli';
    const name = WORK_NAMES[p] || p;
    if (workMode(p) === 'api') return s[`${API_KEYS[p]}_set`] ? name : { t: `${name} · 키 필요`, warn: s.ai_enabled };
    const t = workMode(p) === 'cli' && tools?.find(x => x.provider === p);
    if (!t) return name;
    const [text, ok] = cliState(t);
    return ok ? `${name} · ${text}` : { t: `${name} · ${text}`, warn: s.ai_enabled };
}

// 쓰는 AI: 방식(CLI·API)을 고르지 않고 AI 를 바로 고름. 연결 안 된 것을 누르면 설치 → 로그인 → 확인까지 하고 그 AI 로 바꿈
export function whichBox() {
    const tiles = el('div.set-ais', { role: 'group', 'aria-label': '쓰는 AI' });
    const msg = el('div.set-cli', { role: 'status' });
    const area = el('div');
    let tools = null;
    let apiOpen = workMode(current()) === 'api';   // API 키로 쓰기를 펼쳤는지 (키를 넣기 전에는 아직 바꾸지 않음)
    let service = apiOpen ? current() : '';
    let busy = false;

    const say = (...parts) => clear(msg, ...parts);
    const alive = () => tiles.isConnected;
    const use = async provider => {
        apiOpen = workMode(provider) === 'api';
        if (apiOpen) service = provider;
        if (provider !== current()) {
            await saveSettings({ ai_work_provider: provider, ai_provider: provider });
            toast(`쓰는 AI: ${WORK_NAMES[provider]}`, 'info', 1600);
        }
        draw();
    };
    const refresh = async () => {
        try { tools = (await cliStatus()).tools; } catch (e) { say(el('p.set-bad', e.message)); }
        if (alive()) drawTiles();
    };

    // 로그인: Claude·Antigravity 는 검은 창, Codex 는 로그인 주소 단추 (0.6.102). 로그인 기록이 생기면 상태를 돌려 줌
    const login = async provider => {
        const before = (await cliStatus(provider)).tool?.login_at || 0;
        const r = await api.post('/api/cli/login', { provider });
        let skip = false;
        const done = el('button.btn.small', { type: 'button', onclick: () => { skip = true; } }, '로그인 끝났어요');
        say(r.url ? el('p', el('a.btn.small.primary', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, '브라우저에서 로그인 열기'))
            : el('p', '검은 창(로그인 창)을 열었습니다. 작업 표시줄에서 창을 확인하세요.'), el('p.small', r.guide), el('div.row', done));
        let t;
        for (let i = 0; i < 300 && !skip && alive(); i++) {   // 최대 10분
            await wait(2000);
            ({ tool: t } = await cliStatus(provider));
            if (t.logged_in && t.login_at > before) break;   // 로그인 기록이 새로 생기거나 바뀜
        }
        if (!(t?.logged_in && t.login_at > before) && !skip) { say(el('p.set-bad', '로그인을 기다리다 멈췄습니다. 다시 눌러 주세요.')); return null; }
        return t || (await cliStatus(provider)).tool;
    };

    const connect = guarded(async provider => {
        if (busy) return;
        busy = true;
        const name = WORK_NAMES[provider];
        try {
            let { tool: t, job } = await cliStatus(provider);
            if (!t.installed) {   // 1) 설치
                job = (await api.post('/api/cli/install', { provider })).job;
                while (job.running && alive()) {
                    say(el('p', `${name} ${job.step}…`), job.log.length ? el('p.small.muted', job.log[job.log.length - 1]) : null);
                    await wait(2000);
                    ({ tool: t, job } = await cliStatus(provider));
                }
                if (job.error) { say(el('p.set-bad', job.error)); return; }
            }
            if (!t.logged_in && !(await login(provider))) return;   // 2) 로그인
            say(el('p', '짧은 시험 질문으로 확인하는 중입니다. 1분쯤 걸리고, 학교 자료는 보내지 않습니다.'));   // 3) 시험 질문
            try {
                await api.post('/api/cli/verify', { provider });
            } catch (e) {
                // 0.6.102 로그인 기록이 있어도 실제로는 덜 됐을 수 있음 → 로그인 창을 다시 띄울 단추
                say(el('p.set-bad', e.message), el('div.row', el('button.btn.small', { type: 'button', onclick: guarded(async ev => {
                    ev.currentTarget.disabled = true;
                    if (await login(provider)) { busy = false; connect(provider); }
                }) }, '로그인 다시')));
                return;
            }
            say(el('p.set-good', `${name} 연결됨`));
            await use(provider);
        } catch (e) {
            say(el('p.set-bad', e.message));
        } finally {
            busy = false;
            refresh();
        }
    });

    const tile = (id, name, sub, on, act, run) => el('button.set-ai', { type: 'button', 'aria-pressed': String(on), dataset: { ai: id }, onclick: run },
        el('span.set-lt', name, el('small', sub)), act && el('span.set-act', act));
    const drawTiles = () => clear(tiles,
        shownCli(current()).map(p => {
            const on = p === current();
            const [text, ok] = cliState(tools?.find(t => t.provider === p));
            return tile(p, WORK_NAMES[p], tools ? text : '확인 중', on, tools && !ok && '연결', () => (tools && !ok ? connect(p) : guarded(use)(p)));
        }),
        tile('api', 'API 키로 쓰기', '쓴 만큼 요금', workMode(current()) === 'api', '', guarded(async () => {
            const has = WORK_API.map(([v]) => v).find(v => store.settings[`${API_KEYS[v]}_set`]);
            service = workMode(current()) === 'api' ? current() : service || has || 'openai';
            if (has && workMode(current()) !== 'api') return use(service);   // 키가 이미 있으면 바로
            apiOpen = true;
            draw();
        })),
        current() === 'local' && tile('local', '이 PC 안의 AI', '고급에서 고름', true, '', () => {}));

    const modelLine = provider => {
        const key = API_MODELS[provider] || `ai_${provider}_model`;
        const cli = WORK_CLI.includes(provider);
        const input = el('input', { type: 'text', value: store.settings[key] || '', maxLength: 120, autocomplete: 'off', 'aria-label': '모델 이름',
            placeholder: cli ? '비우면 저절로' : '모델 이름', dataset: { key, name: '모델' } });
        return item(`모델 ${provider}`,
            el('div.set-line.top', el('span.set-lt', '모델'), modelPicker(input, async () => (await api.post('/api/ai/models', { provider })).models,
                { label: '모델', emptyLabel: cli ? '저절로 (권장)' : '' })),
            el('details.set-why', el('summary', '목록에 없으면 직접 적기'), input));
    };
    const drawArea = () => {
        const p = current();
        if (apiOpen) {
            const ready = !!store.settings[`${API_KEYS[service]}_set`];
            const sel = el('select', { 'aria-label': 'API 서비스' }, WORK_API.map(([v, name]) => el('option', { value: v, selected: v === service }, name)));
            sel.addEventListener('change', guarded(async ev => {
                ev.stopPropagation();
                service = sel.value;
                if (store.settings[`${API_KEYS[service]}_set`]) await use(service); else draw();
            }));
            clear(area, line('서비스', '', sel),
                service === 'compat' && textLine('ai_compat_base', '호환 주소', '', { placeholder: 'https://openrouter.ai/api/v1' }),
                secretField(API_KEYS[service], 'API 키', service === 'gemini' ? '무료 키는 보낸 글을 Google 이 학습에 쓸 수 있습니다. 결제 등록한 키를 권합니다.' : '',
                    ready ? '' : '키를 넣고 저장하면 이 서비스로 바꿉니다', guarded(() => use(service))),
                el('p.small', el('a', { href: API_LINKS[service], target: '_blank', rel: 'noopener noreferrer' }, 'API 키 받는 곳 열기')),
                ready && modelLine(service), ready && cacheLine());
        } else if (workMode(p) === 'cli') {
            clear(area, modelLine(p), actLine('연결 다시 확인', 'AI 가 답하지 않을 때', '확인', () => connect(p)), p === 'claude_cli' && cacheLine());
        } else {
            clear(area, el('p.small.muted', '지금은 이 PC 의 LM Studio 로만 씁니다. 다른 AI 를 누르면 바뀝니다.'));
        }
    };
    const when = el('div');
    const draw = () => { drawTiles(); drawArea(); clear(when, whenLine()); };
    draw();
    refresh();
    return [offLine('ai_enabled', 'AI 를 안 쓰고 있어요'), tiles, msg, area, when];
}

// 미리 요약하는 때 (12-25 저절로): 이 PC 의 AI 가 일하면 수업 시간에, 밖의 AI 는 받는 대로. 다르게 쓰던 선생님은 그대로 두고 한 줄로 알림
const whenLine = () => kept(store.settings, 'ai_auto_class_only') && keptLine('ai_auto_class_only', '미리 요약하는 때',
    v => (v ? '지금은 내 수업 시간에만 해요. 밖의 AI 는 받는 대로 해도 PC 가 느려지지 않아요' : '지금은 언제든 해요. 이 PC 의 AI 가 일하는 동안 PC 가 느려질 수 있어요'),
    { button: store.settings.ai_auto_class_only ? '받는 대로' : '수업 시간에만' });

// 2026-12-08 프롬프트 캐시 진단: API 키와 Claude Code(긴 안내문을 쓰는 일만)로 쓸 때, 최근 7일 요청의 캐시 적중 비율 한 줄 (요청이 없으면 안 보임)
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

// 학생 이름 가리기 (12-25 하나로): 텔레그램과 구글 캘린더에 함께. 예전에 하나만 켜 둔 선생님은 그 하나만 그대로 두고 알려 줌
function maskLine() {
    const label = '텔레그램·캘린더에서 학생 이름 가리기';
    const box = item(`${label} 이름 ○○`);
    const top = el('div');
    const draw = () => {
        const { telegram_mask_names: tg, gcal_mask: cal } = store.settings;
        const input = switchBox({ checked: !!(tg && cal), 'aria-label': label, onchange: guarded(async () => {
            try { await saveSettings({ telegram_mask_names: input.checked, gcal_mask: input.checked }); toast(`${label} 저장됨`, 'info', 1500); } finally { draw(); }
        }) });
        clear(top, el('label.set-line', el('span.set-lt', label,
            !!tg !== !!cal && el('small', `지금은 ${tg ? '텔레그램' : '구글 캘린더'}에서만 가려요. 켜면 둘 다 가려요`)), input));
    };
    draw();
    box.prepend(top, el('details.set-why', el('summary', '자세히'), el('p', '텔레그램 글의 학생 이름은 "김○○", 캘린더에 올리는 일정의 이름은 ○○○ 로 바꿉니다. '
        + '둘 다 선생님 본인에게만 가므로 처음에는 꺼져 있습니다. 조퇴·외출 사유는 켜고 끄는 것과 상관없이 보내지 않습니다.')));
    return box;
}

// 밖으로 보내는 자료: 처음 쓸 때 한 번 동의한 것들과 학생 이름 가리기
export function outBox() {
    return [
        switchLine('ai_external_ok', '일반 질문을 AI 로 보내기', '', '채팅창의 일반 질문을 밖의 AI 로 보내도 되는지 매번 묻지 않습니다. 끄면 다음 질문 때 다시 한 번 묻습니다. 학생 이름·연락처가 든 글은 이 길에서 계속 막힙니다.'),
        switchLine('exam_ai_ok', '평가 답안을 AI 채점에 보내기', '가리지 않고 그대로 갑니다', '[평가] 채점 앱의 AI 채점·세특은 학생 답안 그림을 밖의 AI 로 보냅니다(활동지 이름 칸은 흰색·번호로 가림). 끄면 [평가]를 열 때 다시 묻습니다.'),
        maskLine(),
        item('무엇을 가리나요', el('details.set-adv', el('summary', '무엇을 가리나요'),
            el('p.small', '학교 자료를 밖의 AI 로 보내기 전에 늘 가립니다: 학생 이름 → [학생1], 학번 → [학번1], 전화번호·주민번호·이메일 → [전화1] 처럼. 답이 오면 이 PC 안에서 원래대로 되돌립니다. 사진·스캔은 가리지 않고 그대로 갑니다.'),
            aiKnownLine())),
    ];
}

// '한 번 더 가리기'를 마지막으로 한 결과 한 줄 (한 적이 없으면 안 보임). 연결 상태는 aiCheck 가 보여 줌
function lastGuard() {
    const box = el('p.small.muted');
    api.get('/api/ai/guard').then(({ last: g }) => g && clear(box, `마지막 ${g.at}: ${g.state === 'ok' ? '한 번 더 가림'
        : g.state === 'partial' ? `한 번 더 가림 (${g.reason || '긴 글은 앞부분만 살핌'})`
            : g.state === 'fallback' ? `규칙 가림만 (${g.reason || '로컬 AI 응답 없음'})` : '규칙 가림만'}`)).catch(() => {});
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

// 이 PC 안의 AI: LM Studio 를 직접 설치한 선생님만
export function localBox(pane) {
    const s = store.settings || {};
    const using = s.ai_work_provider === 'local' || !!s.ai_local_guard || s.ai_provider === 'local';
    const only = el('div');
    const drawOnly = () => {
        const isLocal = store.settings.ai_work_provider === 'local';
        clear(only, actLine('모든 AI 를 이 PC 로만', isLocal ? '지금 이렇게 씁니다. 바꾸려면 쓰는 AI 에서 고르세요' : '자료가 밖으로 안 나가고, 대신 느립니다', isLocal ? '쓰는 중' : '이 PC 로 바꾸기', async () => {
            if (store.settings.ai_work_provider === 'local') return;
            await saveSettings({ ai_work_provider: 'local', ai_provider: 'local' });
            toast('쓰는 AI: 이 PC 의 LM Studio', 'info', 1600);
            drawOnly();
        }));
    };
    drawOnly();
    return [
        el('p.small.muted', 'LM Studio 를 깐 PC 에서만 씁니다. 깔지 않았으면 그대로 두세요.'),
        switchLine('ai_local_guard', '보내기 전에 이 PC 의 AI 로 한 번 더 가리기', '', '규칙이 모르는 학부모 이름·주소 같은 것까지 찾아 가립니다. LM Studio 가 꺼져 있으면 저절로 규칙 가림만 하고 보냅니다. 한 건에 10~30초 더 걸릴 수 있습니다.'),
        store.settings.ai_local_guard && lastGuard(),
        only,
        aiCheck({ auto: using }),   // 0.6.98: LM Studio 를 쓰는 설정일 때만 창을 열 때 바로 찾음
        localModelField(),
        line('보내는 양', '', pick('ai_input_size', '보내는 양', [['normal', '보통 (꼼꼼, 4~5분)'], ['short', '짧게 (빠름, 2분쯤)']], 'normal')),
        using && [item('자동 요약 시간 다음 교시', aiWindowLine()), whenLine()],
        moreBox('더 보기',
            item('LM Studio 설치 도우미', el('details.set-adv', el('summary', 'LM Studio 설치 도우미'), el('div', aiSetup(pane)))),
            item('처음 한 번 필요한 LM Studio 설정 메모리 해제 JIT',
                el('details.set-adv', el('summary', '처음 한 번 필요한 LM Studio 설정'), el('ol.small',
                    el('li', 'LM Studio를 최신 버전으로 업데이트하고 Developer → Server Settings에서 Just-in-Time Model Loading(필요할 때 모델 불러오기)을 켜세요.'),
                    el('li', '필요할 때 불러온 모델은 5분 동안 작업이 없으면 메모리에서 내립니다. 다음 요청은 조금 느릴 수 있습니다.'),
                    el('li', '설치 도우미를 썼다면 [연결 확인 후 적용]을 눌러 모델 이름을 갱신하세요.'))))),
    ];
}

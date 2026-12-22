// 오른쪽 AI 채팅창 — 대화형 학교 서식 채우기 (0.6.83). 12-22 부터 워드(.docx)만 — 한글은 복사본을 편집기로 열어 바로 채움(docmake.js fillForm)
// 양식을 올리면 채울 칸 목록을 AI 와 공유해 부족한 정보만 물어보고,
// 확인·수정한 내용으로 원본 글꼴·표·색 그대로 채운 파일을 바로 만듭니다.
import { api } from './api.js';
import { el, clear, download, guarded } from './ui.js';
import { emit } from './shell.js';

const FORM_EXT = /\.(?:hwp|hwpx|docx)$/i;
const MAX_FORM_BYTES = 10 * 1024 * 1024;

export function isFormFileName(name) {
    return FORM_EXT.test(String(name || '').trim());
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',', 2)[1] || '');
        r.onerror = () => reject(new Error('양식 파일을 읽지 못했습니다.'));
        r.readAsDataURL(file);
    });
}

async function downloadOutput(name) {
    const res = await api.get(`/api/folderdoc/output?name=${encodeURIComponent(name)}`);
    download(await res.blob(), name);
}

export function createChatForm({ onChange, onStatus, onReady }) {
    let form = null;   // { name, kind, fields: [{ id, label, text }], preview }
    let showFields = false;
    const bar = el('div.dock-form-bar', { hidden: true });

    function renderBar() {
        bar.hidden = !form;
        if (!form) { clear(bar); return; }
        const labels = (form.fields || []).map(f => f.label || f.id).filter(Boolean);
        clear(bar,
            el('div.dock-form-head',
                el('span.dock-form-badge', '📝 채울 양식'),
                el('span.dock-form-name', { title: form.name }, form.name),
                el('span.dock-form-meta', `칸 ${form.fields.length}개`),
                el('button.dock-copy', { type: 'button', onclick: () => { showFields = !showFields; renderBar(); } },
                    showFields ? '칸 숨기기' : '칸 보기'),
                el('button.dock-form-x', { type: 'button', title: '양식 빼기', 'aria-label': '양식 빼기', onclick: clearForm }, '✕')),
            showFields && el('div.dock-form-slots',
                labels.length ? labels.join(' · ') : '채울 칸이 감지되지 않았습니다.'));
    }

    async function setFromOsFile(file) {
        if (!file) return null;
        if (!isFormFileName(file.name)) {
            onStatus?.('양식은 .hwp · .hwpx · .docx 파일만 올릴 수 있어요.');
            return null;
        }
        if (file.size > MAX_FORM_BYTES) {
            onStatus?.('양식 파일이 너무 큽니다 (10MB 이하만 가능).');
            return null;
        }
        onStatus?.(`'${file.name}' 양식 칸을 읽는 중…`);
        try {
            const meta = await api.post('/api/folderdoc/form', { name: file.name, data: await fileToBase64(file) });
            form = meta;
            showFields = false;
            renderBar();
            onChange?.();
            onStatus?.(`📝 양식 '${meta.name}' 준비됨 (칸 ${meta.fields.length}개)`);
            onReady?.(meta);
            return meta;
        } catch (e) {
            onStatus?.(e.message || '양식 파일을 읽지 못했습니다.');
            return null;
        }
    }

    async function setFromDeskPath(path) {
        if (!path) return null;
        onStatus?.('양식 칸을 읽는 중…');
        try {
            const meta = await api.post('/api/folderdoc/form-from-file', { path });
            form = meta;
            showFields = false;
            renderBar();
            onChange?.();
            onStatus?.(`📝 양식 '${meta.name}' 준비됨 (칸 ${meta.fields.length}개)`);
            onReady?.(meta);
            return meta;
        } catch (e) {
            onStatus?.(e.message || '양식 파일을 읽지 못했습니다.');
            return null;
        }
    }

    async function clearForm() {
        form = null;
        showFields = false;
        renderBar();
        onChange?.();
        try { await api.del('/api/folderdoc/form'); } catch { /* 이미 없어도 됨 */ }
    }

    async function loadExisting() {
        try {
            const r = await api.get('/api/folderdoc/form');
            if (r && r.form && Array.isArray(r.form.fields) && /\.docx$/i.test(r.form.name || '')) {   // 한글 양식은 이제 편집기에서 채움 (고6)
                form = r.form;
                renderBar();
                onChange?.();
            }
        } catch { /* 무시 */ }
    }

    // 양식을 올렸을 때 채팅창에 띄우는 안내 카드 (원하는 방식으로 바로 대화 시작)
    function introCard(meta, { onAsk }) {
        const labels = (meta.fields || []).map(f => f.label || f.id).filter(Boolean);
        const preview = labels.slice(0, 10).join(' · ') + (labels.length > 10 ? ` 외 ${labels.length - 10}개` : '');
        return el('div.dock-card.dock-form-intro',
            el('div.dock-card-title', `📝 「${meta.name}」 양식이 준비됐어요 (칸 ${meta.fields.length}개)`),
            labels.length
                ? el('p.small.muted', { style: 'margin: 4px 0 8px' }, `채울 자리: ${preview}`)
                : el('p.small.warn', { style: 'margin: 4px 0 8px' }, '표의 빈칸이나 {{자리표시}} 를 찾지 못했어요. 일반 참고 파일로 대화할 수는 있습니다.'),
            labels.length > 0 && el('div.dock-card-btns',
                el('button.btn.small.primary', {
                    type: 'button',
                    onclick: () => onAsk('이 양식을 작성하려고 해. 양식 칸과 참고 자료를 보고 내가 알려 줘야 할 내용부터 번호로 물어봐 줘.'),
                }, '✨ 필요한 정보 물어봐 줘'),
                el('button.btn.small', {
                    type: 'button',
                    onclick: () => onAsk('지금 화면과 업무 폴더의 참고 자료를 보고 이 양식에서 채울 수 있는 칸을 먼저 채워 줘. 부족한 것만 마지막에 물어봐 줘.'),
                }, '📄 참고 자료로 먼저 채우기')),
            el('p.small.muted', { style: 'margin: 6px 0 0' }, '또는 아래 입력 칸에 작성할 내용(예: "내일 3시 과학실2 협의회 회의록 써 줘")을 바로 적어 주세요.'));
    }

    // AI 답에서 파싱된 칸 값 미리보기·수정 + [📄 양식 파일 만들기] 카드
    function fillCard(formFill, { scroll, onCreated } = {}) {
        const inputs = new Map();
        const status = el('div.dock-card-status', { role: 'status' });
        const rows = (formFill.items || []).map(it => {
            const multi = String(it.text || '').includes('\n') || String(it.text || '').length > 48;
            const ctrl = multi
                ? el('textarea', { rows: Math.min(5, Math.max(2, String(it.text || '').split('\n').length)), value: it.text || '' })
                : el('input', { type: 'text', value: it.text || '' });
            inputs.set(it.id, ctrl);
            return el('label.dock-field', el('span', `${it.label || it.id}`), ctrl);
        });
        const makeBtn = el('button.btn.small.primary', {
            type: 'button',
            onclick: guarded(async () => {
                const values = {};
                for (const [id, ctrl] of inputs) {
                    const v = (ctrl.value || '').trim();
                    if (v) values[id] = v;
                }
                if (!Object.keys(values).length) {
                    status.className = 'dock-card-status err';
                    status.textContent = '채울 내용이 하나 이상 있어야 합니다.';
                    return;
                }
                makeBtn.disabled = true;
                status.className = 'dock-card-status';
                status.textContent = '원본 서식 그대로 파일을 만드는 중…';
                try {
                    const res = await api.post('/api/folderdoc/form/fill', { values });
                    emit('outputs-changed');
                    const isHwp = /\.hwpx?$/i.test(res.file);
                    clear(status,
                        el('div', `✅ 「${res.file}」 생성 완료 (${res.filled.length}칸 채움 · 학생 이름은 ○○○ 보호)`),
                        el('div.dock-card-btns',
                            isHwp && el('button.btn.small.primary', {
                                type: 'button',
                                onclick: async () => (await import('./views/hwpedit.js')).openHwpEditor({ output: res.file }),
                            }, '✎ 한글 편집기로 열기'),
                            el('button.btn.small', {
                                type: 'button',
                                onclick: guarded(() => downloadOutput(res.file)),
                            }, '💾 받기')));
                    onCreated?.(res);
                } catch (e) {
                    status.className = 'dock-card-status err';
                    status.textContent = e.message || '양식 파일을 만들지 못했습니다.';
                } finally {
                    makeBtn.disabled = false;
                    scroll?.();
                }
            }),
        }, '📄 양식 파일 만들기');

        const missing = formFill.missing || [];
        return el('div.dock-card.dock-form-card',
            el('div.dock-card-title', `📝 채울 내용 확인 (${formFill.items.length}칸 · 직접 고칠 수 있어요)`),
            ...rows,
            missing.length > 0 && el('p.small.muted', { style: 'margin: 4px 0' },
                `아직 빈 칸 (${missing.length}): ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ' …' : ''}`),
            el('div.dock-card-btns', makeBtn),
            status);
    }

    return {
        bar,
        isActive: () => !!form,
        current: () => form,
        setFromOsFile,
        setFromDeskPath,
        clearForm,
        loadExisting,
        introCard,
        fillCard,
    };
}

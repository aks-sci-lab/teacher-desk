// 📚 교육과정 관리 (0.6.79, aks-sci-lab/curriculum-planner 내장):
// 편제표 관리 · 외부/웹 수강신청 · 확인서 발급 · 집계·개설 확정 · 다음 학년도 시수 통계 · 반편성 · 시간표.
// 로컬 기능은 오프라인으로 이 PC 브라우저(IndexedDB)에 저장되며, 웹 수강신청만 Supabase 로그인으로 연결됩니다.
import { el, clear, toast } from '../ui.js';
import { registerView, openTab } from '../shell.js';
import { openXlsxEditor, openBlankXlsx } from './xlsxedit.js';

let cachedVer = '';
let lastExport = null;
let bridgeBound = false;

function bindCurriculumExcelBridge() {
    if (bridgeBound) return;
    bridgeBound = true;
    window.addEventListener('message', e => {
        if (e.origin !== window.location.origin) return;
        const d = e.data;
        if (!d || d.type !== 'desk-curriculum-xlsx' || !d.bytes) return;
        const bytes = d.bytes instanceof Uint8Array ? d.bytes : new Uint8Array(d.bytes);
        const name = String(d.name || '교육과정.xlsx');
        lastExport = { name, bytes };
        toast(el('span',
            `📊 ${name} 내보냄 · `,
            el('button.btn.small.primary', {
                type: 'button',
                onclick: () => openXlsxEditor({ name, bytes }),
            }, '엑셀 편집기에서 열기')), 'ok', 9000);
    });
}

export function openCurriculum() {
    bindCurriculumExcelBridge();
    let hostPane = null;
    return openTab({
        id: 'curriculum',
        title: '교육과정',
        menu: true,
        wide: true,
        onClose() {
            hostPane?.classList.remove('cur-pane');
            hostPane = null;
        },
        render(pane) {
            hostPane = pane;
            pane.classList.add('cur-pane');
            const verEl = el('span.small.muted', cachedVer ? `v${cachedVer}` : '');
            const frame = el('iframe.cur-frame', {
                src: '/curriculum/index.html',
                title: '교육과정 관리',
            });
            const bar = el('div.cur-bar',
                el('div.cur-bar-left',
                    el('b', '교육과정 관리'),
                    verEl,
                    el('span.small.muted.cur-note', '로컬 작업은 이 PC 에 저장 · 웹 수강신청 로그인 시 온라인 연동')),
                el('div.cur-bar-acts',
                    el('button.btn.small', {
                        type: 'button',
                        title: '방금 내보낸 교육과정 엑셀 또는 새 엑셀을 업무 데스크 편집기에서 바로 엽니다',
                        onclick: () => (lastExport ? openXlsxEditor(lastExport) : openBlankXlsx()),
                    }, '📊 엑셀 편집기'),
                    el('button.btn.small', {
                        type: 'button',
                        title: '교육과정 화면만 다시 불러오기',
                        onclick: () => {
                            try { frame.contentWindow?.location.reload(); }
                            catch { frame.src = '/curriculum/index.html'; }
                        },
                    }, '↻ 새로고침'),
                    el('button.btn.small', {
                        type: 'button',
                        title: '넓은 화면이나 인쇄가 필요할 때 새 창으로 열기 (같은 자료를 공유합니다)',
                        onclick: () => window.open('/curriculum/index.html', '_blank'),
                    }, '↗ 새 창에서 열기')));
            clear(pane, bar, frame);
            if (!cachedVer) {
                fetch('/curriculum/version.json', { cache: 'no-cache' })
                    .then(r => (r.ok ? r.json() : null))
                    .then(d => {
                        if (d?.version) {
                            cachedVer = String(d.version);
                            if (verEl.isConnected) verEl.textContent = `v${cachedVer}`;
                        }
                    })
                    .catch(() => { /* 버전 표시 생략 */ });
            }
        },
    });
}

registerView({ id: 'curriculum', icon: '교육', label: '교육과정', noSide: true, renderSide() {}, open: openCurriculum });

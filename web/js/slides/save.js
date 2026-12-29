// 차시 슬라이드 창의 [저장]: 교실용 파일(export.js) 또는 파워포인트(pptx.js) 고르기. 묻는 것과 저장 뒤 알림은 둘이 같음.
import { icon } from '../icons.js';
import { el, toast, askConfirm, download } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { cutsIn, exportDeck } from './export.js';
import { lostSay } from './split.js';

const AI_WARN = 'AI 가 쓴 원고예요. 설명이 어긋난 곳이 있을 수 있으니, 수업에 쓰기 전에 식·답·설명을 교과서와 꼭 견줘 주세요';
export const aiWarn = win => (win.talk ? 'AI 가 고른 자료로 쓴 원고예요. 띄우기 전에 화면과 발표자 메모의 날짜·숫자·이름을 자료와 꼭 견줘 주세요' : AI_WARN);
export const fileName = (s, ext) => `${String(s || '수업 슬라이드').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80)}${ext}`;

// win: 슬라이드 창(window.js), anchor: [저장] 단추, job: 두 번 눌러도 한 번만, 방금 고친 것이 저장된 뒤에
export function savePop(win, anchor, job) {
    const memo = el('input', { type: 'checkbox', checked: true });
    const pick = (name, label, title, run) => el('button.btn', { type: 'button', title, onclick: () => { closePopover(); job(run)(); } }, icon(name), label);
    openPopover(anchor, { title: '저장', width: 340, body: el('div.sl-pick',
        pick('download', html(win), '교실 PC·전자칠판에서 인터넷 없이 여는 파일 하나', () => saveHtml(win)),
        el('p.muted', '교실 PC·전자칠판에서 두 번 눌러 열고 넘겨요'),
        el('div.sl-ppt', pick('slides', '파워포인트', '글과 식을 고칠 수 있는 파워포인트 파일', () => savePptx(win, anchor, memo.checked)), el('label', memo, '메모도 넣기')),
        el('p.muted', '글·식·표를 파워포인트에서 고쳐 써요')) });
}

const html = win => (win.talk ? '발표 파일' : '교실용 파일');

async function sure(win, title) {
    const { doc } = win.data, holes = win.holes(doc.slides);
    if (doc.ai && !await askConfirm({ title: '확인이 필요한 원고예요', message: aiWarn(win), ok: '확인했어요, 저장' })) return false;
    return !holes || askConfirm(`그림 자리 ${holes}곳이 비어 있어요. 빈 칸 그대로 저장할까요?`, { title, ok: '그대로 저장' });
}

function done(win, blob, ext, what, more = '') {
    download(blob, fileName(win.data.title || win.step.title, ext));
    toast(win.talk ? `${what.replace(/메모와$/, '')}${more}` : `${what} 누르면 나오는 답이 들어 있으니 학생에게 주지 마세요.${cutsIn(win.data.doc) ? ' 교과서 그림도 들어 있어 인터넷에 올리면 안 돼요.' : ''}${more}`, 'info', 9000);
}

async function saveHtml(win) {
    if (!await sure(win, html(win))) return;
    const { exportDeck } = await import('./export.js');
    const r = await exportDeck(win.data.doc, win.pic);
    done(win, r.blob, '.html', win.talk ? '발표 파일을 저장했어요. 두 번 눌러 열어요.' : '교실 PC 용입니다.', r.fonts ? '' : ' 글꼴을 받지 못해 글꼴 없이 저장했어요.');
}

async function savePptx(win, anchor, notes) {
    if (!await sure(win, '파워포인트')) return;
    const { exportPptx } = await import('./pptx.js');
    const label = anchor.lastChild, was = label.textContent;
    anchor.disabled = true;
    let r;
    try {
        r = await exportPptx(win.data, win.pic, { notes, onStep: (i, n) => { label.textContent = `옮기는 중 ${i}/${n}`; } });
    } finally {
        label.textContent = was;
        anchor.disabled = false;
    }
    if (win.closed) return;
    const lost = lostSay(r.lost);
    if (lost && !await askConfirm({ title: '옮기지 못한 것이 있어요', message: lost, ok: '그대로 저장' })) return;
    done(win, r.blob, '.pptx', `파워포인트로 저장했어요.${notes ? ' 메모와' : ''}`);
}

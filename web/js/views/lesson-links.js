// [수업] 차시의 [+ 자료] 작은 창 (R1~R5, 12-25 업무 흐름 검토 '세 갈래'): 업무 폴더 파일·드라이브 파일·인터넷 주소를 한 창에서 붙임.
// 드라이브에서 고르기는 개발 중 기능(dev-only)이고, 고르는 창은 lessons.js openPick 이 띄움.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, toast, guarded } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { openUploadPick } from '../uploadpick.js';
import { folderOn } from '../store.js';
import { goSettings } from '../gosettings.js';

// s: 차시. done: 붙인 뒤 진도표 다시 읽기. drive: 드라이브 고르기 창 열기
export function linkForm(anchor, s, { done, drive }) {
    const add = async body => {
        const r = await api.post(`/api/lessons/steps/${s.id}/links`, body);
        closePopover();
        toast(`${s.no}차시에 자료를 붙였어요`, 'info', 5000, { action: { label: '되돌리기', onClick: guarded(async () => {
            await api.del(`/api/lessons/links/${r.id}`);
            done();
        }) } });
        done();
    };
    const fromFolder = () => {
        if (!folderOn()) return toast('업무 폴더를 아직 정하지 않았어요', 'info', 6000, { action: { label: '설정 열기', onClick: () => goSettings('folder') } });
        openUploadPick(anchor, { title: `${s.no}차시에 붙일 파일`, act: '붙이기', choose: guarded(f => add({ path: f.path, title: f.name })) }, '');
    };
    const url = el('input', { type: 'url', placeholder: 'https://… (구글 문서·슬라이드·영상 주소)', required: true });
    const title = el('input', { type: 'text', placeholder: '이름 (비우면 주소로 짐작)', maxLength: 120 });
    const form = el('form.lp-form', { onsubmit: guarded(async e => { e.preventDefault(); await add({ url: url.value, title: title.value }); }) },
        el('div.lp-from',
            el('button.btn', { type: 'button', title: '한글·PPT·PDF 파일. 파일은 그 자리에 그대로 있어요', onclick: fromFolder }, icon('files'), '업무 폴더에서 고르기'),
            el('button.btn.dev-only', { type: 'button', title: '구글 드라이브 파일 (개발 중)', onclick: drive }, icon('cloud'), '드라이브에서 고르기')),
        el('label.field', el('span', '주소 붙이기'), url), el('label.field', el('span', '이름'), title),
        el('div.row', el('span.spacer'), el('button.btn.small.primary', { type: 'submit' }, '붙이기')));
    openPopover(anchor, { title: `${s.no}차시 자료`, body: form, width: 380 });
    url.focus();
}

// 평가계획서 표 → 학교 양식 채우기 (선생님 2026-12-08 "평가 계획서 작성도 문서작성 기능을 호출하는건 어때")
// - 계획서 카드 [학교 양식으로 내보내기](12-07 시안 이름): 넣어 둔 작년 계획서·양식(한글)이나 새로 고른 양식을 '올해 이름'의 사본으로
//   오른쪽 떠 있는 문서 창에 열고, 그 탭에 계획서 표 글을 붙인 뒤(memoctx.js) AI 채팅창이 알맞은 칸을 골라 미리보기 카드.
//   빈칸은 채우고 작년 값이 든 칸은 올해 값으로 바꿈. 넣기는 선생님이 카드에서 보고 누름, 저장은 편집기에서(원본은 그대로).
// - 새로 만들지 않고 문서 작성 공통 부품을 불러 씀: 칸 나눠 넣기(aidock-docput.js), 탭 자료(memoctx.js).
import { api } from '../api.js';
import { el, toast, guarded, modal, askConfirm } from '../ui.js';
import { openUploadPick } from '../uploadpick.js';
import { setTabSource } from '../memoctx.js';
import { store } from '../store.js';

const KIND = { written: '지필', perf: '수행' };
const OWNER = { me: '내가 다', split: '나눠서', other: '공동 교사만' };
const isHwp = name => /\.hwpx?$/i.test(name || '');

// AI 에게 보낼 계획서 표 글 (학생 이름 없음)
export function planText({ subject, plan, areas }) {
    const me = String(store.settings?.teacher_name || '').trim();
    const head = `${subject.name} ${plan.year}학년도 ${plan.term}학기 평가계획`
        + ` (${[subject.grade, subject.classes, me ? `담당 교사 ${me}` : '', subject.teachers ? `공동 교사 ${subject.teachers}` : ''].filter(Boolean).join(', ')})`;
    const total = Math.round(areas.reduce((n, a) => n + Number(a.ratio || 0), 0) * 10) / 10;
    const rows = areas.map(a => [`${a.label}${a.title ? ` ${a.title}` : ''}`, KIND[a.kind], `${a.ratio}%`, a.when_text || '(확인 필요)',
        a.method || '', a.owner === 'me' ? OWNER.me : a.owner === 'split' ? `나눠서(나 ${[a.my_classes, a.my_items].filter(Boolean).join(' · ') || '내 몫'}, ${a.teacher || '공동 교사'})` : `${a.teacher || '공동 교사'} 담당`].join(' | '));
    return [head, '평가 영역 | 종류 | 반영 비율 | 시기 | 방법 | 담당', ...rows, `합계 | | ${total}% | | |`,
        plan.note ? `유의점: ${plan.note}` : ''].filter(Boolean).join('\n');
}

const TASK = '이 평가계획 표로 학교 평가계획서 양식을 올해 것으로 만들어 줘. 평가 영역·반영 비율·시기·방법 칸이 비어 있으면 채우고, '
    + '작년 값이 들어 있으면 올해 값으로 바꿔. 학년도·학기·과목·담당 교사도 맞춰. 평가 영역 이름이 바뀌면 문서의 다른 표·글에 있는 옛 이름도 모두 새 이름으로 바꿔. 표에서 비어 있는 값(방법 등)과 표에 없는 내용(성취기준·채점 기준 등)이 든 칸은 지금 글 그대로 두고 고르지 마.';

async function openForm(name, bytes, data) {
    const { openHwpEditor } = await import('./hwpedit.js');
    const { putTableInto } = await import('../aidock.js');
    const { subject, plan } = data;
    const ext = (name.match(/\.hwpx?$/i) || ['.hwpx'])[0].toLowerCase();
    const fileName = `${subject.name} ${plan.year}학년도 ${plan.term}학기 평가계획서${ext}`.replace(/[\\/:*?"<>|]/g, ' ');
    const tab = await openHwpEditor({ name: fileName, bytes, float: true, winMode: 'right' });
    const src = { kind: '평가계획서 표', title: `${subject.name} ${plan.year}-${plan.term}학기`, from: '', body: planText(data) };
    if (tab?.id) setTabSource(tab.id, src);
    toast('오른쪽 문서 창에 올해 이름의 사본을 열었어요. AI 채팅창에서 넣을 칸을 보고 [넣기]를 누르세요.', 'info', 6000);
    return putTableInto({ tabId: tab?.id, src, task: TASK });
}

function pickForm(e, data) {
    const input = el('input', { type: 'file', accept: '.hwp,.hwpx', dataset: { suggestTitle: '🪄 채울 학교 평가계획서 양식(한글)을 골라 주세요' },
        onchange: guarded(async () => {
            const f = input.files[0];
            if (!f) return;
            if (!isHwp(f.name)) { toast('한글(.hwp·.hwpx) 양식만 채울 수 있어요.', 'error'); return; }
            await openForm(f.name, new Uint8Array(await f.arrayBuffer()), data);
        }) });
    openUploadPick(e?.currentTarget, input, 'eval-plan');
}

// [학교 양식으로 내보내기]: 넣어 둔 한글 파일이 있으면 그걸로 할지 묻고, 없으면 양식 고르기
export async function fillForm(e, data) {
    if (!data.areas.length) { toast('계획서 표에 영역 줄이 있어야 양식을 채울 수 있어요.', 'error'); return; }
    const anchor = e?.currentTarget;
    const total = Math.round(data.areas.reduce((n, a) => n + Number(a.ratio || 0), 0) * 10) / 10;
    if (total !== 100 && !await askConfirm({ title: '비율 합이 100%가 아니에요', ok: '그래도 채우기', cancel: '표 먼저 고치기',
        message: `지금 계획서 표의 반영 비율 합이 ${total}%예요. 이대로 양식을 채울까요?` })) return;
    e = { currentTarget: anchor };
    const { plan } = data;
    if (!isHwp(plan.src_name)) { pickForm(e, data); return; }
    const useSrc = guarded(async () => {
        m.close();
        const res = await api.get(`/api/evalplan/plan/${plan.id}/source`);
        await openForm(plan.src_name, new Uint8Array(await res.arrayBuffer()), data);
    });
    const m = modal({
        title: '학교 양식으로 내보내기', size: 'small',
        body: el('div.modal-pad.eps',
            el('p.eps-lead', '계획서 표의 영역·비율·시기·방법으로 한글 양식을 채워 결재용 문서를 만들어요. 원본 파일은 바뀌지 않고 올해 이름의 사본이 열려요.'),
            el('div.eps-choice',
                el('button.btn.primary', { type: 'button', onclick: useSrc }, `📄 넣어 둔 '${plan.src_name}' 으로`),
                el('button.btn', { type: 'button', onclick: ev => { m.close(); pickForm(ev, data); } }, '다른 양식 고르기'))),
        foot: [el('button.btn', { type: 'button', onclick: () => m.close() }, '취소')],
    });
}

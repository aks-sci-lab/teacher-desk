// 정리 규칙 키우기 화면 조각 (0.6.93): 정리 도우미의 '규칙 키우기' 칸과 AI 채팅창 카드가 같이 씀.
// 선생님이 마음에 든·안 든 점(또는 사진)을 쓰면 AI 가 규칙 고칠 제안 → 영향을 미리 보여 주고 [적용] 을 눌러야 저장 → [되돌리기].
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(new Error('사진을 읽지 못했습니다'));
        r.readAsDataURL(file);
    });
}

// onChange(): 규칙이 바뀐 뒤 부르는 곳이 화면을 새로 그리게 (선택)
export function rulesPanel({ onChange, compact = false, initial = '' } = {}) {
    const box = el('div.tr-panel');
    const text = el('textarea', { rows: compact ? 2 : 3, maxlength: 1500, 'aria-label': '정리 규칙에 대한 의견',
        placeholder: '마음에 드는 점·안 드는 점을 적어 주세요. 예) "평가 폴더에 상담 파일이 섞여요", "동아리 파일은 따로 모아 줘요"' });
    text.value = initial;
    const photo = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
    const photoName = el('span.muted.small');
    const out = el('div.tr-out', { role: 'status' });
    const rulesBox = el('pre.tr-rules');
    const histBox = el('div.tr-hist');

    const load = guarded(async () => {
        const s = await api.get('/api/tidyrules');
        rulesBox.textContent = s.rules;
        clear(histBox, s.history.length ? [el('h4.td-h4', '최근 규칙 변경'), ...s.history.slice(0, 5).map(h =>
            el('div.tr-h', el('span', `${h.at.slice(5)} · ${(h.notes || []).join(' / ') || h.text}`),
                h.undone ? el('span.muted', ' (되돌림)') : null))] : []);
        return s;
    });

    const send = guarded(async () => {
        const t = text.value.trim();
        const f = photo.files[0];
        if (!t && !f) { toast('의견을 적거나 사진을 골라 주세요.'); return; }
        clear(out, el('span.muted', f ? '사진을 보고 생각하는 중… (이 PC 의 AI 로만 봅니다)' : 'AI 가 생각하는 중…'));
        const body = { text: t };
        if (f) body.image = await fileToBase64(f);
        try {
            show(await api.post('/api/tidyrules/propose', body), t);
        } catch (e) {
            clear(out, el('span.err', e.message || String(e)));
        }
    });

    const feedback = (kind, t) => guarded(async () => {
        if (!t) { toast('먼저 의견을 적어 주세요.'); return; }
        await api.post('/api/tidyrules/feedback', { kind, text: t });
        toast(kind === 'like' ? '마음에 든다고 기록했어요. 다음 제안에 반영됩니다.' : '마음에 안 든다고 기록했어요. 다음 제안에 반영됩니다.');
    });

    const show = (p, userText) => {
        const e = p.effect;
        clear(out,
            p.say ? el('p.tr-say', `🤖 ${p.say}`) : null,
            p.changed ? el('div.tr-diff',
                el('b', '바뀌는 규칙'), el('ul', p.notes.map(n => el('li', n))),
                el('p.small', `지금 업무 폴더 파일 ${e.files}개 중 낱말 규칙에 걸리는 파일: ${e.matched_before}개 → ${e.matched_after}개 (들어갈 폴더가 달라지는 파일 ${e.changed}개)`),
                e.examples.length ? el('ul.small', e.examples.map(x => el('li', `${x.file}: ${x.from || '해당 없음'} → ${x.to || '해당 없음'}`))) : null,
                el('div.tr-btns',
                    el('button.btn.primary.small', { onclick: guarded(async ev => {
                        ev.currentTarget.disabled = true;
                        await api.post('/api/tidyrules/apply', { id: p.id });
                        toast('정리 규칙을 바꿨습니다. 이미 옮긴 파일은 그대로고, 새 파일부터 새 규칙을 씁니다.');
                        clear(out, el('span.ok', '✅ 적용했습니다'), ' ', el('button.btn.small', { onclick: guarded(async () => {
                            await api.post('/api/tidyrules/undo', {});
                            toast('규칙을 되돌렸습니다');
                            clear(out); await load(); onChange?.();
                        }) }, '↩ 되돌리기'));
                        text.value = ''; photo.value = ''; photoName.textContent = '';
                        await load(); onChange?.();
                    }) }, '이대로 적용'),
                    el('button.btn.small', { onclick: () => clear(out) }, '적용 안 함')))
                : el('p.small.muted', '고칠 규칙은 없다고 봤어요. 더 알려 주실 점이 있으면 다시 적어 주세요.'));
    };

    box.append(
        el('p.small.muted', '마음에 드는 점·안 드는 점을 계속 적으면 AI 가 정리 규칙(폴더별 낱말)을 고칠 제안을 합니다. [이대로 적용] 을 눌러야 바뀌고, 언제든 되돌릴 수 있어요. 파일 이름만 보며(학생 이름은 가림), 파일은 옮기지 않습니다.'),
        text,
        el('div.tr-btns',
            el('button.btn.primary.small', { onclick: send }, '의견 보내기'),
            el('button.btn.small', { onclick: () => photo.click(), title: '화면 캡처·폴더 사진·문서 사진을 보여 주고 판단을 받아요 (이 PC 의 AI 로만 봅니다)' }, '📷 사진으로 물어보기'),
            el('button.btn.small', { onclick: feedback('like', text.value.trim()) }, '👍 마음에 들어요'),
            el('button.btn.small', { onclick: feedback('dislike', text.value.trim()) }, '👎 마음에 안 들어요'),
            photoName, photo),
        out,
        compact ? null : el('details.tr-cur', el('summary', '지금 정리 규칙 보기'), rulesBox),
        compact ? null : histBox);
    photo.onchange = () => { photoName.textContent = photo.files[0] ? `📷 ${photo.files[0].name}` : ''; };
    if (!compact) load();
    return box;
}

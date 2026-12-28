// 문서 창(편집기 탭)마다 '어디서 온 자료인지'(쪽지 등)를 기억 — AI 채팅창이 [🪄 쪽지 내용으로 빈칸 채우기]·새 문서 쓰기에 씀.
// 선생님 12-08 "메신저에서 메신저 내용으로 이 기능 사용할 수 있게": 쪽지 첨부 양식을 열면 그 쪽지가 이 탭에 붙음.
// 다른 자리(업무 폴더 등)도 같은 모양 { kind, title, from, body } 으로 붙이면 같은 단추가 그대로 됨.
const byTab = new Map();

export function setTabSource(tabId, src) { if (tabId && src) byTab.set(tabId, src); }
export function tabSource(tabId) { return byTab.get(tabId) || null; }

// 쪽지 한 통 → 붙일 자료 (본문은 앞쪽만). id·source·status 는 문서 창 [↩ 쪽지로]·[↩ 답장에 첨부] 용 (docback.js, AI 에는 안 감)
export function memoSource(it) {
    const body = String(it?.body || '').replace(/\n*\((?:보낸|받는) 사람:[^\n]*\)\s*$/, '').trim();
    return { kind: '쪽지', title: it?.title || '', from: it?.who?.name || '', body: body.slice(0, 3000),
        id: it?.id || null, source: it?.source || '', status: it?.status || '' };
}

// 자료의 출처대로 kind 까지 맞춘 것 (공문은 [↩ 공문으로])
export const itemSource = it => (['cool', 'cool_sent'].includes(it?.source) ? memoSource(it) : { ...memoSource(it), kind: '공문' });

// AI 에게 같이 보낼 글
export function sourceText(src) {
    if (!src) return '';
    return `[${src.kind}${src.from ? ` · 보낸 분 ${src.from}` : ''}] ${src.title}\n${src.body}`.slice(0, 3400);
}

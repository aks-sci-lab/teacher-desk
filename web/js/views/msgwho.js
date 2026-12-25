// 말로 부탁한 쪽지("김가온, 이하늘 선생님께 … 쪽지 보내 줘")의 받는 사람을 주소록에서 찾음 (2026-12-25 AI 채팅 → 쓰기 칸).
// 이름이 꼭 한 분이면 받는 사람(to), 같은 이름이 여럿이거나 주소록에 없으면 물어볼 것(ask: [{name, list}]) —
// 쓰기 칸이 그 줄을 보여 주고, 고르거나 빼기 전에는 보내지 않음 (말없이 빠지거나 다른 분께 가지 않게).
const squash = s => String(s || '').replace(/\s+/g, '');

export function pickPeople(names, people, { group = false, me = '' } = {}) {
    const wanted = [...new Set(String(names || '').split(/[,，、·;]/).map(x => x.trim()).filter(Boolean))];
    const to = [], ask = [];
    for (const name of wanted) {
        const list = people.filter(p => squash(group ? p.dept : p.name) === squash(name));
        if (group && list.length) to.push(...list.filter(p => squash(p.name) !== squash(me)));   // '○○부 선생님들께' = 나 빼고 모두 한 통
        else if (list.length === 1) to.push(list[0]);
        else ask.push({ name, list });
    }
    return { to: to.map(({ label, dept, name }) => ({ label, dept, name })), ask };
}

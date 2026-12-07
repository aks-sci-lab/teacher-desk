// ⚙ 설정 → 내 자료 (0.6.152): 이 PC 에 쌓인 자료를 한 곳에서 보고 · 백업하고 · 되살리고 · 비밀값을 지움
// 동작은 서버(desk/mydata.py). 자료는 늘 이 PC 에만 있고, 다른 선생님께 나눠 줘도 각자 자기 PC 에서 관리합니다.
import { api } from '../api.js';
import { el, clear, toast, guarded, download, askConfirm } from '../ui.js';
import { item } from './setfields.js';

export const mydataLine = () => '용량 · 백업 · 되살리기';

const mb = n => (n >= 1024 * 1024 * 1024 ? `${(n / 1024 / 1024 / 1024).toFixed(1)}GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

function sizeBox() {
    const box = el('div');
    const paint = guarded(async () => {
        const s = await api.get('/api/mydata');
        clear(box,
            el('ul.small', s.groups.map(g => el('li', `${g.label}: ${mb(g.bytes)}`))),
            el('p.hint', `모두 ${mb(s.total)} · ${Object.entries(s.counts).map(([k, v]) => `${k} ${v}`).join(' · ')}`));
    });
    paint();
    return item('자료 용량 크기 개수 얼마나', el('div.field', el('span', '내 자료 얼마나 쌓였나'),
        el('span.hint', '이 PC 의 data 폴더에만 있고, 어디로도 올라가지 않아요(드라이브 동기화를 켠 경우 제외).')), box);
}

function backupBox() {
    const pick = el('input', { type: 'file', accept: '.db', style: 'display: none' });
    pick.addEventListener('change', guarded(async () => {
        const f = pick.files[0];
        pick.value = '';
        if (!f) return;
        if (!(await askConfirm(`'${f.name}' 으로 지금 자료를 통째로 바꿀까요?\n지금 자료는 data/backups 에 먼저 남겨 둬요(최근 5개). 바꾼 뒤 화면이 새로 열려요.`, { title: '백업으로 되살리기', ok: '바꾸기', danger: true }))) return;
        const r = await api.postBytes('/api/mydata/restore', {}, new Uint8Array(await f.arrayBuffer()));
        toast(`되살렸어요. 이전 자료는 data/backups/${r.kept} 에 남겨 뒀어요.`, 'info', 6000);
        setTimeout(() => location.reload(), 1500);
    }));
    return item('백업 파일 만들기 내려받기 되살리기 가져오기 복원 이사 새 PC',
        el('div.field', el('span', '백업 파일'), el('span.hint', '학생 명단·출결·수신함·일정이 든 파일 하나예요. 새 PC 로 옮기거나 학년도 끝에 보관할 때 쓰세요. 내려받은 파일에는 학생 정보가 있으니 본인만 보관하세요.')),
        el('div.row',
            el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => {
                const res = await api.get('/api/mydata/backup');
                download(await res.blob(), `teacher-desk-backup-${new Date().toISOString().slice(0, 10)}.db`);
            }) }, '백업 파일 내려받기'),
            el('button.btn.small', { type: 'button', onclick: () => pick.click() }, '백업 파일에서 되살리기'), pick));
}

function secretsBox() {
    const box = el('div');
    const paint = guarded(async () => {
        const s = await api.get('/api/mydata');
        clear(box, el('div.row',
            el('button.btn.small.danger', { type: 'button', onclick: guarded(async () => {
                if (!(await askConfirm(`이 PC 에 저장된 키·토큰(${s.secrets.map(x => x.label).join(', ')})을 모두 지울까요?\n쓰던 기능은 다시 연결해야 해요. 드라이브 복구 키와 구글 로그인은 지우지 않아요.`, { title: '키·토큰 지우기', ok: '지우기', danger: true }))) return;
                const r = await api.post('/api/mydata/clear-secrets', {});
                toast(r.cleared.length ? `${r.cleared.length}개를 지웠어요.` : '지울 것이 없었어요.', 'info');
            }) }, '키·토큰 모두 지우기')));
    });
    paint();
    return item('비밀값 키 토큰 지우기 공용 PC 반납', el('div.field', el('span', '키·토큰 지우기'),
        el('span.hint', 'PC 를 반납하거나 다른 사람에게 넘기기 전에 쓰세요. AI 키·텔레그램 토큰·나이스 인증키 같은 것만 지우고 학생 자료는 그대로예요.')), box);
}

export function mydataBoxes() {
    return [sizeBox(), backupBox(), secretsBox(),
        item('로그 기록 내려받기', el('p.small.muted', '문제가 생겼을 때 보내는 사용 기록은 ‘업데이트·고급’ 에 있어요(학생 이름은 가려져 있어요).'))];
}

// 켤 때 깨진 설정·자료 파일을 되살렸으면 안내 창 한 번 (코드 분석 리포트 ④, 서버 desk/safestart.py)
import { api } from './api.js';
import { el, modal, guarded } from './ui.js';

export async function maybeShowStartNote() {
    let r;
    try { r = await api.get('/api/startnote'); } catch { return; }
    if (r?.damaged) damagedPopup(r.damaged);
    if (!r?.notes?.length) return;
    let m = null;
    m = modal({
        title: '⚠ 깨진 파일을 되살려서 켰습니다',
        body: el('div.whatsnew', r.notes.map(n => [
            el('p', el('strong', n.title)),
            el('ul.whatsnew-list', n.lines.map(t => el('li', el('span', t)))),
        ])),
        foot: [el('button.btn.primary', { type: 'button', onclick: () => m.close() }, '확인했습니다')],
        onClose: () => { api.post('/api/startnote/seen', {}).catch(() => {}); },
        backdropClose: false,   // 바깥을 잘못 눌러 읽기 전에 사라지지 않게
        keep: true,             // 메뉴를 바꿔도 닫지 않음
    });
}

// 자료 파일(desk.db)의 일부가 상했으면 백업에서 되살리기를 권함 (서버 desk/dbhealth.py). 저절로 되살리지 않고 선생님이 누름
let open = null, later = 0;
const day = at => `${Number(at.slice(5, 7))}월 ${Number(at.slice(8, 10))}일 ${at.slice(11, 16)}`;
function damagedPopup(d) {
    if (open || Date.now() < later) return;
    open = modal({
        title: '⚠ 자료 파일의 일부가 상했어요',
        body: el('div.modal-pad',
            el('p', '저장된 백업으로 되살려 주세요. 그대로 쓰면 일부 화면이 안 열리고, 새로 넣은 것도 잃을 수 있어요.'),
            d.good
                ? el('p', '가장 새 온전한 백업은 ', el('b', day(d.good.at)), ' 것이에요. 그 뒤에 넣은 내용은 빠져요.')
                : el('p', '이 PC 에 온전한 자동 백업이 없어요. 내려받아 둔 백업 파일이 있으면 ⚙ 설정 → 내 자료와 백업에서 되살릴 수 있어요.'),
            el('p.small.muted', '지금 자료는 지우지 않고 data/backups 에 따로 남겨 둬요. 상한 동안에는 자동 백업을 멈춰서 온전한 백업이 지워지지 않아요.')),
        foot: [
            el('button.btn', { type: 'button', onclick: () => open.close() }, '나중에'),
            el('button.btn', { type: 'button', onclick: guarded(async () => {
                const { savedPopup } = await import('./views/mydata.js');
                open.close();
                savedPopup();
            }) }, '다른 백업 고르기'),
            d.good && el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                const { afterRestore } = await import('./views/mydata.js');
                afterRestore(await api.post('/api/mydata/restore-saved', { name: d.good.name }), '되살렸어요.');
            }) }, `${day(d.good.at)} 백업으로 되살리기`),
        ].filter(Boolean),
        onClose: () => { open = null; later = Date.now() + 60 * 60 * 1000; },   // [나중에]면 한 시간 뒤 다시
        backdropClose: false,
        keep: true,
    });
}
async function checkDamaged() {
    if (open || Date.now() < later) return;
    const r = await api.get('/api/startnote').catch(() => null);
    if (r?.damaged) damagedPopup(r.damaged);
}
if (!new URLSearchParams(location.search).get('silent-print')) {
    window.addEventListener('desk-damaged', checkDamaged);   // 요청이 상한 자료 때문에 실패함(api.js)
    setTimeout(checkDamaged, 2 * 60 * 1000);                 // 켠 직후 뒤에서 도는 자동 백업이 알아챈 것
    setInterval(checkDamaged, 10 * 60 * 1000);               // 며칠씩 켜 두는 PC
}

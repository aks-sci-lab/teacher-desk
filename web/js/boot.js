// 화면 시작 문 (웹 게시 H2): PC 화면이면 바로 시작, 웹 화면이면 먼저 PC 의 업무 데스크(도우미)와 잇고 시작.
// 웹 화면에서 처음 도우미에 연결할 때 브라우저가 '이 기기의 다른 앱에 연결'을 한 번 물어봄(크롬 142+ Local Network Access).
// 그 창이 갑자기 뜨지 않게 우리 안내를 먼저 보이고, 선생님이 [연결하기]를 누르면 묻게 함.
import * as link from './desk-link.js';

const RETRY_MS = 3000;

function overlay(title, lines, buttons) {
    document.querySelector('.desk-link-gate')?.remove();
    const box = document.createElement('div');
    box.className = 'update-box';
    const h = document.createElement('h2');
    h.textContent = title;
    box.append(h);
    for (const line of lines) {
        const p = document.createElement('p');
        p.textContent = line;
        box.append(p);
    }
    const row = document.createElement('div');
    row.className = 'row';
    row.style.gap = '8px';
    row.style.marginTop = '14px';
    for (const [label, act, primary] of buttons) {
        const b = document.createElement(act.href ? 'a' : 'button');
        b.className = primary ? 'btn primary' : 'btn';
        b.textContent = label;
        if (act.href) { b.href = act.href; b.style.textDecoration = 'none'; } else { b.type = 'button'; b.onclick = act; }
        row.append(b);
    }
    box.append(row);
    const wrap = document.createElement('div');
    wrap.className = 'update-overlay desk-link-gate';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', title);
    wrap.append(box);
    document.body.append(wrap);
    box.querySelector('.btn.primary')?.focus();
    return wrap;
}

const pcButton = () => ['PC 화면으로 열기', { href: link.helperPage('/') }];

// 빠른 배포 U0: 화면 본체를 불러오다 실패하면 빈 화면 대신 안내 (웹 화면이면 [PC 화면으로 열기]도)
const loadMain = () => link.loadScreen(() => import('./main.js'), () => {
    const again = ['다시 시도', () => location.reload(), true];
    overlay(link.LOAD_FAIL_TITLE, link.loadFailLines(link.IS_WEB), link.IS_WEB ? [again, pcButton()] : [again]);
});

function showBlocked() {
    overlay('브라우저가 연결을 막고 있어요', [
        '전에 연결 묻는 창에서 [차단]을 누르셨던 것 같아요. 아래처럼 한 번만 풀어 주세요.',
        '① 창 위쪽 주소 옆 아이콘(또는 ⋮ 메뉴)에서 \'사이트 설정\'을 엽니다.',
        '② \'이 기기의 다른 앱\'(또는 \'로컬 네트워크 액세스\')을 [허용]으로 바꿉니다.',
        '③ 이 화면에서 [다시 시도]를 누릅니다.',
    ], [['다시 시도', () => start(), true], pcButton()]);
}

function showOff() {
    const wrap = overlay('PC 의 업무 데스크가 꺼져 있어요', [
        '바탕화면의 업무 데스크를 켜면 이 화면이 저절로 이어져요.',
    ], [['다시 시도', () => start(), true]]);
    // 켜질 때까지 안내를 그대로 둔 채 조용히 다시 봄 (안내를 다시 그리지 않음)
    const again = async () => {
        if (!wrap.isConnected) return;
        if ((await link.hello()).ok) { connect(); return; }
        setTimeout(again, RETRY_MS);
    };
    setTimeout(again, RETRY_MS);
}

function showPairFail() {
    overlay('연결을 마치지 못했어요', [
        '업무 데스크는 켜져 있는데 연결 열쇠를 받지 못했어요. [다시 시도]를 눌러 주세요.',
    ], [['다시 시도', () => link.repair(true), true], pcButton()]);
}

// 웹 화면과 PC 업무 데스크의 판이 다를 때 (웹 게시 H3): 웹에 그 판 화면이 있으면 그리로, 없으면 안내
async function matchVersion(want) {
    const list = await link.hostedVersions();
    if (list?.versions.includes(want)) {
        if (!link.repair()) showPairFail();       // 도우미의 /open 이 자기 판 화면(/v/판/)으로 보내 줌 (20초에 한 번만)
        return;
    }
    const newer = list && link.compareVersion(want, list.latest) > 0;
    overlay(newer ? '웹 화면을 올리는 중이에요' : '업무 데스크를 새 판으로 바꿔 주세요', newer ? [
        `이 PC 의 업무 데스크(${want})에 맞는 웹 화면을 지금 올리고 있어요. 몇 분 뒤 [다시 시도]를 눌러 주세요.`,
    ] : [
        `이 PC 의 업무 데스크(${want})는 웹 화면이 없는 옛 판이에요.`,
        '업무 데스크를 껐다 켜면 새 판으로 바뀌어요. 그 전에는 [PC 화면으로 열기]로 쓰시면 돼요.',
    ], [['다시 시도', () => start(), true], pcButton()]);
}

function askFirst() {
    overlay('PC 의 업무 데스크와 연결할게요', [
        '업무 데스크 화면은 웹에서 받고, 학생 기록·파일은 이 PC 에만 있어요.',
        '[연결하기]를 누르면 브라우저가 \'이 기기의 다른 앱에 연결\'을 물어봐요. [허용]을 눌러 주세요. 처음 한 번만 물어봐요.',
    ], [['연결하기', () => connect(), true], pcButton()]);
}

async function connect() {
    const hi = await link.hello();
    if (hi.ok) {
        document.querySelector('.desk-link-gate')?.remove();
        const want = hi.info?.version;
        if (link.BUILD && want && want !== link.BUILD) return matchVersion(want);   // 화면 판 ≠ 도우미 판 (토큰 받기 전에 먼저)
        if (!link.hasToken()) { if (!link.repair()) showPairFail(); return; }   // 토큰 받으러 도우미의 /open 으로 갔다 옴
        await takeHandOff();
        await loadMain();
        return;
    }
    if (await link.permission() === 'denied') showBlocked();
    else showOff();
}

async function start() {
    const perm = await link.permission();
    if (perm === 'denied') return showBlocked();
    if (perm === 'prompt') return askFirst();
    return connect();
}

// 웹 게시 H4: 처음 웹 화면으로 옮길 때 PC 화면의 브라우저 저장값 중 데스크 화면 것(칸 크기·보기 방식 등)만 도우미에 맡기고 웹 화면으로 감.
// (주소가 바뀌면 브라우저 저장소가 따로라서. 도우미 메모리에만 10분, 이 PC 밖으로 안 나감)
async function handOffToWeb() {
    const items = {};
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (link.isHandOffKey(k)) items[k] = localStorage.getItem(k);   // 데스크 화면 값만 (교육과정 앱 등은 뺌)
        }
        await fetch('/api/ui/handoff', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Token': link.TOKEN },
            body: JSON.stringify({ items }),
        });
    } catch { /* 못 넘겨도 웹 화면은 열림 (칸 크기만 처음부터) */ }
    location.replace('/open?home=1');   // 업무 데스크가 연 창 (교육과정·채점 자료가 있는 브라우저)
}

// 웹 화면: 도우미가 맡아 둔 저장값이 있으면 아직 없는 것만 채움 (한 번만)
async function takeHandOff() {
    try {
        const r = await fetch(`${link.BASE}/api/ui/handoff`, { headers: { 'X-Desk-Token': link.TOKEN }, cache: 'no-store' });
        if (!r.ok) return;
        const { items } = await r.json();
        for (const [k, v] of Object.entries(items || {})) {
            if (link.isHandOffKey(k) && typeof v === 'string' && localStorage.getItem(k) === null) localStorage.setItem(k, v);
        }
    } catch { /* 없으면 그냥 시작 */ }
}

if (!link.IS_WEB) {
    if (new URLSearchParams(location.search).has('to-web')) await handOffToWeb();
    else await loadMain();
} else {
    await start();
}

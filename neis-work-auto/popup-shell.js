/**
 * popup-shell.js — 팝업 틀(2026-12-09 선생님 시안 A "지금 화면에 맞춘 한 장").
 * - 지금 화면에 맞는 일 칸 하나만 크게(autoPanel), 다른 일은 아래 [다른 일] 4칸으로 바꿔 봄.
 * - 화면 분석·요청 세기·양식 받기·진단·모의 나이스는 톱니(⚙)를 누르면 아래서 올라오는 '개발자 도구' 칸에.
 * - 맨 위 한 줄 끝에 업무 데스크 연결 상태. 연결 파일이 없는데 데스크가 켜져 있으면 '옛 폴더에서 켜진 확장'으로 보고 노란 줄로 알림.
 */
(() => {
  if (typeof document === 'undefined') return;
  const el = (id) => document.getElementById(id);
  const DESK_PORT = 8770;   // 데스크 기본 포트(설정에서 바꿨으면 옛 폴더 알림만 안 뜸)
  let userPicked = false;

  function showPanel(name) {
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.body.classList.toggle('wide', ['seteuk', 'attend'].includes(name));
    el('othersWrap').hidden = name === 'edufine' || name === 'shop';   // 에듀파인·쇼핑몰에선 나이스 일을 못 하니 숨김
    placeAutoRecord(name === 'edufine');
  }
  window.autoPanel = (name) => { if (!userPicked) showPanel(name); };
  document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => { userPicked = true; showPanel(b.dataset.tab); }));

  // 화면 기록 줄: 에듀파인이면 가운데 칸에, 아니면 개발자 칸에
  function placeAutoRecord(home) {
    const row = el('autoRecordRow');
    const to = home ? el('autoRecordHome') : el('autoRecordDev');
    if (row && to && row.parentElement !== to) to.appendChild(row);
  }

  // 톱니 → 아래서 올라오는 칸. Esc·바깥 누르기·✕ 로 닫힘
  const sheet = el('devSheet');
  const scrim = el('devScrim');
  function openDev() { scrim.hidden = false; sheet.hidden = false; requestAnimationFrame(() => document.body.classList.add('dev-open')); }
  function closeDev() { document.body.classList.remove('dev-open'); scrim.hidden = true; sheet.hidden = true; el('btnDev').focus(); }
  el('btnDev').addEventListener('click', openDev);
  el('btnDevClose').addEventListener('click', closeDev);
  scrim.addEventListener('click', closeDev);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) { e.preventDefault(); closeDev(); } });

  // 데스크 연결 상태 + 옛 폴더 알아보기
  async function deskAnswers() {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1200);
    try { await fetch(`http://127.0.0.1:${DESK_PORT}/`, { mode: 'no-cors', cache: 'no-store', signal: ctl.signal }); return true; }
    catch (_) { return false; } finally { clearTimeout(t); }
  }
  async function showLink() {
    const dot = el('linkDot');
    const state = el('linkState');
    const banner = el('oldBanner');
    const ver = chrome.runtime?.getManifest?.().version || '';
    const link = await chrome.runtime.sendMessage({ type: 'DESK_LINK_STATE' }).catch(() => null);
    const sep = () => (el('statusMsg').textContent ? ' · ' : '');
    if (link?.linked) {
      dot.className = 'dot ok';
      state.textContent = `${sep()}데스크 연결됨`;
      banner.hidden = true;
      el('verLine').textContent = `판 ${ver} · 앱 폴더 teacher-desk\\neis-work-auto · 데스크 ${link.base.replace('http://', '')}`;
      return;
    }
    dot.className = 'dot off';
    const deskOn = await deskAnswers();
    state.textContent = `${sep()}${deskOn ? '데스크 연결 안 됨' : '데스크 꺼짐'}`;
    el('verLine').textContent = `판 ${ver} · 데스크 연결 파일 없음`;
    if (deskOn) {
      banner.innerHTML = '<b>옛 폴더의 확장이 켜져 있는 것 같아요.</b> 크롬 <b>chrome://extensions</b> 에서 이 확장을 지우고, '
        + '앱 폴더의 <b>teacher-desk\\neis-work-auto</b> 를 다시 로드해 주세요. <span class="muted">(설정 \'크롬 확장\' 연결이 꺼져 있어도 이렇게 보여요)</span>';
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }
  }
  window.refreshLink = showLink;   // popup.js 가 처음 refreshStatus 를 마친 뒤 부름(가운데 '·' 를 맞추려고)
})();

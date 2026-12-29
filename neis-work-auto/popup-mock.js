/**
 * popup-mock.js — 시험용 '모의 나이스에서 켜기'(검토 고칠 것 27).
 * 배포 주소 목록(manifest)에는 진짜 나이스만 둔다. 모의 나이스(이 PC 의 /neis-mock/)는 선생님이 여기서 켤 때만
 * 크롬에 이 PC 주소 허락을 받아 확장 파일을 등록한다. 끄면 등록과 허락을 함께 거둔다.
 */
(() => {
  const el = (id) => document.getElementById(id);
  const ORIGINS = ['http://127.0.0.1/*', 'http://localhost/*'];
  const MATCHES = ['http://127.0.0.1/neis-mock/*', 'http://localhost/neis-mock/*'];
  const IDS = ['neis-mock-isolated', 'neis-mock-main'];
  if (!el('mockOn') || !chrome.scripting?.registerContentScripts) return;

  async function isOn() {
    try { return (await chrome.scripting.getRegisteredContentScripts({ ids: IDS })).length === IDS.length; } catch (_) { return false; }
  }
  async function show() {
    const on = await isOn();
    el('mockOn').hidden = on;
    el('mockOff').hidden = !on;
    el('mockState').textContent = on ? '켜져 있어요. 모의 나이스 탭을 새로고침(F5)한 뒤 쓰세요.' : '꺼져 있어요.';
  }
  async function turnOn() {
    const ok = await chrome.permissions.request({ origins: ORIGINS }).catch(() => false);
    if (!ok) { el('mockState').textContent = '크롬 허락을 받지 못해 켜지 않았어요.'; return; }
    await chrome.scripting.unregisterContentScripts({ ids: IDS }).catch(() => {});
    await chrome.scripting.registerContentScripts([
      { id: IDS[0], matches: MATCHES, js: ['verified.js', 'content.js'], runAt: 'document_idle' },
      { id: IDS[1], matches: MATCHES, js: ['click-allow.js', 'page-bridge.js', 'seteuk-core.js', 'page-seteuk.js', 'page-attend.js', 'page-inspect-generic.js'], runAt: 'document_idle', world: 'MAIN' }
    ]);
    show();
  }
  async function turnOff() {
    await chrome.scripting.unregisterContentScripts({ ids: IDS }).catch(() => {});
    await chrome.permissions.remove({ origins: ORIGINS }).catch(() => {});
    show();
  }
  el('mockOn').addEventListener('click', turnOn);
  el('mockOff').addEventListener('click', turnOff);
  show();
})();

/* 앱 팝업 — 브라우저 기본 창(alert·confirm·prompt) 대신(선생님 12-09 "모든 팝업은 크롬 팝업이 아니라 앱 팝업").
   await appAlert(글) · await appConfirm(글, {ok, cancel, danger}) → true/false · await appPrompt(글, 처음 값, {type}) → 적은 글 / 취소하면 null
   - 기본 창처럼 한 번에 하나씩, 부른 차례대로 뜸(앞 창을 닫아야 다음 창이 뜸).
   - Enter = 확인(취소 단추에 초점이 있으면 취소). 지우기 같은 위험한 물음은 처음 초점이 [취소]라 무심코 친 Enter 로 지워지지 않음, Esc = 취소, Tab 은 창 안에서만 돎, 닫으면 전에 있던 자리로 초점이 돌아감.
   - 지우기·초기화처럼 되돌릴 수 없는 일을 묻는 글이면 확인 단추를 빨갛게(UI-RULES 13).
   이 파일은 맨 먼저 불러옴(다른 파일이 쓰는 전역 이름). 모듈이 아님. */
let APPDQ = Promise.resolve();
const APPD_DANGER = /지울까|지웁니다|지워집니다|지워지고|저장하지 않고 닫|삭제|초기화|비울까|되돌릴 수 없/;

function appDialog(kind, text, value, o) {
  o = o || {};
  const open = () => new Promise(resolve => {
    const prev = document.activeElement, msgText = String(text ?? '');
    const d = document.createElement('dialog'), p = document.createElement('p'), foot = document.createElement('div');
    d.className = 'appdlg';
    d.setAttribute('role', kind === 'prompt' ? 'dialog' : 'alertdialog');
    d.setAttribute('aria-label', o.title || (kind === 'alert' ? '알림' : '확인'));
    d.style.cssText = 'width:min(500px,94vw)';
    p.textContent = msgText;
    p.style.cssText = 'margin:0 0 12px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:60vh;overflow:auto;line-height:1.6;font-size:16px';
    d.append(p);
    let input = null;
    if (kind === 'prompt') {
      input = document.createElement('input');
      input.type = o.type || 'text';
      input.value = value == null ? '' : String(value);
      input.setAttribute('aria-label', msgText.slice(0, 80) || '입력');
      input.style.cssText = 'width:100%;box-sizing:border-box;margin:0 0 12px;font-size:16px;padding:6px 8px';
      d.append(input);
    }
    foot.className = 'f';
    foot.style.cssText = 'justify-content:flex-end;gap:8px';
    const btn = (label, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label; return b; };
    const danger = kind === 'confirm' && (o.danger ?? APPD_DANGER.test(msgText));
    const ok = btn(o.ok || '확인', 'btn' + (danger ? ' red' : ''));
    const cancel = kind === 'alert' ? null : btn(o.cancel || '취소', 'btn ghost');
    if (cancel) foot.append(cancel);
    foot.append(ok);
    d.append(foot);
    const no = kind === 'confirm' ? false : kind === 'prompt' ? null : undefined;
    let done = false, keyed = false;
    const finish = v => {
      if (done) return;
      done = true;
      if (d.open) d.close();
      d.remove();
      if (prev && prev.isConnected && typeof prev.focus === 'function') { try { prev.focus({ preventScroll: true }); } catch (e) { /* 초점을 못 돌려도 그만 */ } }
      resolve(v);
    };
    const yes = () => finish(kind === 'confirm' ? true : kind === 'prompt' ? input.value : undefined);
    /* 키보드로 연 직후 남은 Enter 가 바로 단추를 누르지 않게: 창 안에서 키를 누르기 전의 키보드 누름(detail 0)은 무시 */
    ok.addEventListener('click', e => { if (e.detail || keyed) yes(); });
    if (cancel) cancel.addEventListener('click', e => { if (e.detail || keyed) finish(no); });
    d.addEventListener('keydown', e => {
      keyed = true;
      e.stopPropagation();   // 창이 떠 있는 동안 화면 단축키(Enter·화살표 등)가 뒤에서 돌지 않게(기본 창처럼)
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (e.target === cancel) finish(no); else yes(); return; }
      if (e.key !== 'Tab') return;
      const F = [input, cancel, ok].filter(Boolean), i = F.indexOf(document.activeElement);
      if (e.shiftKey ? i <= 0 : i === F.length - 1 || i < 0) { e.preventDefault(); F[e.shiftKey ? F.length - 1 : 0].focus(); }
    });
    d.addEventListener('cancel', e => { e.preventDefault(); finish(no); });   // Esc
    d.addEventListener('close', () => finish(no));
    document.body.append(d);
    d.showModal();
    if (input) { input.focus(); input.select(); } else (danger ? cancel : ok).focus();
  });
  const r = APPDQ.then(open);
  APPDQ = r.catch(() => {});
  return r;
}
function appAlert(text, o) { return appDialog('alert', text, null, o); }
function appConfirm(text, o) { return appDialog('confirm', text, null, o); }
function appPrompt(text, value, o) { return appDialog('prompt', text, value, o); }

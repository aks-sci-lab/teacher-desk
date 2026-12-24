// AI 가 계속 실패할 때 화면에 한 줄 (2026-12-24, 까닭은 서버 desk/aihealth.py 가 정함)
// - 아래 상태 줄에 까닭과 'AI 설정 열기' 가 풀릴 때까지 남고(누르면 설정), 알림은 같은 까닭으로 한 번만 뜸.
import { toast } from './ui.js';
import { showView } from './shell.js';
import { openSettings } from './lazyviews.js';

const SEEN = 'desk.aiAlertSeen';
const open = () => { showView('settings'); openSettings('ai'); };
let seen = '';
try { seen = localStorage.getItem(SEEN) || ''; } catch { /* 저장이 막혀 있으면 이 창에서만 기억 */ }

export function setupAiAlert(statusItem) { statusItem('ai-alert', { title: '누르면 AI 설정을 엽니다', onclick: open }); }

export function showAiAlert(alert, setStatus) {
    setStatus('ai-alert', alert ? `! ${alert.text} · AI 설정 열기` : '');
    if (!alert || alert.id === seen || document.hidden) return;   // 창을 안 보고 있으면 돌아왔을 때
    seen = alert.id;
    try { localStorage.setItem(SEEN, seen); } catch { /* 위와 같음 */ }
    toast(`AI 가 답하지 못하고 있어요. ${alert.text}`, 'info', 15000, { action: { label: 'AI 설정 열기', onClick: open } });
}

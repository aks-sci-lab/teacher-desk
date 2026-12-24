// 차시 슬라이드 발표 화면: 전체 화면으로 덮고 player.js 로 넘김. Esc·[끝]·전체 화면 풀기 = 끝.
import { player } from './player.js';
import { SHEET_CSS, PLAY_CSS } from './theme.js';

// 앱 모양이 안 섞이는 칸(그늘 칸). 글·색이 바깥에서 물려받는 것도 끊음
export function isolated(node, css) {
    const root = node.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `:host { all: initial; display: block; }${css}`;
    root.append(style);
    return root;
}

// sheets: 새로 그린 장들. onEnd(마지막에 보던 장 번호)
export function present(sheets, { at = 0, onEnd = null } = {}) {
    const cover = document.createElement('div');
    cover.className = 'sl-present';
    const stage = document.createElement('div');
    stage.className = 'stage';
    stage.append(...sheets);
    isolated(cover, SHEET_CSS + PLAY_CSS).append(stage);
    document.body.append(cover);
    let done = false, wasFull = false;
    const quit = () => {
        if (done) return;
        done = true;
        document.removeEventListener('fullscreenchange', onFull);
        const last = play.at();
        play.stop();
        cover.remove();
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        onEnd?.(last);
    };
    const onFull = () => { if (document.fullscreenElement) wasFull = true; else if (wasFull) quit(); };
    document.addEventListener('fullscreenchange', onFull);
    const play = player(stage, { quit, at });
    cover.requestFullscreen?.().catch(() => {});   // 전체 화면이 막혀도 창 안에 꽉 차게 보임
    return { quit };
}

// 찾기에서 고른 내 할 일을 브리핑의 그 줄로 (12-28 받은 자료·메신저 점검 S2)
import { toast } from '../ui.js';
import { openToday } from './today.js';

const WAIT = 3000;   // 브리핑을 새로 받아 그리는 동안 기다림

export function showTodo(t) {
    openToday();
    const until = Date.now() + WAIT;
    const look = () => {
        const li = document.querySelector(`#main [data-todo="${t.id}"]`);
        if (li) {
            li.scrollIntoView({ block: 'center' });
            li.classList.add('found');
            setTimeout(() => li.classList.remove('found'), 2500);
        } else if (Date.now() < until) setTimeout(look, 100);
        else toast(t.done ? `끝낸 할 일이에요: ${t.text}` : `브리핑에 할 일 칸이 없어요: ${t.text}`, 'info', 6000);
    };
    setTimeout(look, 100);
}

// 일정·할 일을 번호만으로 고치거나 지우지 않게 (12-28): 맨 끝 줄을 지우면 새로 넣은 줄이 그 번호를 이어받아,
// 늦게 누른 [되돌리기]·[고치기]가 남의 일정을 지웠음. 화면이 알던 모습을 함께 보내면 다를 때 서버가 그대로 둠(409).
export const eventUrl = e => `/api/events/${e.id}?date=${e.date}&text=${encodeURIComponent(e.text || '')}`;   // 지울 때
export const eventFrom = e => ({ date: e.date, text: e.text });                                              // 고칠 때 from 칸
export const todoUrl = t => `/api/todos/${t.id}${t.created_at ? `?made=${encodeURIComponent(t.created_at)}` : ''}`;   // 만든 때가 같은 할 일만

// 여러 화면이 함께 쓰는 상태 (설정·학생 명단·서버 상태)
import { api } from './api.js';
import { emit } from './shell.js';

export const store = {
    state: null,      // /api/state
    settings: {},
    students: [],
};

export async function loadState() {
    const s = await api.get('/api/state');
    store.state = s;
    store.settings = s.settings;
    emit('state', s);
    return s;
}

export async function loadStudents() {
    store.students = await api.get('/api/students');
    emit('students', store.students);
    return store.students;
}

// 파일 정리 F4 (선생님 2026-12-08 "업무 폴더도 사용을 할지 말지 선택하게 하고 자료 정리 기능도 켜고 끌수 있게"):
// ⚙ 설정 › 📂 업무 폴더의 큰 스위치 둘. 서버도 같은 기준(desk/config.py folder_on·tidy_on)으로 멈춤.
export const folderUse = () => store.settings?.folder_use !== false;                 // ① 업무 폴더 쓰기 (폴더를 아직 안 골랐어도 켜짐)
export const folderOn = () => folderUse() && !!store.settings?.folderdoc_folder;      // ① 켜짐 + 폴더를 고름
export const tidyOn = () => folderOn() && !!store.settings?.tidy_use;                // ② 자료 정리

export async function saveSettings(change) {
    const r = await api.put('/api/settings', change);
    store.settings = r.settings;
    emit('settings', r.settings);
    return r.settings;
}

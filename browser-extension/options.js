import { loadSettings, checkBase, ping } from './capture.js';

const $ = id => document.getElementById(id);
const say = (text, cls) => { $('msg').textContent = text; $('msg').className = cls || ''; };

loadSettings().then(s => {
    $('base').value = s.base;
    // 앱 폴더에서 로드했으면 키는 데스크가 넣어 둔 파일에서 저절로(칸은 비워 둠 — 비워 두면 계속 파일을 따름)
    $('key').value = s.autoLinked ? '' : s.key;
    if (s.autoLinked) $('key').placeholder = '자동 연결됨 (업무 데스크가 넣어 둔 키 사용)';
    $('mode').value = s.mode;
    $('skipTop').checked = s.skipTop;
    $('inputs').checked = s.inputs;
    $('preview').checked = s.preview;
    $('exclude').value = s.exclude;
});

$('save').onclick = async () => {
    try {
        const base = checkBase($('base').value.trim());
        await chrome.storage.local.set({
            base, key: $('key').value.trim(), mode: $('mode').value,
            skipTop: $('skipTop').checked, inputs: $('inputs').checked, preview: $('preview').checked,
            exclude: $('exclude').value,
        });
        const r = await ping();
        say(`저장했습니다. 연결됨 (업무 데스크 ${r.version}). 에듀파인 화면에서 Alt+Shift+S 를 눌러 보세요.`, 'ok');
    } catch (e) {
        say(e.message, 'bad');
    }
};

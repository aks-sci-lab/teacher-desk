// 수업 진도표 R2: 구글 드라이브 고르기 작은 창 (desk/lessondrive.py). 업무 데스크 도우미(127.0.0.1)가 줌.
// 구글 토큰은 이 창 메모리에만(저장 안 함). 고른 파일 이름·주소만 도우미에 보냄.
(function () {
    'use strict';
    const cfg = JSON.parse(document.body.dataset.pick || '{}');
    const qs = new URLSearchParams(location.search);
    const course = Number(qs.get('course'));
    const step = qs.get('step') ? Number(qs.get('step')) : null;
    const $ = id => document.getElementById(id);
    const say = (t, cls = '') => { $('msg').textContent = t; $('msg').className = cls; };
    let token = null;
    let tokenClient = null;

    if (step) $('what').textContent = '고른 파일은 그 차시 자료로 바로 붙어요. ' + $('what').textContent;
    $('close').onclick = () => window.close();
    if (!cfg.client_id || !cfg.api_key) {
        $('go').disabled = true;
        say('드라이브 연결 준비가 아직 안 됐어요. 구글 프로젝트의 로그인 열쇠를 넣으면 쓸 수 있어요.', 'err');
        return;
    }
    if (!course) { $('go').disabled = true; say('과목을 모르겠어요. 진도표에서 다시 열어 주세요.', 'err'); return; }

    const load = src => new Promise((ok, bad) => {
        const s = document.createElement('script');
        s.src = src; s.async = true; s.onload = ok; s.onerror = () => bad(new Error('구글 주소에 연결하지 못했어요. 인터넷·학교망을 확인하세요.'));
        document.head.append(s);
    });
    const ready = Promise.all([load('https://accounts.google.com/gsi/client'), load('https://apis.google.com/js/api.js')])
        .then(() => new Promise(ok => window.gapi.load('picker', ok)));

    async function send(files) {
        const r = await fetch('/api/lessons/courses/' + course + '/picked', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Token': cfg.token },
            body: JSON.stringify({ files, step }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || '업무 데스크에 넣지 못했어요');
        return j.added || 0;
    }

    function showPicker() {
        const G = window.google.picker;
        const view = new G.DocsView(G.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false).setMode(G.DocsViewMode.LIST);
        new G.PickerBuilder()
            .addView(view)
            .enableFeature(G.Feature.MULTISELECT_ENABLED)
            .setOAuthToken(token).setDeveloperKey(cfg.api_key).setAppId(cfg.app_id)
            .setLocale('ko').setTitle('수업 자료 고르기 (여러 개 가능)')
            .setCallback(async data => {
                if (data.action === G.Action.CANCEL) return say('고르기를 그만두었어요.', 'muted');
                if (data.action !== G.Action.PICKED) return;
                const files = (data.docs || []).map(d => ({ title: d.name || '', url: d.url || '' })).filter(f => /^https:\/\//.test(f.url));
                try {
                    const n = await send(files);
                    say(`${n}개를 ${step ? '그 차시에 붙였어요' : "진도표 '고른 자료' 칸에 넣었어요. 차시 줄로 끌어 놓으세요"}. 이 창은 곧 닫혀요.`, 'ok');
                    setTimeout(() => window.close(), 1500);
                } catch (e) { say(e.message, 'err'); }
            })
            .build().setVisible(true);
    }

    $('go').onclick = async () => {
        $('go').disabled = true;
        try {
            await ready;
            if (token) return showPicker();
            if (!tokenClient) {
                tokenClient = window.google.accounts.oauth2.initTokenClient({
                    client_id: cfg.client_id, scope: cfg.scope,
                    callback: r => {
                        if (r.error) return say('구글 로그인을 마치지 못했어요: ' + r.error, 'err');
                        token = r.access_token;   // 1시간, 이 창에만
                        showPicker();
                    } });
            }
            tokenClient.requestAccessToken({ prompt: '' });
        } catch (e) { say(e.message, 'err'); }
        finally { $('go').disabled = false; }
    };
})();

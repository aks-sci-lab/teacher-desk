// 저절로 정하는 설정 칸 (2026-12-25 '설정 네 칸' 다음): 선생님이 고르지 않아도 되는 칸과 그 저절로 값.
// - 값이 여기 적힌 것과 같으면 설정 창에 안 보임. 다르게 쓰던 선생님은 그 값을 그대로 쓰고, 창에 그 칸만 남아 [저절로]로 돌릴 수 있음
// - 개발자 모드에서는 모두 보임 (setfields.js autoFields)
// 값은 desk/config.py DEFAULTS 와 같아야 함 (tests/test_setauto.py 가 확인). 화면 부품 없이 자료만 둠.
export const AUTO = {
    watch_enabled: true,
    collect_times: ['09:00', '12:00', '15:00'],
    cool_power_skip_off_days: true,
    coolmessenger_folder: '',
    tidy_recent_links: true,
    fileorg_weekly: true,
    ai_auto_class_only: 'auto',
    ai_base: 'http://127.0.0.1:1234/v1',
    gcal_push_types: ['manual', 'deadline', 'school'],
    gdrive_pc_name: '',
    pass_page_url: 'https://aks-sci-lab.github.io/teacher-desk/',
    app_window: true,
    ui_web: true,
    usage_log: true,
};

// 이 PC 의 AI(LM Studio)가 일하는 설정인지: 쓰는 AI 이거나, 보내기 전에 한 번 더 가리기
export const localWorks = s => s.ai_work_provider === 'local' || !!s.ai_local_guard;

// 자동 요약을 수업 시간에만 하는지 (desk/aiclass.py class_only 와 같은 셈)
export const classOnly = s => (s.ai_auto_class_only === 'auto' ? localWorks(s) : !!s.ai_auto_class_only);

// 저절로 정한 값과 다르게 쓰고 있는지
export function kept(s, key) {
    if (key === 'ai_auto_class_only') return s[key] !== undefined && classOnly(s) !== localWorks(s);   // 예전에 저장된 켬·끔이어도 하는 일이 같으면 안 물음
    const now = s[key] ?? AUTO[key];
    return JSON.stringify(now) !== JSON.stringify(AUTO[key]);
}

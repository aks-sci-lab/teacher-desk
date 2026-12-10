"""뼈대 S2b: desk/server.py 의 공개 이름(밑줄 없는 이름)이 그대로 있는지.

desk/api/*.py 는 `from ..server import *` 로 server 의 공개 이름을 다 받아 씀 → HTTP 처리를 다른 파일로 옮기다
하나라도 빠지면 그 API 파일이 학교 PC 에서 켜질 때 깨짐(시험에 안 걸린 길이면 늦게 알게 됨).
목록은 S2b 직전 main(0.6.239)의 184개. 새 이름은 더하지 않아도 되고, 일부러 없앨 때만 여기서도 지움.
"""
import unittest

from desk import server

NAMES = """
    APP_DIR ApiError App BaseHTTPRequestHandler CAPTURE CATEGORIES CLIENT_KINDS CLOUD_OPEN CLOUD_OPEN_PATHS CSP
    CURRICULUM_CSP DATE_RE ITEM_LIST_SQL MAX_BODY PASS_DIR PICK_PURPOSES P_DOC_HEAD_LINE P_PHONE P_ROSTER_PHONE
    Path QUIET_PATHS RAW_KEY RAW_MAX RAW_PATHS ROUTES SLOW_GET_MS SOURCES TIME_RE ThreadingHTTPServer VERSION
    WEB_DIR WEB_IMAGE_MAX absence add_text_item ai aiclass analyze_text api applog apply_update attcheck base64
    bell binascii body_preview calllog capture_api capture_mod capture_state check_date check_time classhome
    classrecords classroom classvote clean_phone cliconnect cloud_action cloud_block_message cloud_get cloudcrypt
    cloudsync cool_me coolmsg create_item date datetime delete_item delete_items desk_csp diagnose evalcloud
    examgate extlink extract fetch_web_image fileorg fileorg_moved folder_off_text folder_on folderdoc gcal gdrive
    get_capture get_cool get_cool_power get_diagnose get_item get_logs get_search get_state get_students get_ui
    get_usage_log holidays html_escape ipaddress is_cool_memo item_ai_summary item_file item_image
    item_original_pdf item_preview itemdone json list_items localai log_path make_handler mark_items_read
    mimetypes month_range need neis neis_fill_cancel neis_fill_delete_form neis_fill_request neis_fill_state
    neisfill next_slot now_str open_attach_folder open_item_file os parse_qs parse_roster parse_students picker
    post_client_log post_collect post_cool_check post_cool_power_test post_cool_power_today post_pick
    post_telegram preview printing providers pumui_mod put_settings put_students pypdf_ready queries re
    read_item_image register route schoolcal schoolshare secrets serve set_capture share_apply share_export
    share_parts share_preview share_status shutdown_app socket text_field threading tidy_on time timedelta
    timetable to_ics ui_bye ui_claim ui_handoff_put ui_handoff_take ui_id unquote update_apply update_check
    update_item update_state updater url2pathname urllib urlparse visits webhost weekplan window_mod
""".split()


class ServerNamesTests(unittest.TestCase):
    def test_public_names_kept(self):
        missing = [n for n in NAMES if not hasattr(server, n)]
        self.assertEqual(missing, [], "server.py 에서 빠진 공개 이름: api/*.py 의 `from ..server import *` 가 못 받음")


if __name__ == "__main__":
    unittest.main()

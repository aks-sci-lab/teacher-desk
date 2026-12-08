# 가짜 날짜(2026-12-04 금)로 앱 켜기: 화면 점검용
import sys, runpy, os
exec(open("/tmp/tdui/patchdate.py").read())
sys.argv = ["desk.py"] + sys.argv[1:]
sys.path.insert(0, "/home/user/teacher-desk")
os.chdir("/home/user/teacher-desk")
runpy.run_path("/home/user/teacher-desk/desk.py", run_name="__main__")

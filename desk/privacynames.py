"""외부 AI 로 보내기 전에 가릴 학생 이름·학번 찾기 (2026-12-14, 선생님 "학생 정보는 이름과 학번만 가려서 보내").

privacy.Masker.rules 가 부르는 한 곳. 담임 명단 이름 → [학생N] 은 예전 그대로(ai.mask_names)이고, 여기서 더 가리는 것:
1. 학번 → [학번N]: 다섯 자리 학번(학년 + 반 두 자리 + 번호 두 자리, 예 10315)·명단에 적힌 학번·'3반 15번' 의 번호.
2. 이 PC 가 아는 다른 명단의 이름 → [이름N]: 수행평가 자리표(eval_seat)·채점 앱에 올린 학년 명렬과 채점 자료(exam_kv)·
   교육과정 명렬(curriculum-backups).
   담임을 맡지 않아 '우리 반 명단'이 비어 있어도 수업 반 학생 이름을 가리려는 것. '김 가온' 처럼 띄어 써도,
   '가온이가'·'가온 결석'·'가온(1번)' 처럼 성 없이 써도 가림. '노을'·'지원' 처럼 낱말과 같은 이름은 옆에 학생 말이 있을 때만(find_given).
3. 어느 명단에도 없는 학생은 글 모양으로: 학번·번호 바로 앞뒤, '3반'·'1-3' 바로 뒤, '이름:'·'성명:' 뒤, '○○○ 학생·군·양' 앞의 이름.
   번호 옆에 이름이 다섯 줄 넘게 이어지는 명단도(번호가 '1.0' 이어도). 한 번 찾은 이름은 그 글 전체에서 가림.

교과 글(2026-12-24): '그림 1-3 전기장'·단원 번호·낱말 번호 목록·'31536 s' 는 그대로 보냄. 이런 애매한 자리에서만 이름다운 글자인지
(looks_given) 한 번 더 보고, 이름다우면 가림. 'A·C' 단위는 '=' 뒤에서만(성적 등급과 같아서).

못 잡는 것(설정 화면·DESIGN 에 그대로 적음): 명단에 없는 학생을 아무 표시 없이 이름만 쓴 글, 두 글자 이름(명단에 있어도
글 모양으로만 — '정원'·'지원' 같은 낱말과 겹쳐서), 한글이 아닌 이름. 그런 글까지 잡으려면 '로컬 LLM 거치기'.
잘못 가린 낱말(예: 사람 이름이 아닌데 '○○○ 학생' 모양)은 답에서 원래 글자로 그대로 돌아오므로, 헷갈리면 가리는 쪽으로.
자리표 짝(원래 글자)은 Masker 가 메모리에만 들고, 명단은 이 PC 의 desk.db·data 폴더에서만 읽음(쓰지 않음).
"""

import gzip
import json
import re
import sqlite3

SURNAMES = frozenset("김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염"
                     "여추도소석선설마길연위표명기반라왕금옥육인맹제모탁국어은편용예경봉사부")
SURNAMES2 = frozenset(("남궁", "황보", "제갈", "선우", "서문", "독고", "사공"))
# 흔한 말의 첫 글자이기도 한 성씨. 이름 자리가 분명한 곳(번호·학번·'3반'·'이름:'·'학생')에서 세 글자이고 이름다운 글자일 때만 이름으로 봄
SURNAMES_RARE = frozenset("나피좌감견계당동두리림범복빈상시승온옹음창초태판팽평포필형호화")
RARE_COMMON = frozenset("나피좌림")   # 그 가운데 낱말과 덜 겹치는 성: 아래 RARE_END 로 끝나도('나성은'·'나은서') 이름으로 봄
RARE_END = "로라다지기해한하용별인일나식보안성소명"   # 낱말 뒤에 흔한 끝 글자('단계로'·'평가서') — 드문 성은 이걸로 끝나면 이름으로 안 봄
RARE_WORDS = frozenset("나라 나무 나이 나비 나눔 나물 나중 나열 나선 피해 피부 피로 피고 피구 피자 피난 좌석 좌우 좌표".split())
RARE_VERBS = frozenset("나가 나오 나누 나아 나와 나란 피하 피우".split())   # '나오지'·'나누기'·'나란한'
RARE_NOT = frozenset("동아리 화요일 평가서 동의서 상위권 하위권 초기화 동기화 호환성 필요성 빈자리 초소형 나온다 나간다 나눈다 상중하 온라인 초승달 초마다 창마다 판마다 갈무리 시나리".split())
TOKEN_WORDS = frozenset(("학생", "이름", "학번", "전화", "주민번호", "이메일", "개인정보"))
# 성씨 글자로 시작하지만 이름이 아닌 낱말 — 학번 옆·'○○○ 학생' 자리에 자주 오는 것. 두 글자 낱말에 토씨·뒷가지가 붙은
# 세 글자('조퇴는'·'기준이'·'안내문')도 이름으로 안 봄(_word_plus). '이하늘'·'백지영'·'정상훈' 처럼 이름인 것은 그대로 봄
NOT_NAMES = frozenset("""
조퇴 지각 인정 기타 이름 성명 이상 이하 이후 이전 이외 이번 현재 현장 현황 오늘 오전 오후 전체 전원 전교 전입 전출 전학 전화
모두 모든 모범 모집 모임 우리 우수 우편 소속 소개 소감 소수 주소 주의 주간 주둔 연락 연기 연장 연합 신청 신입 신규 제출 제외
제공 문의 문서 여부 여러 유무 유예 유급 유학 변경 변동 선생 선택 선발 선도 어머니 어느 어떤 어제 한명 한국 한부모 고사 고등
성적 석차 석식 기록 기간 기한 기준 기숙 명단 명렬 명시 반장 반드시 반영 부반장 부모 부탁 임원 위원 위치 위의 위와 장학 장애
추천 추가 추후 표창 표시 공문 공결 공가 안내 안녕 양식 서류 서식 정정 정리 정부 조회 방과후 방학 진급 진학 진로 진압 지도
지원 지급 지참 구분 구성 구역 민원 문항 문제 문단 문장 채점 원본 원래 원정 천재 함께 염려 여기 도움 도착 설문 설명 마감 길이 금일 금주 금액
옥상 육성 육해공 인원 인증 인도 국어 은행 편성 편입 용도 예정 예시 예외 예비 봉사 경우 경고 사유 사항 사진 사번 남녀 남은
나머지 상당수 태평 이번주 우리반 정상 정답 오답 오류 서명 서술 주관 선다 유효 기권 공란 백지 전부 부분 반복 도서 정보 진도
방송 문학 한문 고전 경제 정치 지리 윤리 국사 도덕 기술 공통 지구 연극 심화 기본 고급 공업 공학 전공 전문 인문 자연 예술 육상
하늘색 조용한 성실한 정직한 유능한 신중한 소중한 진지한 유명한 연약한 민감한 예민한 차분한 강인한 심각한 위험한 주요한 우울한 유사한
이유로 유일한 선량한 온순한 원만한 명랑한 성공한 여러분 모범적 소극적 주도적 자주적 이기적 어려운 고마운 반가운
""".split())
# 성씨 글자로 시작하는 교과 낱말. NOT_NAMES 와 달리 '1-3' 뒤와 '이름보다 낱말이 많은 번호 목록' 에서만 씀(명단 알아보기는 그대로)
SUBJECT = frozenset("전기장 자기장 전자기 전동기 유전자 부도체 방정식 이차원 주기율 주인공 서술자 배경 이온 성운 우상향 기본권 민주주".split())
# 이름에 흔히 쓰는 글자(성 다음 글자 / 끝 글자). 교과 글에도 나오는 자리(번호 목록·'그림 1-3' 뒤)에서 이름과 낱말을 가르는 데만 씀.
# 넉넉히 넣음: 낱말이 이름으로 잡히는 것보다 이름을 놓치는 것이 나쁨
GIVEN_FIRST = frozenset("가강건겸경계고공광교구국규균근금기길나남노누다단달대덕도동두라란래량려련로루류륜름리린마만명모무문미민바범별병보본봄봉빈빛"
                        "사산상새샘서석선설섭성세소솔송수숙순슬승시신아안애양여연열영예오온완요용우욱운웅원월위유윤율은을의이익인일임자재"
                        "정제조종주준중지진차찬창채천철청초춘충치태택하학한해향혁현형혜호홍화환효후훈휘흥희")
GIVEN_LAST = frozenset("가강건결겸경관광교국권규균근금기길나남늘다단달담덕도동두라람란랑래련령로록루룬름롬리린림마명모미민바범별병복봄봉비빈빛"
                       "산상새샘서석선설섭성세소솔솜송수숙순슬승식신아안애언연열엽영예오옥온완용우욱운웅원월유윤율은을이익인일임재"
                       "정제조종주준중지진찬창채천철춘탁태택하학한해향혁현형혜호홍화환후훈휘희")
GIVEN_ONE = frozenset("가건겸결경광규근단담란란린민별빈빛산샘석선설섭솔송슬승신연엽영온완용우욱운웅원윤율은익인일준진찬창채철탁택필한혁현형혜호홍환훈휘희")
# '1-3' 이 반이 아니라 그림·단원 번호임을 알리는 말(바로 앞). '좌석표 1-3' 처럼 다른 낱말에 붙은 것은 아님
P_FIG_LABEL = re.compile(r"(?<![가-힣])(?:그림|표|식|수식|사진|자료|단원|소단원|대단원|예제|문제|유제|연습|보기|실험|탐구|활동|부록|장|절|쪽)"
                         r"[ \t]?[(\[<]?[ \t]?$")
# 이름이면서 흔한 낱말 — 이름만 쓴 글에서는 '하늘이가'·'하늘아' 처럼 사람에게만 쓰는 모양일 때만 가림('하늘이 맑다' 는 그대로)
COMMON = frozenset("""
하늘 사랑 보람 지원 수정 정원 수영 지연 재원 인성 지성 기준 준수 영재 재현 시연 주연 조연 연주 미연 승리 유지 수지 지수 민주
하나 나라 유리 소리 보라 하루 미소 우리 누리 마루 미래 현재 지혜 은혜 예지 자유 평화 정의 진리 진실 성실 정직 현명 성공 수석
대성 동화 정수 상수 함수 성경 동경 경주 영주 진주 공주 미주 세종 태양 한결 대한 민국 우주 기쁨 믿음 소망 희망 이슬 가을 여름
겨울 노을 바다 한별 샛별 아름 나눔 다운 가람 슬기 영수 진영 선수 주장 미정 다정 단비 보배 소원 기원 수원 성원 동원 재정 인정
안정 선정 원석 소정 선진 승진 연수 명수 동수 우수 환영 선호 상호 시안 시원 현지 자연 우성 수준 인재 나은 동기
도형 보름 영상 은상 해주 이유 진화 정식 영화 대수 지은 연두 은하 우연 조은 자원 정기 이도 유일 강산 태도 지상 산하 영웅 신원 나비 유성
성은 새벽 기수 강수 수기 세기 이레 종일 지우 고은 새롬 초롱 주인 다온 기운 환희 노래 별이 봄이 여울 도담 단아 이든 이안 이나 하진
""".split())
# 그 가운데 학생 말(결석·상담·1번 …) 바로 앞에 낱말로는 잘 안 오는 것 — 옆에 그런 말이 있으면 사람. 나머지('지원 상담'·'하루 결석')는 헷갈려서 체크만 끔
NAMELY = frozenset("""
하늘 사랑 보람 지연 보라 누리 마루 예지 태양 한결 이슬 노을 바다 한별 샛별 가람 슬기 영수 진영 단비 원석 동수 보름 지은 은하 조은
지우 고은 새롬 초롱 다온 환희 여울 도담 단아 이든 이안 재현 시연 주연 수지 민주 미연 현지 우성 명수 승연
""".split())
NEVER_BARE = frozenset("우리 하루 하나 대한 민국 나라 현재 모두 인정 우수 이유 종일 이번 이상 이하 이후 이전 오늘 어제 전체 어머니 부모 선생".split())
_FAMILY = r"(?:어머니|어머님|아버지|아버님|엄마|아빠|할머니|할아버지|모친|부친|보호자)"
P_FAMILY = re.compile(rf"이?{_FAMILY}[가-힣]{{0,3}}")                # '노을어머니께'
P_FAMILY_NEXT = re.compile(rf"[ \t]{_FAMILY}")
_EVENT = r"(?:결석|병결|공결|무단|미인정|인정결|조퇴|지각|외출|병원|입원|보건실|상담|면담|통화|전화|전학|자퇴|휴학|복학|가정방문|벌점)"
# 건강·집안·위기 이야기에 쓰는 말. '자살 예방 교육'·'진단 평가'·'약 3명'·'장애인 편의' 처럼 업무 말인 것은 뺌
_CARE = (r"(?:자해|자살(?!\s*예방)|천식|알레르기|알러지|아토피|간질|뇌전증|당뇨|우울|불안(?!정)|공황|강박|틱\s*(?:증상|장애)|(?:지적|발달|정서|청각|시각|지체)\s*장애|"
         r"장애(?:가|\s*(?:등급|진단|판정))|약\s*(?:을\s*)?(?:먹|복용|처방)|복용|투약|수술|입원|골절|정신과|심리\s*치료|(?<!재)진단(?!\s*평가)|아프|아파|아픔|"
         r"형편|가난|기초\s*(?:생활\s*)?수급|한부모|이혼|별거|재혼|가정\s*(?:불화|폭력)|학대|방임|가출|부모님|사망|돌아가|장례|"
         r"따돌림|왕따|괴롭|싸움|싸웠|다툼|다퉜|갈등|욕설|흡연|담배|음주|절도|도벽|임신|울었|울음|힘들어|무기력|등교\s*거부)")
P_CARE = re.compile(_CARE)
P_EVENT_NEXT = re.compile(rf"[ \t]?[:(\-]?[ \t]?(?:(?:오늘|어제|내일|\d{{1,2}}[/.월][ \t]?\d{{1,2}}일?)[ \t]?)?(?:{_EVENT}|{_CARE})")
P_GLUED = re.compile(rf"이?(?:{_FAMILY}|{_EVENT}|네(?:집)?(?:는|가|도|의)?(?![가-힣]))")   # '민준어머니'·'민준상담기록'·'민준네 형편'
P_NO_NEXT = re.compile(r"[ \t]?[(\[]?\d{1,2}[ \t]?번(?!째|[ \t]?(?:문항|문제|보기|출구|실험))")
P_PUPIL_BEFORE = re.compile(r"(?:(?<!\d)\d{1,2}[ \t]?번[ \t.:)]{1,2}|(?<!\d)\d{1,2}[ \t]?반[ \t]"
                            r"|(?:결석|병결|조퇴|지각|외출|상담|통화|학생)(?:자|생)?[ \t]?[:：][ \t]?)$")
P_LISTED = re.compile(r"(?:이?랑|와|과|하고)?[ \t]?[,·、/&][ \t]?|(?:이?랑|와|과|하고)[ \t]")
# 학생이 아니라 선생님·학교·건물: '가온 선생님'·'가온 고등학교'
P_NOT_PUPIL = re.compile(r"[ \t]?\(?(?:선생|교사|부장|교감|교장|쌤|샘|담임|강사|위원|초등|중학교|고등학교|중[ \t]|고[ \t]|대학|학교|학원|유치원|도서관|센터|아파트|출판)")

P_NUM = re.compile(r"(?<!\d)(?<!\d[.,:/\-])\d{4,8}(?!\d)(?![.,:/\-]\d)")
P_ID5 = re.compile(r"[1-3](?:0[1-9]|1\d|20)(?:0[1-9]|[1-3]\d|4[0-5])")   # 학년 1~3, 반 01~20, 번호 01~45
P_UNIT = re.compile(r"(?:천|만|억)?(?:원|명|개|건|회|년|호|쪽|권|부|매|장|점|kg|km|cm|mm|ml|g|m|L|%)(?![가-힣A-Za-z])")
# 한 칸 띄어 쓴 단위('10325 kg'·'31536 s'). 표 칸('10315\tN')은 아님. A·C 는 성적 등급과 같아 '=' 뒤에 온 값일 때만(P_EQUALS),
# 사람 성과 같은 원·명·장·권·부는 띄어 쓰면 안 봄('10315 장 서윤')
_UNIT = (r"(?:[kMGmµμn]?(?:Hz|Pa|eV|[JNWVΩ])|(?:[kmcn]|µ|μ)?m|[km]?g|mg|[mk]?L|[mµμn]?s|kcal|cal|mol|rad|min|[mkµμ]A|[mµμn]C|K|℃|°C?|%)")
P_UNIT_SP = re.compile(rf" ?{_UNIT}(?![A-Za-z])| (?:개|건|회|년|쪽|점)(?![가-힣A-Za-z])")
P_UNIT_AC = re.compile(r" ?[AC](?![A-Za-z])")
P_EQUALS = re.compile(r"(?<!학번)(?<!학번 )(?<!번호)(?<!번호 )[=≈≒×] ?$")
P_CLASS_NO = re.compile(r"(?<!\d)(\d{1,2}[ \t]?반[ \t]{0,2})(\d{1,2}[ \t]?번)"      # '3반 2번 문항'·'15번째' 는 학생 번호가 아님
                        r"(?!째|[ \t]?(?:문항|문제|보기|선지|답안|질문|과제|모둠))")
P_AFTER_ID = re.compile(r"\[학번\d+\]\)?[ \t]{0,2}([가-힣]{2,8})")
# '3반 김가온'·'1-3 김가온'·'1-3-15 김가온' 처럼 반 표시 바로 뒤(세 글자 이름만 — '3반 정보'·'3반 지각' 같은 낱말과 겹쳐서)
P_AFTER_CLASS = re.compile(r"(?:(?<!\d)\d{1,2}[ \t]?반|(?<![\d\-])[1-3]-\d{1,2}(?:-\d{1,2})?(?![\d\-]))[ \t]{1,2}([가-힣]{3,8})")
P_AFTER_DASH = re.compile(r"(?<![\d\-])[1-3]-\d{1,2}(?:-\d{1,2})?(?![\d\-])[ \t]{1,2}([가-힣]{2,})")
P_BEFORE_ID = re.compile(r"(?<![가-힣])([가-힣]{2,4})[ \t]?\(?\[학번\d+\]")
# '이름:' 은 앞에 다른 낱말이 붙으면('파일 이름:'·'과목 이름:') 사람 이름 칸이 아님. '성명:'·'학생명:'·'학생 이름:' 은 늘 봄
P_LABEL = re.compile(r"(?:성[ \t]?명|학생[ \t]?명|학생[ \t]?이[ \t]?름|(?<![가-힣])(?<![가-힣] )이[ \t]?름)[ \t]*[:：][ \t]*"
                     r"((?:[가-힣][ \t]){2,3}[가-힣](?![가-힣])|[가-힣]{2,8})")
P_WORD = re.compile(r"(?<![가-힣\[])[가-힣]{2,12}")
P_TAIL = re.compile(r"(?:학생|군|양|님|씨)?(?:은|는|이|가|을|를|의|도|와|과|랑|이랑|에게|한테|께|만|이가|이는|이를|이도)?")
P_TITLE_END = re.compile(r"(?:학생|군|양)(?:은|는|이|가|을|를|의|도|와|과|에게|한테|께|만)?$")
P_TITLE_NEXT = re.compile(r"[ \t](?:학생|군|양)(?:은|는|이|가|을|를|의|도|와|과|에게|한테|께|만)?(?![가-힣])")
# 명단에 없는 이름을 찾을 때는 띄어 쓴 '양' 은 안 봄('주어진 양'·'반응한 양' 같은 글이 이름으로 잡혀서)
P_TITLE_NEXT_NEW = re.compile(r"[ \t](?:학생|군)(?:은|는|이|가|을|를|의|도|와|과|에게|한테|께|만)?(?![가-힣])")
P_ID_END = re.compile(r"\[학번\d+\]\)?[ \t]{0,2}$")
P_SP_ALL = re.compile(r"(?<![가-힣])([가-힣])[ \t]([가-힣])[ \t]([가-힣])(?:[ \t]([가-힣]))?(?![가-힣])")
P_SP_SUR = re.compile(r"(?<![가-힣])([가-힣])[ \t]([가-힣]{2,8})")
P_G_SURE = re.compile(r"이(?:가|는|를|도|의|와|랑|한테|에게|네|만|야)|아")   # 받침 있는 이름: '가온이가'·'가온아'
P_G_CLOSED = re.compile(r"이|은|을|과|도|의|만|이랑|한테|에게")
P_G_OPEN = re.compile(r"가|는|를|와|도|의|만|랑|한테|에게|야")
P_NOT_LAST = "생자반부팀교과회님함음됨임는된될할던적런든른쁜픈"   # 이름 끝 글자로는 거의 안 쓰는 것('모르는 학생'·'선발된 학생')
P_SUFFIX = "의도로에만함임됨등시서표문증실비물장인한할된사관학책점가계제률란형식일지"   # 낱말 뒤에 붙는 한 글자(토씨·뒷가지)
P_LABEL_SEAT = re.compile(r"\s*(\d{1,8})\s+(\S.*)")


class Known:
    """이 PC 가 아는 명단(담임 명단 밖): names = 세 글자 이상 이름, ids = 네 자리 이상 학번, counts = 곳마다 이름 수(화면용)."""

    def __init__(self, names=(), ids=(), counts=None):
        self.names = frozenset(n for n in names if len(n) >= 3)
        self.ids = frozenset(i for i in ids if len(i) >= 4)
        self.counts = dict(counts or {})


EMPTY = Known()
_CUR_CACHE = {}   # 교육과정 백업 파일 경로 → (크기·고친 시각, 이름들)


def _name(v):
    v = re.sub(r"\s+", "", v) if isinstance(v, str) else ""
    return v if re.fullmatch(r"[가-힣]{2,5}", v) and v not in TOKEN_WORDS else ""


def _sid(v):
    v = str(v).strip() if isinstance(v, (str, int)) and not isinstance(v, bool) else ""
    return v if re.fullmatch(r"\d{4,8}", v) else ""


def _from_seats(db, config):
    names, ids = set(), set()
    for r in db.query("SELECT DISTINCT label FROM eval_seat WHERE label IS NOT NULL AND label != ''"):
        m = P_LABEL_SEAT.match(r["label"])
        names.add(_name(m.group(2) if m else r["label"]))
        if m:
            ids.add(_sid(m.group(1)))
    return names, ids


def _exam_rows(v):
    """채점 앱 자료 하나에서 학생 줄들: 앱 전체 명렬(ROSTER, 목록)·평가 안 옛 명렬(roster)·답안 쪽마다 맞춘 학생(pages[].stu)."""
    if isinstance(v, list):
        return v
    if not isinstance(v, dict):
        return []
    pages, old = v.get("pages"), v.get("roster")
    return ([p.get("stu") for p in pages if isinstance(p, dict)] if isinstance(pages, list) else []) + (
        old if isinstance(old, list) else [])


def _from_exam_kv(db):
    """채점 앱에 올린 학년 명렬과 채점 자료(학번·이름). 자료가 커서 바뀐 때만 다시 읽고 db 에 붙여 둠."""
    where = ("FROM exam_kv WHERE store = 'k' AND kind = 'json' AND "
             "((dbn = 'essay-grader' AND key IN ('S', 'ROSTER')) OR (dbn = 'essay-grader-ws' AND key LIKE 'S:%'))")
    row = db.one("SELECT COUNT(*) AS n, COALESCE(MAX(updated_at), '') AS at, COALESCE(SUM(size), 0) AS size " + where)
    sig = (row["n"], row["at"], row["size"])
    kept = getattr(db, "_privacy_exam", None)
    if kept and kept[0] == sig:
        return kept[1], kept[2]
    names, ids = set(), set()
    for r in db.query("SELECT value " + where):
        try:
            rows = _exam_rows(json.loads(r["value"] or "{}"))
        except ValueError:
            continue
        for stu in rows:
            if isinstance(stu, dict):
                names.add(_name(stu.get("name")))
                ids.add(_sid(stu.get("id")))
    db._privacy_exam = (sig, names, ids)
    return names, ids


def _from_exam(db, config):
    """채점 자료와 지금 명렬 + 지난 학년도·바꾸기 전 전체 명렬(roster_past)의 이름·학번."""
    got = _from_exam_kv(db)
    names, ids = set(got[0]), set(got[1])
    for r in db.query("SELECT data FROM roster_past"):
        for stu in json.loads(r["data"]):
            names.add(_name(stu.get("name")))
            ids.add(_sid(stu.get("id")))
    return names, ids


def _from_curriculum(db, config):
    """교육과정 창이 PC 에 남긴 작업 자료(수강신청 명렬 등)의 학생 이름. 학년이 내년 기준일 수 있어 학번은 안 만듦."""
    if config is None:
        return set(), set()
    from . import curbackup
    data_dir = config.data_dir
    name = curbackup.current(data_dir).get("name")
    if not name:
        return set(), set()
    path = curbackup.folder(data_dir) / name
    st = path.stat()
    sig, kept = (st.st_size, st.st_mtime_ns), _CUR_CACHE.get(str(path))
    if kept and kept[0] == sig:
        return kept[1], set()
    data = json.loads(gzip.decompress(path.read_bytes()).decode("utf-8"))
    names, todo = set(), [data.get("workspace") if isinstance(data, dict) else None]
    while todo:
        v = todo.pop()
        if isinstance(v, dict):
            if "name" in v and "classroom" in v and "number" in v:   # 학생 줄 {classroom, number, name} — 과목·교실 줄은 아님
                names.add(_name(v.get("name")))
            todo.extend(x for x in v.values() if isinstance(x, (dict, list)))
        elif isinstance(v, list):
            todo.extend(x for x in v if isinstance(x, (dict, list)))
    _CUR_CACHE.clear()
    _CUR_CACHE[str(path)] = (sig, names)
    return names, set()


def known(db, config=None):
    """담임 명단 밖에서 이 PC 가 아는 학생 → Known. 못 읽는 곳은 건너뜀(가리기 때문에 AI 가 멈추면 안 됨)."""
    names, ids, counts = set(), set(), {}
    if db is None:
        return EMPTY
    for key, read in (("seat", _from_seats), ("exam", _from_exam), ("cur", _from_curriculum)):
        try:
            n, i = read(db, config)
        except (sqlite3.Error, OSError, EOFError, ValueError, TypeError, AttributeError, KeyError):
            n, i = set(), set()
        n.discard("")
        i.discard("")
        counts[key] = len(n)
        names |= n
        ids |= i
    return Known(names, ids, counts)


def counts(db, config=None):
    """설정 화면용: 가릴 수 있는 학생 이름 수 {home: 담임 명단, seat: 수행평가 자리표, exam: 채점 자료, cur: 교육과정, total}."""
    k = known(db, config)
    home = {s["name"] for s in db.students()}
    return {"home": len(home), **k.counts, "total": len(home | k.names)}


def _word_plus(c):
    """'조퇴는'·'기준이'·'안내문' 처럼 이름이 아닌 두 글자 낱말 + 토씨·뒷가지 한 글자인가.
    받침에 맞는 토씨만 봄: '이상은' 은 낱말로, '이하은'(받침 없는 말 뒤엔 '는')은 이름으로."""
    if len(c) != 3 or c[:2] not in NOT_NAMES:
        return False
    closed = (ord(c[1]) - 0xAC00) % 28
    return c[2] in P_SUFFIX or c[2] in ("은이을과" if closed else "는를와")


def _looks_name(c, two_ok):
    """성씨로 시작하는 2~4자이고 흔한 낱말이 아니면 이름으로 봄. 네 글자는 두 글자 성(남궁·황보…)일 때만."""
    if c in NOT_NAMES or c[:3] in NOT_NAMES or _word_plus(c) or c in TOKEN_WORDS or c[-1] in P_NOT_LAST:
        return False
    if len(c) == 3:
        return c[0] in SURNAMES
    if len(c) == 4:
        return c[:2] in SURNAMES2
    return len(c) == 2 and two_ok and c[0] in SURNAMES


def looks_given(name):
    """성 다음 글자들이 이름에 흔한 글자인가 — '박서준'·'최솔' 은 참, '전기장'·'전류' 는 거짓. _looks_name 을 지난 낱말에만 물음."""
    if name[:2] in SURNAMES2 and name[2:] in GIVEN_ONE:   # '남궁솔'
        return True
    g = name[2:] if len(name) > 3 else name[1:]
    return g in GIVEN_ONE if len(g) == 1 else g[:1] in GIVEN_FIRST and g[-1:] in GIVEN_LAST


def _rare_name(c):
    """'나하영'·'피서윤' 처럼 흔한 말과 겹치는 성씨의 세 글자 이름인가. 이름 자리가 분명한 곳에서만 부름."""
    if len(c) != 3 or c[0] not in SURNAMES_RARE or not looks_given(c) or c in RARE_NOT or c in NOT_NAMES or c in SUBJECT:
        return False
    if c[-1] in P_NOT_LAST or (c[:2] in RARE_VERBS and c[2] in "가지기나진서도라한히은는"):
        return False
    if c[0] not in RARE_COMMON and c[-1] in RARE_END:
        return False
    closed = bool((ord(c[1]) - 0xAC00) % 28)
    josa = c[2] in ("은이과을도만의" if closed else "가는를와로도만의")   # '나라가'·'시연은' 은 낱말 + 토씨
    return not (josa and (c[:2] in RARE_WORDS or c[0] not in RARE_COMMON))


def _is_quantity(text, start, end):
    """text[start:end] 의 다섯 자리 숫자가 학번이 아니라 단위가 붙은 값인가."""
    if P_UNIT.match(text, end) or P_UNIT_SP.match(text, end):
        return True
    return bool(P_UNIT_AC.match(text, end) and P_EQUALS.search(text, max(0, start - 6), start))


def _split(run, two_ok, rare=False):
    """'김가온은'·'김가온학생이' 같은 한글 덩어리의 앞머리 이름. 없으면 ''. rare: 이름 자리가 분명해 '나'씨 등도 봄."""
    for k in (3, 4, 2):
        if len(run) >= k and P_TAIL.fullmatch(run[k:]) and _looks_name(run[:k], two_ok):
            return run[:k]
    if rare and P_TAIL.fullmatch(run[3:]) and _rare_name(run[:3]):
        return run[:3]
    return ""


def _given(name):
    """성을 뺀 이름('김가온' → '가온'). 두 글자 이름은 ''."""
    if len(name) == 3:
        return name[1:]
    if len(name) >= 4:
        return name[2:] if name[:2] in SURNAMES2 else name[1:]
    return ""


def _mask_ids(text, masker, ids):
    def num(m):
        v = m.group(0)
        if v in ids or (P_ID5.fullmatch(v) and not _is_quantity(text, m.start(), m.end())):   # '10315원'·'10325 kg' 은 학번이 아님
            return masker._token("학번", v)
        return v
    out = P_NUM.sub(num, text)
    return P_CLASS_NO.sub(lambda m: m.group(1) + masker._token("학번", m.group(2)), out)


def _is_sections(text):
    """'1-2-1 민주주의 / 1-2-2 시장경제 …' 처럼 '1-3' 모양이 반이 아니라 단원 번호로 쓰인 글인가 — 셋 이상이고 뒤에 이름이 드물 때."""
    after = [m.group(1) for m in P_AFTER_DASH.finditer(text)]
    named = sum(1 for w in after if looks_given(_split(w, True) or "-"))
    return len(after) >= 3 and named < 0.4 * len(after)


def _detect(text):
    """명단에 없어도 글 모양으로 이름인 것: 학번 앞뒤, '3반'·'1-3' 뒤, '이름:' 뒤, '○○○ 학생·군·양' 앞."""
    found = set()
    for m in P_AFTER_ID.finditer(text):
        found.add(_split(m.group(1), True, True))
    sections = _is_sections(text)
    for m in P_AFTER_CLASS.finditer(text):
        n = _split(m.group(1), False, True)
        doubtful = "-" in text[m.start():m.start(1)] and (sections or P_FIG_LABEL.search(text, max(0, m.start() - 8), m.start()))
        if n and n not in SUBJECT and (looks_given(n) or not doubtful):   # '그림 1-3 전기장' 은 이름이 아님
            found.add(n)
    for m in P_LABEL.finditer(text):
        run = re.sub(r"[ \t]", "", m.group(1))
        found.add(_split(run, True, True) if run == m.group(1) else (run if _looks_name(run, False) or _rare_name(run) else ""))
    for m in P_BEFORE_ID.finditer(text):
        if _looks_name(m.group(1), False) or _rare_name(m.group(1)):
            found.add(m.group(1))
    for m in P_WORD.finditer(text):
        w = m.group(0)
        cands = [w] if P_TITLE_NEXT_NEW.match(text, m.end()) else []
        t = P_TITLE_END.search(w)
        if t:
            cands.append(w[:t.start()])
        found.update(c for c in cands if 3 <= len(c) <= 4 and (_looks_name(c, False) or _rare_name(c)))
    found.discard("")
    return found


def _mask_spaced(text, names, tok):
    """'김 가 온'·'김 가온' 처럼 띄어 쓴 이름."""
    def spread(m):
        parts = [g for g in m.groups() if g]
        if "".join(parts) in names:
            return tok("".join(parts))
        if len(parts) == 4 and "".join(parts[:3]) in names:
            return tok("".join(parts[:3])) + " " + parts[3]
        return m.group(0)

    def surname(m):
        s, run = m.group(1), m.group(2)
        for k in (3, 2):
            if len(run) >= k and s + run[:k] in names:
                return tok(s + run[:k]) + run[k:]
        return m.group(0)
    return P_SP_SUR.sub(surname, P_SP_ALL.sub(spread, text))


def _given_level(g, rest, text, start, end, wordy=False):
    """성 없이 쓴 낱말(g + rest)이 사람인가: 2 = 사람(가림), 1 = 그럴 수도(파일 체크만 끔), 0 = 아님.
    낱말과 안 겹치는 이름('가온')은 혼자 있어도 사람. 겹치는 이름('노을'·'지원')은 부르는 모양이거나 옆에 학생 말(결석·어머니·1번 …)이 있을 때만."""
    if P_TAIL.fullmatch(rest) and P_ID_END.search(text, max(0, start - 14), start):   # '[학번1] 가온'
        return 2
    closed = bool((ord(g[-1]) - 0xAC00) % 28)                # 받침 있음
    josa = bool((P_G_CLOSED if closed else P_G_OPEN).fullmatch(rest))
    if not wordy and g not in COMMON and g not in NOT_NAMES and g not in SUBJECT:
        if rest == "":
            return 0 if P_NOT_PUPIL.match(text, end) else 2
        return 2 if josa or P_TITLE_END.fullmatch(rest) or P_GLUED.match(rest) or (closed and P_G_SURE.fullmatch(rest)) else 0
    if closed and P_G_SURE.fullmatch(rest):
        return 2
    if g in NEVER_BARE:
        return 0
    bare = rest == "" or (closed and rest == "이")           # '노을 어머니'·'노을이 어머니'
    if P_FAMILY.fullmatch(rest) or (bare and P_FAMILY_NEXT.match(text, end)):
        return 2
    near = (P_TITLE_END.fullmatch(rest) or (rest == "" and (P_TITLE_NEXT.match(text, end) or P_NO_NEXT.match(text, end)
                                                            or P_PUPIL_BEFORE.search(text, max(0, start - 14), start)))
            or ((bare or josa) and P_EVENT_NEXT.match(text, end)))
    return 0 if not near else 2 if g in NAMELY else 1 if bare or P_TITLE_END.fullmatch(rest) else 0


def find_given(text, givens, wordy=False):
    """글에서 성 없이 쓴 학생 이름 → [(시작, 끝, 이름, 2 또는 1)]. '가온, 하늘 조퇴' 처럼 나란히 적은 이름은 옆 이름을 따라감.
    wordy: 모두 낱말일 수도 있다고 보고 옆에 학생 말이 있을 때만(두 글자 이름 '한별')"""
    givens = sorted({g for g in givens if len(g) >= 2 and g in text}, key=len, reverse=True)
    if not givens:
        return []
    rx = re.compile(rf"(?<![가-힣])({'|'.join(map(re.escape, givens))})([가-힣]*)")
    hits = [[m.start(), m.end(1), m.group(1), _given_level(m.group(1), m.group(2), text, m.start(), m.end(), wordy), m.end()] for m in rx.finditer(text)]
    pairs = list(zip(hits, hits[1:]))
    for one, other in pairs + [(b, a) for a, b in reversed(pairs)]:   # 앞에서 뒤로, 뒤에서 앞으로 한 번씩
        first, second = (one, other) if one[0] < other[0] else (other, one)
        if one[3] == 2 and not other[3] and other[2] not in NEVER_BARE and P_LISTED.fullmatch(text, first[1], second[0]) \
                and (other is first or P_TAIL.fullmatch(text, second[1], second[4])):
            other[3] = 2 if other[2] in NAMELY else 1
    return [(a, b, g, level) for a, b, g, level, _ in hits if level]


def near_care(text, givens):
    """낱말과 같은 이름이라 가리지는 못했지만 건강·집안·위기 이야기 곁에 있으면 '이름 … 낱말'(파일 체크를 끌 까닭), 없으면 ''.
    '하늘' 같은 이름은 앞뒤 40글자, '지원'·'수정' 처럼 업무 말로 흔한 이름은 같은 문장 뒤 15글자만 — '학교폭력 피해 학생 지원' 까지 꺼지지 않게."""
    givens = sorted({g for g in givens if len(g) >= 2 and g in text and g not in NEVER_BARE}, key=len, reverse=True)
    if not givens or not P_CARE.search(text):
        return ""
    for m in re.finditer(rf"(?<![가-힣])({'|'.join(map(re.escape, givens))})([가-힣]*)", text):
        g, rest = m.groups()
        if not (P_TAIL.fullmatch(rest) or rest in ("네", "이네")) or P_NOT_PUPIL.match(text, m.end()):
            continue
        wide = g in NAMELY
        care = P_CARE.search(text, m.end(), m.end() + (40 if wide else 15))
        if care and (wide or not re.search(r"[.!?\n]", text[m.end():care.start()])):
            return f"{g} … {care.group(0)}"
        care = wide and P_CARE.search(text, max(0, m.start() - 40), m.start())
        if care:
            return f"{care.group(0)} … {g}"
    return ""


def called_by_given(text, names):
    """성 없이 쓴 학생 이름이 글에 있으면 (이름, 확실한지), 없으면 None — 가릴 때와 같은 기준."""
    found = find_given(text, set(map(_given, names)))
    best = max(found, key=lambda f: f[3], default=None)
    return (best[2], best[3] == 2) if best else None


def _mask_given(text, names, masker):
    out, at = [], 0
    for start, end, g, level in find_given(text, set(map(_given, names))):
        if level == 2:
            out += [text[at:start], masker._token("이름", g)]
            at = end
    return "".join(out) + text[at:]


def mask(text, masker):
    """학번 → [학번N], 아는 명단·글 모양으로 찾은 이름 → [이름N](담임 명단은 [학생N]). masker = privacy.Masker."""
    if not text:
        return text
    known_ = masker.known or EMPTY
    home = {n: i + 1 for i, n in enumerate(masker.students)}

    def tok(n):
        return f"[학생{home[n]}]" if n in home else masker._token("이름", n)
    text = _mask_ids(text, masker, known_.ids)
    from .studentdoc import roster_names   # 번호 옆에 이름이 줄줄이 나오는 명단 ('1.0 김가온' — 2026-12-24 점검)
    names = set(known_.names) | _detect(text) | roster_names(text) | {n for n in home if len(n) >= 3}
    for n in sorted(names, key=lambda n: (-len(n), n)):
        if n in text:
            text = text.replace(n, tok(n))
    text = _mask_spaced(text, names, tok)
    return _mask_given(text, names, masker)

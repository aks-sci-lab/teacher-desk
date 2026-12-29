/**
 * neis-shapes.js — 나이스 화면 '모양 파일' (학생 정보 없음: 앱·표·열·단추 이름과 상태만).
 *
 * known = 선생님이 확장 [화면 분석]으로 붙여 준 실제 구조(2026-12-09)에서 본 이름.
 * guess = 실제에서 아직 못 본 이름(모의 페이지가 움직이려고 지어낸 것). 다음 성적 입력 기간에 확인.
 * 모의 페이지(mock-screens.js)와 시험(tests/neis-work-auto.test.cjs '이름 지킴이')이 이 파일을 읽음.
 * 확장 코드가 쓰는 이름은 모두 known 에 있어야 한다(guess 에만 있으면 시험이 깨짐).
 * 나이스의 자바스크립트·화면 파일은 복사하지 않는다.
 */
(function (root) {
  'use strict';
  const LEN_COLS = ['genDetaAbtSpablMteCnLength', 'totalLength', 'othSemInputLen01', 'othSemInputLen02', 'comSbjtGenRalLen'];
  const ATT_KINDS = ['Ill', 'Sago', 'Etc'];
  // 수행평가 전체 영역 그리드: 영역마다 A{n}_ 앞머리로 같은 열 묶음(검토 문서 '전체 영역 그리드')
  const RELM_COLS = ['fulEvlScr', 'afeCd', 'schorFlctnScCd', 'fulEvlScrRn', 'ddlnYn', 'fulEvlDdlnYn'];
  const RELM_STU = ['fulEvlScr', 'afeCd', 'schorFlctnScCd']; // _stu 가 붙은 열도 따로 있음(차이는 아직 모름)
  const relmCols = (n) => {
    const out = [];
    for (let i = 1; i <= n; i++) {
      for (const c of RELM_COLS) out.push(`A${i}_${c}`);
      for (const c of RELM_STU) out.push(`A${i}_${c}_stu`);
      out.push(`_A${i}_fulEvlScr`);
    }
    return out;
  };

  const shapes = {
    source: '선생님 [화면 분석] 2026-12-09 — 세특·출결 두 화면·수행평가 점수 관리·편제 6화면(학생 정보 없음)',
    apps: {
      'edu/sw/his/scr/mc/his_scrmc50_m00': {
        title: '과목별 세부능력 및 특기사항',
        known: {
          datasets: { dsGridMain: ['classNo', 'stuFlnm', 'genDetaAbtSpablMteCn', ...LEN_COLS, 'stuInvlNo', 'codeNm', 'mvinYn', 'taGb', 'enableYn'] },
          datamaps: { dmSearch: ['ayr', 'sem', 'grd', 'etbClrmCd', 'sbjtCd', 'sbjtNm'], dmCheckTeukDesc: ['finYn'] },
          grids: { grdMain: 'dsGridMain' },
          controls: ['txa1', 'txa2', 'txa3', 'txa4'], // 세특 편집창(읽기 진단만 봄)
          buttons: {}
        },
        guess: { buttons: { btnSearch: '조회', btnSave: '저장', btnDel: '삭제', btnDdln: '마감', btnDdlnCncl: '마감취소' } },
        states: { 입력중: { dmCheckTeukDesc: { finYn: 'N' } }, 마감: { dmCheckTeukDesc: { finYn: 'Y' } } }
      },
      'edu/sw/his/sr/ga/his_srgas00_m06': {
        title: '결석자및개인별출결현황',
        known: {
          datasets: { dsListAbeYmdAbeStu: ['grd', 'dddepNm', 'clsNm', 'clsNo', 'stuFlnm', 'absentDays',
            ...ATT_KINDS.map((k) => `gyulsuk${k}Ilsu`), 'chulsukInjungIlsu',
            ...['late', 'chotoe', 'gyulgwa'].flatMap((p) => ATT_KINDS.map((k) => `${p}${k}Ilsu`)),
            'sameFlnm', 'ordScCd', 'clsCd', 'stuInvlNo', 'dddepCd', 'stuBrdt'] },
          datamaps: { dmSearch: ['beginDd', 'endDd', 'gyulsukGb', 'gyulgwaOpt'] },
          grids: { grdMain: 'dsListAbeYmdAbeStu' },
          buttons: {}
        },
        guess: { buttons: { btnSearch: '조회' } },
        states: { 늘: {} }
      },
      // 교과용(하루 한 교시). 학교 PC 자동 기록 2026-12-28 — 제목은 기록에 없어 지은 것
      'edu/sw/his/srg/aa/his_srgaa04_m01': {
        title: '교과교시별 출결 등록',
        known: {
          datasets: {
            dsListCurrHrAtteStu: ['_chk', 'grd', 'dddepNm', 'dddepCd', 'clsNm', 'clsCd', 'clsNo', 'stuFlnm', 'stuInvlNo', 'stuBrdt', 'sameFlnm', 'chulScCd', 'bfrChulScCd',
              'atteScCd', 'atteScNm', 'atteDdlnYn', 'atteRmkCn', 'bfrAtteRmkCn', 'dayAtteRmkCn', 'schorFlctnYmd', 'schorFlctnScCd', 'schorFlctnScNm', 'trnYn', 'atteChgUserNm', 'atteDelUserNm'],
            dsListChrgeTcrPir: ['row', 'grd', 'sem', 'ordScCd', 'dddepCd', 'dghtCrseScCd', 'pir', 'etbSbjtNm', 'etbSbjtCd', 'userNm', 'tcrIdfId', 'clsCd', 'clsNm', 'atteDdlnNm', 'abtUnitScCd']
          },
          datamaps: { dmSearch: ['shlCd', 'ayr', 'grd', 'atteYmd', 'dghtCrseScCd', 'pir', 'sem', 'etbSbjtCd', 'tcrIdfId', 'clrmCd', 'dddepCd', 'ordScCd', 'clsCd', 'atteDdlnYn'] },
          grids: { grd1: 'dsListCurrHrAtteStu', grdAtteYmd: 'dsListChrgeTcrPir' },
          controls: ['cmbAtteYmd', 'cmbPir', 'cmbAtteSbjt', 'ipbBigo', 'SubSavePirAtteRlt'],
          buttons: { btnSearch: '조회', btnPirDdlnYn: '출결일괄마감', btnInsert: '출결마감', btnDelete: '마감취소', btnSave: '저장' }
        },
        // 코드 값과 글자는 기록에 없음 → 진짜처럼 보이지 않는 가짜(확장은 이 값을 쓰면 안 됨)
        guess: { codes: [['M1', '모의결석'], ['M2', '모의지각'], ['M3', '모의조퇴'], ['M4', '모의결과']] },
        states: { 기록: { disabled: ['btnInsert', 'btnDelete'] } }
      },
      'edu/sw/his/scr/fe/his_scrfe30_m00': {
        title: '수행평가 점수 관리',
        known: {
          datasets: { dsFulEvlScrMngAllRelm: relmCols(2), dsFulEvlScrMng: [], dsFulEvlRelmAllBySbjt: [] },
          datamaps: {},
          grids: { grdMainAll: 'dsFulEvlScrMngAllRelm' },
          buttons: { btnBndeFileUpload: '일괄파일업로드' },
          combos: {
            cmb1: [['0', ''], ['1', '인정결'], ['2', '질병결'], ['5', '미인정결'], ['6', '기타결']],
            cmb2: [['00', ''], ['01', '입학'], ['03', '재입학'], ['04', '편입학'], ['05', '전입학'], ['06', '복학'], ['09', '전출'], ['11', '휴학']],
            cmbBndeInptRelm: [['1', '과학 실험과 발표 수업'], ['2', '생활 속 첨단과학 과학기술 미래 등 다양한 분야의 포트폴리오 작성']]
          }
        },
        guess: {
          datasets: { dsFulEvlScrMngAllRelm: ['clsNm', 'clsNo', 'stuFlnm', 'stuInvlNo'], dsFulEvlRelmAllBySbjt: ['relmCd', 'relmNm', 'pfscr'] },
          buttons: { btnSearch: '조회', btnSave: '저장', btnDdln: '마감', btnAllRelmDdln: '전체영역마감' }
        },
        states: { 입력중: {}, 마감: { hidden: ['btnBndeFileUpload', 'btnSave', 'btnDdln', 'btnDel'] } }
      },
      // 확장이 이미 실제 나이스에서 쓰는 단추·칸(근무상황·편제). 자료(표) 이름은 모의가 지어냄
      'edu/ga/srv/mym/mm/srv_mymmm00_m00': {
        title: '개인근무상황관리',
        known: { datasets: {}, datamaps: {}, grids: {}, buttons: { btnAply: '신청', btnWrkAprv: '승인요청' } }
      },
      'edu/ga/srv/mym/mm/srv_mymmm00_p00': {
        title: '근무상황 신청',
        known: { datasets: {}, datamaps: {}, grids: {}, buttons: { btnRowAdd: '행추가', btnAprvDmnd: '승인요청' },
          controls: ['cmbWorkSittnLclfCd', 'cmbWorkSittnSclfCd', 'dtiWorkYmdFrom', 'dtiWorkYmdTo', 'cmbBgngH', 'cmbBgngM', 'cmbEndH', 'cmbEndM', 'ipbWorkSittnRsnCn'] }
      },
      'edu/sw/his/edc/oh/his_edcoh00_m03': {
        title: '강의실관리(편제 3단계)',
        known: { datasets: {}, datamaps: {}, grids: {}, buttons: { btnAdd: '행추가', btnSave: '저장' }, controls: ['ipbClrmNm2', 'nbeClrmFxpCnt', 'nbeSorSeqSn', 'ipbClrmInfoRmkCn'] }
      },
      // 파일일괄등록 팝업: 선생님 그림(2026-12-09)으로 본 모양뿐 — 앱 ID·자료 이름은 모두 추측
      'edu/sw/his/scr/fe/his_scrfe30_p01': {
        title: '수행평가 파일일괄등록',
        known: { datasets: {}, datamaps: {}, grids: {}, buttons: {} },
        guess: {
          appId: true,
          datasets: { dsBndeUpload: ['clsNm', 'clsNo', 'stuFlnm', 'stuInvlNo', 'gubun'] },
          buttons: { btnExcelDown: '엑셀다운로드', btnBndeUpload: '일괄업로드', btnSave: '저장', btnClose: '닫기' }
        },
        picture: '단추 [엑셀다운로드][일괄업로드][저장] + [닫기], 학생마다 변경전/변경후 두 줄, 영역마다 만점(100)·점수 열'
      }
    },
    relmCols
  };

  root.NeisShapes = shapes;
  if (typeof module !== 'undefined' && module.exports) module.exports = shapes;
})(typeof self !== 'undefined' ? self : this);

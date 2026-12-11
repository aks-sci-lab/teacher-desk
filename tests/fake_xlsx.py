"""가짜 학교 엑셀 양식 묶음 (12-11 검토 X0b, 꼭 고칠 것 11).

엑셀 편집기 X2~X6 시험이 함께 쓰는 '학교에서 흔한' 모양을 표준 라이브러리로 직접 만듦:
x: 접두어 시트, 공유 수식, 조건부 서식·유효성 목록, 그림(drawing), 다른 시트 차트가 이 시트 범위를 씀,
보호 시트, 숨긴 줄·열, 틀 고정, 칸 안 일부 서식(rich text), 두 줄 칸, 테마 글꼴, yyyy"년" 표시 형식,
편제표 같은 큰 병합, 줄 서식(customFormat)·열 서식(style). 이름은 가짜(김가온·이하늘)만.
"""

import io
import zipfile

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
CT_WS = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

SHARED = [
    "성적 일람표",                                 # 0
    "번호", "이름", "국어", "수학", "합계",          # 1~5
    "김가온", "이하늘",                              # 6, 7
    "음악 감상과 비평,\n미술 감상과 비평",            # 8 두 줄 칸
    "편제",                                        # 9
]


def _styles():
    return (HEAD +
            f'<styleSheet xmlns="{MAIN}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
            'xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac" mc:Ignorable="x14ac">'
            '<numFmts count="1"><numFmt numFmtId="176" formatCode="yyyy&quot;년&quot; m&quot;월&quot; d&quot;일&quot;"/></numFmts>'
            '<fonts count="3" x14ac:knownFonts="1">'
            '<font><sz val="11"/><color theme="1"/><name val="맑은 고딕"/><family val="2"/><charset val="129"/><scheme val="minor"/></font>'
            '<font><b/><sz val="14"/><color theme="1"/><name val="맑은 고딕"/><family val="2"/><charset val="129"/><scheme val="minor"/></font>'
            '<font><sz val="11"/><color rgb="FFFF0000"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font>'
            '</fonts>'
            '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
            '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill></fills>'
            '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
            '<border><left style="thin"><color indexed="64"/></left><right style="thin"><color indexed="64"/></right>'
            '<top style="thin"><color indexed="64"/></top><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border></borders>'
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"><alignment vertical="center"/></xf></cellStyleXfs>'
            '<cellXfs count="6">'
            '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="center"/></xf>'
            '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
            '<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
            '<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment vertical="center"/><protection locked="0"/></xf>'
            '<xf numFmtId="176" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment vertical="center"/></xf>'
            '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'
            '</cellXfs>'
            '<cellStyles count="1"><cellStyle name="표준" xfId="0" builtinId="0"/></cellStyles>'
            '<dxfs count="1"><dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs>'
            '<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>'
            '</styleSheet>')


def _sheet_grades(p):
    """성적 시트(p='' 또는 'x:'). 틀 고정·숨긴 열 C(코드)·숨긴 줄 6·병합 A1:F1·공유 수식 F3:F4·조건부 서식·유효성·보호·그림."""
    def c(ref, inner="", s=None, t=None):
        a = f' r="{ref}"' + (f' s="{s}"' if s is not None else "") + (f' t="{t}"' if t else "")
        return f"<{p}c{a}>{inner}</{p}c>" if inner else f"<{p}c{a}/>"
    v = lambda x: f"<{p}v>{x}</{p}v>"
    f = lambda x, extra="": f"<{p}f{extra}>{x}</{p}f>" if x else f"<{p}f{extra}/>"
    rows = [
        f'<{p}row r="1" spans="1:6" ht="24" customHeight="1">' + c("A1", v(0), 1, "s") + "".join(c(f"{x}1", "", 1) for x in "BCDEF") + f"</{p}row>",
        f'<{p}row r="2" spans="1:6">' + "".join(c(f"{x}2", v(i), 2, "s") for x, i in zip("ABCDEF", (1, 2, 2, 3, 4, 5))) + f"</{p}row>",
        f'<{p}row r="3" spans="1:6">' + c("A3", v(1), 3) + c("B3", v(6), 3, "s") + c("C3", v(1001), 3) + c("D3", v(90), 3) + c("E3", v(85), 3)
        + c("F3", f("SUM(D3:E3)", ' t="shared" ref="F3:F4" si="0"') + v(175), 3) + f"</{p}row>",
        f'<{p}row r="4" spans="1:6">' + c("A4", v(2), 3) + c("B4", v(7), 3, "s") + c("C4", v(1002), 3) + c("D4", v(78), 3) + c("E4", v(92), 3)
        + c("F4", f("", ' t="shared" si="0"') + v(170), 3) + f"</{p}row>",
        f'<{p}row r="5" spans="1:6">' + c("A5", v(46000), 4) + c("B5", v(8), 5, "s") + f"</{p}row>",
        f'<{p}row r="6" spans="1:6" hidden="1">' + c("A6", v(9), 0, "s") + f"</{p}row>",
        f'<{p}row r="8" s="3" customFormat="1">' + c("A8", "", 3) + f"</{p}row>",
    ]
    return (HEAD +
            f'<{p}worksheet xmlns{":x" if p else ""}="{MAIN}" xmlns:r="{REL}" '
            'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
            'xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac" mc:Ignorable="x14ac">'
            f'<{p}dimension ref="A1:F8"/>'
            f'<{p}sheetViews><{p}sheetView tabSelected="1" workbookViewId="0">'
            f'<{p}pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>'
            f'<{p}selection pane="bottomLeft" activeCell="B3" sqref="B3"/></{p}sheetView></{p}sheetViews>'
            f'<{p}sheetFormatPr defaultRowHeight="16.5" x14ac:dyDescent="0.3"/>'
            f'<{p}cols><{p}col min="1" max="1" width="6" customWidth="1"/><{p}col min="2" max="2" width="12" customWidth="1"/>'
            f'<{p}col min="3" max="3" width="9" hidden="1" customWidth="1"/><{p}col min="4" max="6" width="8" style="3" customWidth="1"/></{p}cols>'
            f'<{p}sheetData>{"".join(rows)}</{p}sheetData>'
            f'<{p}sheetProtection sheet="1" objects="1" scenarios="1" insertRows="0"/>'
            f'<{p}mergeCells count="1"><{p}mergeCell ref="A1:F1"/></{p}mergeCells>'
            f'<{p}conditionalFormatting sqref="D3:E4"><{p}cfRule type="cellIs" dxfId="0" priority="1" operator="lessThan"><{p}formula>80</{p}formula></{p}cfRule></{p}conditionalFormatting>'
            f'<{p}dataValidations count="1"><{p}dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="B3:B4">'
            f'<{p}formula1>"김가온,이하늘"</{p}formula1></{p}dataValidation></{p}dataValidations>'
            f'<{p}pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
            f'<{p}pageSetup paperSize="9" orientation="portrait"/>'
            f'<{p}drawing r:id="rId1"/>'
            f'</{p}worksheet>')


def _sheet_plan():
    """편제표 같은 큰 병합 + 두 줄 칸 + 칸 안 일부 서식(공유 문자열 rich text)."""
    return (HEAD +
            f'<worksheet xmlns="{MAIN}" xmlns:r="{REL}"><dimension ref="A1:D6"/>'
            '<sheetData>'
            '<row r="1"><c r="A1" t="s"><v>9</v></c></row>'
            '<row r="2"><c r="A2" s="5" t="s"><v>8</v></c><c r="B2" t="s"><v>10</v></c></row>'
            '<row r="3"><c r="C3"><v>3</v></c></row>'
            '</sheetData>'
            '<mergeCells count="2"><mergeCell ref="A2:A6"/><mergeCell ref="C3:D6"/></mergeCells>'
            '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
            '</worksheet>')


def _chart():
    """다른 시트(그래프 시트)의 차트가 성적 시트 범위를 씀 → X6 줄 넣기는 이것도 밀거나 막아야 함."""
    return (HEAD +
            '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + REL + '">'
            '<c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>'
            '<c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>성적!$D$3:$D$4</c:f></c:numRef></c:val></c:ser>'
            '<c:axId val="1"/><c:axId val="2"/></c:barChart></c:plotArea></c:chart></c:chartSpace>')


def school_form(prefix=""):
    """가짜 학교 양식 .xlsx 바이트. prefix='x:' 면 성적 시트를 <x:c> 접두어 모양으로."""
    shared = list(SHARED)
    sst = "".join(f'<si><t xml:space="preserve">{s.replace("&", "&amp;").replace("<", "&lt;")}</t></si>' for s in shared)
    sst += '<si><r><rPr><b/><sz val="11"/></rPr><t>굵은</t></r><r><t xml:space="preserve"> 보통 글</t></r></si>'   # 10: 칸 안 일부 서식
    files = {
        "[Content_Types].xml": HEAD +
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            f'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="{CT_WS}"/>'
            f'<Override PartName="/xl/worksheets/sheet2.xml" ContentType="{CT_WS}"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
            '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>'
            '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>'
            '<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/>'
            '</Types>',
        "_rels/.rels": HEAD + f'<Relationships xmlns="{PKG}"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        "xl/workbook.xml": HEAD +
            f'<workbook xmlns="{MAIN}" xmlns:r="{REL}"><sheets>'
            '<sheet name="성적" sheetId="1" r:id="rId1"/><sheet name="편제" sheetId="2" r:id="rId2"/></sheets>'
            '<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">성적!$A$1:$F$8</definedName>'
            '<definedName name="_xlnm.Print_Titles" localSheetId="0">성적!$1:$2</definedName></definedNames>'
            '<calcPr calcId="191029"/></workbook>',
        "xl/_rels/workbook.xml.rels": HEAD +
            f'<Relationships xmlns="{PKG}">'
            f'<Relationship Id="rId1" Type="{REL}/worksheet" Target="worksheets/sheet1.xml"/>'
            f'<Relationship Id="rId2" Type="{REL}/worksheet" Target="worksheets/sheet2.xml"/>'
            f'<Relationship Id="rId3" Type="{REL}/styles" Target="styles.xml"/>'
            f'<Relationship Id="rId4" Type="{REL}/sharedStrings" Target="sharedStrings.xml"/>'
            f'<Relationship Id="rId5" Type="{REL}/calcChain" Target="calcChain.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": _sheet_grades(prefix),
        "xl/worksheets/sheet2.xml": _sheet_plan(),
        "xl/worksheets/_rels/sheet1.xml.rels": HEAD +
            f'<Relationships xmlns="{PKG}"><Relationship Id="rId1" Type="{REL}/drawing" Target="../drawings/drawing1.xml"/></Relationships>',
        "xl/drawings/drawing1.xml": HEAD +
            '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            '<xdr:twoCellAnchor><xdr:from><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>6</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>'
            '<xdr:to><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>8</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'
            '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="결재란"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>'
            '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">'
            f'<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="{REL}" r:id="rId1"/></a:graphicData></a:graphic>'
            '</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>',
        "xl/drawings/_rels/drawing1.xml.rels": HEAD +
            f'<Relationships xmlns="{PKG}"><Relationship Id="rId1" Type="{REL}/chart" Target="../charts/chart1.xml"/></Relationships>',
        "xl/charts/chart1.xml": _chart(),
        "xl/styles.xml": _styles(),
        "xl/sharedStrings.xml": HEAD + f'<sst xmlns="{MAIN}" count="{len(shared) + 1}" uniqueCount="{len(shared) + 1}">{sst}</sst>',
        "xl/calcChain.xml": HEAD + f'<calcChain xmlns="{MAIN}"><c r="F3" i="1"/><c r="F4" i="1"/></calcChain>',
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in files.items():
            z.writestr(zipfile.ZipInfo(name, date_time=(2026, 3, 2, 8, 30, 0)), text.encode("utf-8"))
    return buf.getvalue()

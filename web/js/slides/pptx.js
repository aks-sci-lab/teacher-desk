// 파워포인트로 저장: 장마다 화면 밖에 1920×1080 으로 그려 조각으로 읽고(scene.js), 서버가 파일로 엮음(desk/pptxout.py).
import { api } from '../api.js';
import { drawSlide } from './draw.js';
import { markCuts } from './export.js';
import { offstage } from './gauge.js';
import { embedFonts, loadFonts } from './fonts.js';
import { loadMath } from './math.js';
import { noteParts, scene } from './scene.js';
import { richParts } from './split.js';

const TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

// data: 서버가 준 슬라이드 { id, doc }. → { blob, lost: { 장 번호: ['글: …', '식: …'] } }
export async function exportPptx({ id, doc }, img, { notes = true, onStep = () => {} } = {}) {
    await loadMath();   // 못 받으면 여기서 까닭을 알리고 멈춤(식이 빠진 파일을 만들지 않게)
    const sheets = doc.slides.map(s => drawSlide(s, { img }));
    markCuts(doc, sheets[0]);
    await loadFonts(sheets);
    const scenes = await offstage(sheets, async (sheet, i) => {
        onStep(i + 1, sheets.length);
        const slide = doc.slides[i], fontCss = sheet.querySelector('.pic svg text') ? await embedFonts([sheet]).catch(() => '') : '';
        return { ...await scene(sheet, slide, { fontCss }), note: notes && slide.note ? noteParts(slide.note, richParts) : [] };
    });
    const r = await api.post(`/api/lesson-slides/${id}/pptx`, { scenes, notes });
    return { blob: new Blob([Uint8Array.from(atob(r.file), c => c.charCodeAt(0))], { type: TYPE }), lost: r.lost };
}

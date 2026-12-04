// 그리기 칸의 획 계산(화면 없이 시험 가능). 좌표는 너비를 1000 으로 본 정수(가로·세로 같은 단위).
export const UNIT = 1000;
export const PEN_COLORS = [['#111827', '검정'], ['#1767db', '파랑'], ['#dc2626', '빨강']];
export const PEN_WIDTHS = [[3, '가늘게'], [8, '굵게']];
export const ERASER_WIDTH = 28;

export function toUnit(clientX, clientY, rect) {
    const k = UNIT / Math.max(1, rect.width);
    return [
        Math.max(0, Math.min(UNIT, Math.round((clientX - rect.left) * k))),
        Math.max(0, Math.min(UNIT * (rect.height / Math.max(1, rect.width)), Math.round((clientY - rect.top) * k))),
    ];
}

// 점 사이가 너무 가까우면 건너뛰어 저장 크기를 줄인다.
export function addPoint(stroke, x, y, minDist = 2) {
    const p = stroke.p;
    const n = p.length;
    if (n >= 2) {
        const dx = x - p[n - 2], dy = y - p[n - 1];
        if (dx * dx + dy * dy < minDist * minDist) return false;
    }
    p.push(x, y);
    return true;
}

export function newStroke(tool, color, width, x, y) {
    return { t: tool === 'eraser' ? 'e' : 'p', c: tool === 'eraser' ? '#ffffff' : color, w: tool === 'eraser' ? ERASER_WIDTH : width, p: [x, y] };
}

// ctx 에 획을 다시 그린다(scale = 화면 픽셀 ÷ 1000).
export function paintStrokes(ctx, strokes, scale) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes) {
        const p = s.p;
        ctx.strokeStyle = s.c;
        ctx.fillStyle = s.c;
        ctx.lineWidth = Math.max(1, s.w * scale);
        if (p.length === 2) { // 점 하나
            ctx.beginPath();
            ctx.arc(p[0] * scale, p[1] * scale, ctx.lineWidth / 2, 0, Math.PI * 2);
            ctx.fill();
            continue;
        }
        ctx.beginPath();
        ctx.moveTo(p[0] * scale, p[1] * scale);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * scale, p[i + 1] * scale);
        ctx.stroke();
    }
}

// 제출용 PNG(너비 1000px 고정, 흰 바탕)
export function exportPng(strokes, ratio) {
    const c = document.createElement('canvas');
    c.width = UNIT;
    c.height = Math.round(UNIT * ratio);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    paintStrokes(ctx, strokes, 1);
    return c.toDataURL('image/png');
}

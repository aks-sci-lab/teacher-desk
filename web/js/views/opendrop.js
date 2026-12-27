// 열린 편집기 위에 한글·엑셀 파일을 끌어 놓으면 그 파일에 맞는 편집기로 엶 (한글·엑셀 편집기가 같이 씀, 2026-12-28)
export const DROP_EXTS = '.hwp,.hwpx,.xlsx';

// file: 내 PC 파일(File) 또는 path+name: 업무 폴더 파일
export async function openDropped({ file = null, path = '', name = '' }) {
    if (/\.xlsx$/i.test(file?.name || name || path)) {
        const x = await import('./xlsxedit.js');
        return file ? x.openLocalXlsxFile(file) : x.openXlsxEditor({ path, name });
    }
    const { openHwpEditor } = await import('./hwpedit.js');
    return openHwpEditor(file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : { path, name });
}

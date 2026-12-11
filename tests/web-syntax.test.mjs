// 화면 JS 문법 지킴이 (2026-12-11 급한 고침)
// 0.6.241~0.6.243: web/js/views/evalwb-cloud.js 한 줄에서 `//` 주석이 닫는 `});` 까지 삼켜
// 화면 전체가 "화면을 불러오지 못했어요"(SyntaxError)로 멈췄는데, 그 파일을 읽는 시험이 없어 그대로 배포됨.
// → 화면·학생 페이지·확장의 .js/.mjs 를 모두 `node --check` 로 읽어 본다(모듈로 먼저, 안 되면 일반 스크립트로).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, statSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIRS = ['web', 'pass', 'browser-extension'];

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules') continue;
        const p = join(dir, name);
        const st = statSync(p);
        if (st.isDirectory()) walk(p, out);
        else if (['.js', '.mjs'].includes(extname(name))) out.push(p);
    }
    return out;
}

function check(file) {
    return new Promise(resolve => {
        const child = spawn(process.execPath, ['--check', file], { stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        child.stderr.on('data', d => { err += d; });
        child.on('close', code => resolve({ ok: code === 0, err }));
    });
}

test('화면 JS 파일이 모두 문법 오류 없이 읽힌다', async () => {
    const files = DIRS.flatMap(d => walk(join(ROOT, d)));
    assert.ok(files.length > 50, `읽을 파일이 너무 적음: ${files.length}`);
    const tmp = mkdtempSync(join(tmpdir(), 'td-websyntax-'));
    const bad = [];
    try {
        let i = 0;
        const worker = async () => {
            while (i < files.length) {
                const n = i++;
                const f = files[n];
                // 확장자로 모듈/스크립트가 갈리므로 사본을 .mjs·.cjs 로 만들어 읽음
                const asMod = join(tmp, `${n}.mjs`);
                copyFileSync(f, asMod);
                let r = await check(asMod);
                if (!r.ok) {
                    const asScript = join(tmp, `${n}.cjs`);
                    copyFileSync(f, asScript);
                    const r2 = await check(asScript);
                    if (!r2.ok) bad.push(`${relative(ROOT, f)}\n${r.err.split('\n').slice(1, 5).join('\n')}`);
                }
            }
        };
        await Promise.all(Array.from({ length: 8 }, worker));
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
    assert.deepEqual(bad, [], `문법 오류가 있는 화면 파일:\n${bad.join('\n\n')}`);
});

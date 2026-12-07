"use strict";
// 교육과정 화면 모양 시험 도우미 (업무 데스크로 옮긴 뒤).
// 원래 저장소는 src/legacy.css 를 tailwind 로 줄여 styles.css 를 만들었다. 데스크에는 빌드 도구가 없으므로
// styles.css(줄인 그대로)와 데스크에서 더한 curriculum-compact.css 를 '그냥 파일'로 두고,
// 시험은 글자 모양이 아니라 '이 선택자에 이 속성 값이 있는가' 로 본다(줄이면 순서·띄어쓰기가 바뀌어도 같음).
const fs = require("node:fs");
const path = require("node:path");

const APP = path.join(__dirname, "..", "..", "..", "web", "curriculum");
const FILES = ["styles.css", "curriculum-compact.css"];

function readCss() {
  return FILES.map((file) => fs.readFileSync(path.join(APP, file), "utf8")).join("\n");
}

const squash = (text) => String(text)
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ")
  .replace(/\s*([>+~,(){}:;!])\s*/g, "$1")
  .replace(/=(["'])([\w-]+)\1\]/g, "=$2]")   // [data-x="ok"] → [data-x=ok] (줄이면 따옴표가 빠짐)
  .replace(/::(before|after)/g, ":$1")
  .trim();

// { at: "@media …" 또는 "", selectors: [..], decls: Map } 목록
function parseRules(css) {
  const text = squash(css);
  const rules = [];
  const stack = [];
  let buf = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "{") {
      stack.push(buf.trim());
      buf = "";
    } else if (ch === "}") {
      const head = stack.pop() ?? "";
      if (buf.trim() && !head.startsWith("@")) {
        const decls = new Map();
        for (const part of buf.split(";")) {
          const at = part.indexOf(":");
          if (at > 0) decls.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
        }
        rules.push({ at: stack.filter((s) => s.startsWith("@")).join(" "), selectors: head.split(","), decls });
      }
      buf = "";
    } else {
      buf += ch;
    }
  }
  return rules;
}

// selector 하나(쉼표 목록이면 모두)에 decls 가 모두 있는 규칙이 있는지. within 은 '@media'·'@container' 머리 일부.
function findRule(css, selector, decls = {}, within) {
  const want = squash(selector).split(",");
  const props = Object.entries(decls).map(([key, value]) => [squash(key), squash(value)]);
  const byAt = new Map();
  for (const rule of parseRules(css)) {
    if (within !== undefined && !(within ? rule.at.includes(squash(within)) : rule.at === "")) continue;
    if (!want.some((sel) => rule.selectors.includes(sel))) continue;
    // 같은 선택자 규칙이 여러 곳에 나뉘어 있어도(줄이면서 나뉨) 같은 자리(@media)끼리는 합쳐서 본다.
    const key = rule.at;
    const merged = byAt.get(key) || new Map();
    for (const [k, v] of rule.decls) merged.set(k, v);
    byAt.set(key, merged);
    if (props.every(([k, v]) => rule.decls.get(k) === v)) return rule;
  }
  for (const [at, merged] of byAt) {
    if (props.every(([k, v]) => merged.get(k) === v)) return { at, selectors: want, decls: merged };
  }
  return null;
}

module.exports = { readCss, parseRules, findRule, squash };

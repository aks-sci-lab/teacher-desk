const fs = require("node:fs");
const path = require("node:path");

// 차수에 결과가 있는지 보는 공통 함수(round-copy.js roundGradeTally·roundHasResults). app.js 일부만 올리는 시험이 같이 올린다.
const source = fs.readFileSync(path.join(__dirname, "..", "..", "..", "web", "curriculum", "round-copy.js"), "utf8");
module.exports = source.slice(source.indexOf("function roundGradeTally("), source.indexOf("function roundCopyClone("));

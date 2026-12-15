// 한글 편집기 문자표 기호 묶음 (K2, 한컴 Ctrl+F10). 화면은 views/hwpsymbol.js, 시험 tests/hwp_clip.test.mjs
const chars = s => [...s.replace(/\s+/g, '')];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)).join('');
export const GROUPS = [
    ['공문·자주', chars('※ ○ ● ◎ □ ■ ◇ ◆ △ ▲ ▷ ▶ ▽ ▼ ☆ ★ ☞ ✓ ✔ · ‥ … ∼ → ← ↑ ↓ ⇒ ↔ 「 」 『 』 ‘ ’ “ ”')],
    ['원·괄호 숫자', chars(range(0x2460, 0x2473) + range(0x2776, 0x277F) + range(0x2474, 0x247D) + range(0x2488, 0x2491) + range(0x3260, 0x326D) + range(0x326E, 0x327B) + range(0x3200, 0x320D) + range(0x24D0, 0x24E9))],
    ['로마 숫자·글머리', chars(range(0x2160, 0x2169) + range(0x2170, 0x2179) + '• ◦ ‣ ▪ ▫ ◈ ▣ ◐ ◑ ♠ ♣ ♥ ♦ ♤ ♧ ♡ ◇ – —')],
    ['단위', chars('℃ ℉ ° ′ ″ ㎜ ㎝ ㎞ ㎟ ㎠ ㎡ ㎢ ㎣ ㎤ ㎥ ㎎ ㎏ ㎍ ㎖ ㎗ ㎘ ㎕ ℓ ㎐ ㎑ ㎒ ㎾ ㎽ ㎈ ㎉ ㏈ ㏃ ㎳ ㎲ ㎰ % ‰ ₩ $ € ¥ £ ㈜ № ㏇ ㉾')],
    ['수학·과학', chars('± × ÷ ≠ ≤ ≥ ≒ ≡ ≪ ≫ ∞ √ ∑ ∫ ∮ ∂ ∆ ∇ ∴ ∵ ∈ ∋ ⊂ ⊃ ⊆ ⊇ ∪ ∩ ∧ ∨ ¬ ⇔ ∝ ∠ ⊥ ⌒ ∥ ⁰ ¹ ² ³ ⁴ ⁿ ₀ ₁ ₂ ₃ ₄ α β γ δ ε ζ η θ λ μ ν π ρ σ τ φ χ ψ ω Δ Σ Ω Φ Ψ')],
    ['괄호·문장 부호', chars('「 」 『 』 【 】 〈 〉 《 》 〔 〕 ［ ］ ｛ ｝ ‘ ’ “ ” 〃 ¡ ¿ § ¶ † ‡ © ® ™ ♪ ♬ ☎ ☏ ⊙ ◉ ✂')],
];

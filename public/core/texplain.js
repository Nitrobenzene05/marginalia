// Plain-text rendering of TeX for places that cannot hold KaTeX markup:
// book spines, drifting titles, window titles and notifications.

const closers = new Map([['$', '$'], ['$$', '$$'], ['\\(', '\\)'], ['\\[', '\\]']]);

export function splitTex(text) {
  const delimiters = [...text.matchAll(/\\[\\$()[\]]|\$\$?/gu)]
    .filter(([token]) => token !== '\\$' && token !== '\\\\');
  const segments = [];
  let start = 0;
  for (let i = 0; i + 1 < delimiters.length; i++) {
    const { 0: open, index } = delimiters[i];
    const { 0: close, index: end } = delimiters[i + 1];
    if (closers.get(open) !== close) continue;
    const tex = text.slice(index + open.length, end);
    if (!tex.trim()) continue;
    if (open === '$') {
      // Follow single-dollar delimiter boundaries and leave ordinary prose between prices alone.
      if (/^\s|\s$/u.test(tex) || /\d/u.test(text[end + 1] ?? '')) continue;
      if (!/\\(?:text|mathrm)\b/u.test(tex) && /\b[a-z]{2,}\s+[a-z]{2,}\b/iu.test(tex.replace(/\\[a-z]+/giu, ''))) continue;
    }
    if (start < index) segments.push({ type: 'text', value: text.slice(start, index) });
    start = end + close.length;
    segments.push({ type: 'math', tex, display: open === '$$' || open === '\\[', raw: text.slice(index, start) });
    i++;
  }
  if (start < text.length) segments.push({ type: 'text', value: text.slice(start) });
  return segments;
}


const SYMBOLS = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ',
  tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  ell: 'ℓ', hbar: 'ħ', infty: '∞', partial: '∂', nabla: '∇', to: '→', rightarrow: '→', leftarrow: '←',
  Rightarrow: '⇒', leftrightarrow: '↔', gets: '←', mapsto: '↦', pm: '±', mp: '∓', times: '×', cdot: '·', div: '÷',
  leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', sim: '∼', simeq: '≃', equiv: '≡', propto: '∝',
  ll: '≪', gg: '≫', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', emptyset: '∅',
  forall: '∀', exists: '∃', sum: 'Σ', prod: 'Π', int: '∫', sqrt: '√', circ: '∘', degree: '°', prime: '′',
  langle: '⟨', rangle: '⟩', ldots: '…', cdots: '⋯', dots: '…', percent: '%', '%': '%', '$': '$', '&': '&', '#': '#',
  ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ', quad: ' ', qquad: ' ',
};
const ACCENTS = { bar: '̄', overline: '̅', hat: '̂', widehat: '̂', tilde: '̃', widetilde: '̃', vec: '⃗', dot: '̇', ddot: '̈' };
const SUPER = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', '*': '*', n: 'ⁿ', i: 'ⁱ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', o: 'ₒ', x: 'ₓ', h: 'ₕ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', p: 'ₚ', s: 'ₛ', t: 'ₜ', i: 'ᵢ', j: 'ⱼ', r: 'ᵣ', u: 'ᵤ', v: 'ᵥ' };

function group(src, i) {
  // Returns [content, nextIndex] for a {...} group or a single token at i.
  while (src[i] === ' ') i++;
  if (src[i] === '{') {
    let depth = 1, j = i + 1;
    for (; j < src.length && depth; j++) depth += src[j] === '{' ? 1 : src[j] === '}' ? -1 : 0;
    return [src.slice(i + 1, depth ? j : j - 1), j];
  }
  if (src[i] === '\\') {
    const m = /^\\([A-Za-z]+|.)/u.exec(src.slice(i));
    return m ? [m[0], i + m[0].length] : ['', i + 1];
  }
  return [src[i] ?? '', i + 1];
}

function script(text, table) {
  const chars = [...text];
  return chars.every(c => table[c]) ? chars.map(c => table[c]).join('') : null;
}

export function texToPlain(tex) {
  const src = String(tex ?? '');
  let out = '';
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (c === '\\') {
      const m = /^\\([A-Za-z]+|.)/u.exec(src.slice(i));
      const name = m ? m[1] : '';
      i += m ? m[0].length : 1;
      if (ACCENTS[name]) {
        const [arg, next] = group(src, i);
        const inner = texToPlain(arg);
        out += [...inner].map(ch => ch + ACCENTS[name]).join('');
        i = next;
      } else if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
        const [a, n1] = group(src, i); const [b, n2] = group(src, n1);
        out += `${texToPlain(a)}/${texToPlain(b)}`;
        i = n2;
      } else if (/^(?:mathrm|mathbf|mathit|mathcal|mathbb|mathsf|text|textrm|textit|textbf|operatorname|boldsymbol|left|right|big|Big|bigg|Bigg|displaystyle)$/u.test(name)) {
        if (/^(?:left|right|big|Big|bigg|Bigg|displaystyle)$/u.test(name)) continue;
        const [arg, next] = group(src, i);
        out += texToPlain(arg);
        i = next;
      } else {
        out += SYMBOLS[name] ?? (name.length === 1 ? name : '');
      }
    } else if (c === '^' || c === '_') {
      const [arg, next] = group(src, i + 1);
      const plain = texToPlain(arg);
      out += script(plain, c === '^' ? SUPER : SUB) ?? (c === '^' ? `^${plain}` : plain);
      i = next;
    } else if (c === '{' || c === '}') {
      i++;
    } else if (c === '~') {
      out += ' '; i++;
    } else {
      out += c; i++;
    }
  }
  return out.replace(/\s+/gu, ' ').trim();
}

/** Text with every TeX segment replaced by readable Unicode; text outside math is untouched. */
export function plainTex(text) {
  if (typeof text !== 'string' || !/[$\\]/u.test(text)) return text ?? '';
  return splitTex(text).map(part => part.type === 'math' ? texToPlain(part.tex) : part.value).join('');
}

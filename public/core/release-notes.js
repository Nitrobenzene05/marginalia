const languageMarker = /^\s*(?:<!--\s*lang:(zh|ja)\s*-->|##[ \t]+(中文|日本語))\s*$/gmu;

export function pickLanguage(body, lang) {
  const text = String(body ?? '');
  const sections = [...text.matchAll(languageMarker)];
  const language = String(lang).toLowerCase().split('-')[0];
  const index = sections.findIndex(([, code, heading]) => (code ?? (heading === '中文' ? 'zh' : 'ja')) === language);
  if (index < 0) return text;
  const marker = sections[index];
  return text.slice(marker.index + marker[0].length, sections[index + 1]?.index).trim();
}

const escape = text => text.replace(/[&<>"']/gu, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function inline(text, html) {
  const tokens = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\[\]]+)\]\(((?:[^()\s]|\([^()]*\))*)\)/gu;
  const plain = html ? escape : value => value;
  let output = '';
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    const [token, code, bold, label, href] = match;
    output += plain(text.slice(end, match.index));
    end = match.index + token.length;
    if (code !== undefined) output += html ? `<code>${escape(code)}</code>` : code;
    else if (bold !== undefined) output += html ? `<strong>${inline(bold, true)}</strong>` : inline(bold, false);
    else if (html && /^https?:\/\//iu.test(href) && URL.canParse(href)) {
      output += `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;
    } else output += plain(label);
  }
  return output + plain(text.slice(end));
}

const listItem = /^\s*(-|\d+\.)[ \t]+(.+)$/u;

export function notesToHtml(md) {
  const output = [];
  let list = null;
  for (const line of String(md ?? '').split(/\r?\n/u)) {
    const item = listItem.exec(line);
    const next = item ? (item[1] === '-' ? 'ul' : 'ol') : null;
    if (list !== next) {
      if (list) output.push(`</${list}>`);
      if (next) output.push(`<${next}>`);
      list = next;
    }
    if (item) output.push(`<li>${inline(item[2], true)}</li>`);
    else if (/^###\s+/u.test(line)) output.push(`<h3>${inline(line.replace(/^###\s+/u, ''), true)}</h3>`);
    else if (line.trim()) output.push(`<p>${inline(line, true)}</p>`);
  }
  if (list) output.push(`</${list}>`);
  return output.join('\n');
}

export function summary(md, max = 60) {
  const lines = String(md ?? '').split(/\r?\n/u);
  const point = lines.map(line => listItem.exec(line)).find(Boolean)?.[2]
    ?? lines.find(line => line.trim() && !/^\s*(?:#|<!--)/u.test(line)) ?? '';
  const characters = [...inline(point, false).trim()];
  return characters.length > max ? characters.slice(0, Math.max(0, max)).join('') + '…' : characters.join('');
}

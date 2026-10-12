// Copies source documents with their current approval status; does not build the application.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const directory = resolve(root, 'public/legal');
await mkdir(directory, { recursive: true });
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function inline(text) {
  return escape(text).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, title, target) => {
    let url = target === '../../LICENSE' ? 'license.txt' : target.replace(/\.md(?=#|$)/, '.html');
    return /^(?:https?:\/\/|[a-z][a-z0-9-]*\.(?:html|txt)(?:#.*)?)$/i.test(url) ? `<a href="${url}">${title}</a>` : title;
  }).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
}
function render(markdown) {
  const lines = markdown.split(/\r?\n/); let html = '', paragraph = [], list = false;
  const flush = () => { if (paragraph.length) { html += `<p>${inline(paragraph.join(' '))}</p>`; paragraph = []; } if (list) { html += '</ul>'; list = false; } };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) { flush(); continue; }
    const heading = /^(#{1,3}) (.+)/.exec(line);
    if (heading) { flush(); html += `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`; continue; }
    if (line.startsWith('|')) {
      flush(); const table = []; while (index < lines.length && lines[index].startsWith('|')) table.push(lines[index++]); index--;
      html += '<div class="table-scroll"><table>'; table.forEach((row, number) => { if (/^\|[\s:|-]+\|$/.test(row)) return; const tag = number === 0 ? 'th' : 'td'; html += '<tr>' + row.slice(1,-1).split('|').map(cell => `<${tag}>${inline(cell.trim())}</${tag}>`).join('') + '</tr>'; }); html += '</table></div>'; continue;
    }
    if (line.startsWith('- ')) { if (paragraph.length) flush(); if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(line.slice(2))}</li>`; continue; }
    if (list) flush(); paragraph.push(line);
  }
  flush(); return html;
}
const pages = [['terms', 'Условия использования'], ['privacy', 'Конфиденциальность'], ['storage', 'Cookie и хранилища']];
const layout = (title, body) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — КИНОКИТ</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="legal.css"><script src="theme.js" defer></script></head><body><header><a class="brand" href="/">КИНОКИТ</a><a href="/#app">Открыть приложение</a></header><main><nav aria-label="Юридические документы">${pages.map(([id, label])=>`<a href="${id}.html"${label===title?' aria-current="page"':''}>${label}</a>`).join('')}</nav><article>${body}</article></main><footer>Обращения: <a href="mailto:catmen.milota@yandex.ru">catmen.milota@yandex.ru</a><p>Документы конкретного экземпляра сервиса. Лицензия исходного кода — <a href="license.txt">MIT</a>.</p></footer></body></html>\n`;
for (const [id, title] of pages) await writeFile(resolve(directory, `${id}.html`), layout(title, render(await readFile(resolve(root, `docs/legal/${id}.md`), 'utf8'))));
await writeFile(resolve(directory, 'index.html'), layout('Документы сервиса', '<h1>Документы КИНОКИТ</h1><p>Условия использования, политика конфиденциальности и сведения о хранилищах доступны без регистрации.</p><p>Редакции имеют статус, указанный в начале каждого документа.</p>'));
await writeFile(resolve(directory, 'license.txt'), await readFile(resolve(root, 'LICENSE')));

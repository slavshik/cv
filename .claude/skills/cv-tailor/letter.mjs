// Markdown-ish letter (blank-line paragraphs; first block = letterhead) → A4 PDF in the CV's print face.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const [src, out] = process.argv.slice(2);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const blocks = readFileSync(src, 'utf8').trim().split(/\n\s*\n/).map((b) => esc(b).replace(/\n/g, '<br>'));
const [head, ...body] = blocks;
const html = `<!doctype html><meta charset="utf-8"><style>
@page { size: A4; margin: 22mm 24mm; }
body { font: 10.5pt/1.5 Charter, 'Bitstream Charter', 'Iowan Old Style', Georgia, serif; color: #1d1d1b; margin: 0; }
.head { margin-bottom: 2.2em; } .head b { font-size: 15pt; font-weight: 600; display: block; margin-bottom: .2em; }
.head span { font: 8.5pt/1.4 ui-monospace, Menlo, 'Liberation Mono', monospace; color: #555; }
p { margin: 0 0 .9em; text-align: left; hyphens: manual; }
</style><div class="head">${head.replace(/^([^<]*)<br>/, '<b>$1</b><span>') + '</span>'}</div>${body.map((p) => `<p>${p}</p>`).join('')}`;
const b = await chromium.launch(); const pg = await b.newPage();
await pg.setContent(html, { waitUntil: 'load' });
await pg.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
console.log(out);
await b.close();

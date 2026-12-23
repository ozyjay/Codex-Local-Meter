import { readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { SVGIcons2SVGFontStream } from 'svgicons2svgfont';
import svg2ttf from 'svg2ttf';
import ttf2woff from 'ttf2woff';

const fontName = 'codex-local-meter';
const icon = await readFile(new URL('../images/icon-mono.svg', import.meta.url));
const glyph = Readable.from([icon]);
glyph.metadata = { name: fontName, unicode: ['\uEA01'] }; // Matches contributes.icons in package.json.

const font = new SVGIcons2SVGFontStream({ fontName, fontHeight: 1000, normalize: true, log: () => {} });
const svg = text(font);
font.end(glyph);

const ttf = svg2ttf(await svg);
const woff = ttf2woff(ttf.buffer);
await writeFile(new URL('../images/codex-local-meter.woff', import.meta.url), woff);

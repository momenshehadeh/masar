// يرسم أيقونات PNG من icon.svg (للويب وللأندرويد) بمتصفح Playwright المثبّت
const { chromium } = require('playwright');
const { readFileSync, mkdirSync } = require('node:fs');
const { dirname } = require('node:path');
const svg = readFileSync(process.argv[2], 'utf8');
const jobs = JSON.parse(process.argv[3]); // [[path, size, padPct, round]]
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [out, size, pad, round] of jobs) {
    mkdirSync(dirname(out), { recursive: true });
    await p.setViewportSize({ width: size, height: size });
    const inner = Math.round(size * (1 - 2 * pad));
    await p.setContent(`<html><body style="margin:0;background:${pad ? '#0f5d6e' : 'transparent'};width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;${round ? 'border-radius:50%;overflow:hidden' : ''}">
      <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
    await p.screenshot({ path: out, omitBackground: !pad, clip: { x: 0, y: 0, width: size, height: size } });
  }
  await b.close();
})();

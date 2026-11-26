import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const mark = await readFile(
  new URL("../apps/web/public/brand/foxytail.svg", import.meta.url),
  "utf8",
);
const wordmark = await readFile(
  new URL("../apps/web/public/brand/foxytail-wordmark.svg", import.meta.url),
  "utf8",
);

function place(svg, x, y, width, height) {
  return svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${width}" height="${height}" `);
}

const browser = await chromium.launch({ channel: "msedge", headless: true });

try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  async function render(svg, width, height) {
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}body>svg{display:block;width:100%;height:100%}</style>${svg}`,
    );
    return page.screenshot({ omitBackground: true });
  }

  async function save(path, data) {
    const target = new URL(path, import.meta.url);
    await mkdir(new URL(".", target), { recursive: true });
    await writeFile(target, data);
  }

  for (const size of [192, 512]) {
    await save(`../apps/web/public/brand/icon-${size}.png`, await render(mark, size, size));
  }

  const paddedMark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path fill="#151218" d="M0 0H96V96H0Z"/>${place(mark, 16, 16, 64, 64)}</svg>`;
  await save("../apps/web/public/brand/icon-maskable-512.png", await render(paddedMark, 512, 512));
  await save("../apps/web/public/brand/apple-touch-icon.png", await render(paddedMark, 180, 180));
  await save("../apps/windows/src-tauri/icons/icon.png", await render(mark, 256, 256));
  await save(
    "../apps/android/android/app/src/main/res/drawable-nodpi/foxytail_icon.png",
    await render(mark, 256, 256),
  );

  const lockup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 702.7 200">${place(mark, 0, 0, 200, 200)}${place(wordmark, 236, 46.9, 466.7, 128.6)}</svg>`;
  const headerLockup = await render(
    lockup.replace("<svg ", '<svg preserveAspectRatio="xMinYMid meet" '),
    640,
    160,
  );
  await save("../apps/android/src/assets/foxytail.png", headerLockup);
  await save(
    "../apps/android/android/app/src/main/res/drawable-mdpi/src_assets_foxytail.png",
    headerLockup,
  );
  await save("../apps/android/src/assets/foxytail-mark.png", await render(mark, 128, 128));
  const banner = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
    <defs>
      <radialGradient id="glow" cx="0.18" cy="0" r="0.9">
        <stop offset="0" stop-color="#F29652" stop-opacity="0.22"/>
        <stop offset="1" stop-color="#F29652" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="depth" cx="1" cy="1" r="0.8">
        <stop offset="0" stop-color="#212327" stop-opacity="0.9"/>
        <stop offset="1" stop-color="#212327" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <path fill="#0F1012" d="M0 0H320V180H0Z"/>
    <path fill="url(#depth)" d="M0 0H320V180H0Z"/>
    <path fill="url(#glow)" d="M0 0H320V180H0Z"/>
    ${place(lockup, 22, 55, 276, 69)}
  </svg>`;
  await save(
    "../apps/android/android/app/src/tv/res/drawable-xhdpi/tv_banner.png",
    await render(banner, 640, 360),
  );

  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = [];
  for (const size of sizes) images.push(await render(mark, size, size));
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  for (let index = 0; index < sizes.length; index++) {
    const entry = 6 + index * 16;
    header.writeUInt8(sizes[index] % 256, entry);
    header.writeUInt8(sizes[index] % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(images[index].length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += images[index].length;
  }
  await save("../apps/windows/src-tauri/icons/icon.ico", Buffer.concat([header, ...images]));
} finally {
  await browser.close();
}

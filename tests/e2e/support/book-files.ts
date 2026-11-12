import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { crc32 } from "node:zlib";

function zip(entries: [string, Buffer | string][]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const file = Buffer.from(name, "utf8");
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(file.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(file.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, file, data);
    centrals.push(central, file);
    offset += local.length + file.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const prose = (chapter: number, count: number) =>
  Array.from(
    { length: count },
    (_, index) =>
      `<p>Chapter ${chapter}, paragraph ${index + 1}. The spice must flow across the dunes of Arrakis while the sandworms sleep beneath an amber sky, and every traveller who crosses the deep desert learns to walk without rhythm.</p>`,
  ).join("");

export function epub(cover: Buffer) {
  const chapters = [1, 2, 3].map((chapter) => [
    `OEBPS/chapter-${chapter}.xhtml`,
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Chapter ${chapter}</title></head><body><h1>Chapter ${chapter}</h1>${prose(chapter, 40)}</body></html>`,
  ]) as [string, string][];
  return zip([
    ["mimetype", "application/epub+zip"],
    [
      "META-INF/container.xml",
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    ],
    [
      "OEBPS/content.opf",
      `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:isbn:9780441172719</dc:identifier><dc:title>Dune</dc:title><dc:creator>Frank Herbert</dc:creator><dc:language>en</dc:language><dc:date>1965</dc:date><dc:publisher>Chilton Books</dc:publisher><dc:subject>Science Fiction</dc:subject><dc:description>A desert planet, a noble family and the most valuable substance in the universe.</dc:description><meta property="belongs-to-collection" id="series">Dune Chronicles</meta><meta refines="#series" property="group-position">1</meta><meta property="dcterms:modified">2024-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>${chapters.map((_, index) => `<item id="c${index + 1}" href="chapter-${index + 1}.xhtml" media-type="application/xhtml+xml"/>`).join("")}</manifest><spine>${chapters.map((_, index) => `<itemref idref="c${index + 1}"/>`).join("")}</spine></package>`,
    ],
    [
      "OEBPS/nav.xhtml",
      `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${chapters.map((_, index) => `<li><a href="chapter-${index + 1}.xhtml">Chapter ${index + 1}</a></li>`).join("")}</ol></nav></body></html>`,
    ],
    ["OEBPS/cover.jpg", cover],
    ...chapters,
  ]);
}

export function pdf(pages: string[]) {
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const text of pages) {
    const stream = `BT /F1 28 Tf 72 700 Td (${text}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  objects.push(
    "<< /Title (The Field Guide) /Author (Ada Example) /CreationDate (D:20200101000000) >>",
  );
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

async function image(ffmpeg: string, file: string, color: string, label: string) {
  await promisify(execFile)(
    ffmpeg,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${color}:s=600x900`,
      "-vf",
      `drawbox=x=40:y=40:w=520:h=820:color=white@0.35:t=12,drawbox=x=${label.length * 40}:y=380:w=120:h=120:color=black@0.6:t=fill`,
      "-frames:v",
      "1",
      file,
    ],
    { windowsHide: true },
  );
  return readFile(file);
}

export async function createBookLibrary(root: string, ffmpeg: string) {
  const books = path.join(root, "books");
  const manga = path.join(root, "manga", "Akira");
  const dune = path.join(books, "Frank Herbert", "Dune (1965)");
  for (const folder of [dune, manga, path.join(root, "pages")])
    await mkdir(folder, { recursive: true });
  const cover = await image(ffmpeg, path.join(root, "pages", "cover.jpg"), "0x8a5a2b", "c");
  await writeFile(path.join(dune, "Dune.epub"), epub(cover));
  await writeFile(path.join(dune, "Dune [de].epub"), epub(cover));
  await writeFile(
    path.join(books, "The Field Guide.pdf"),
    pdf(["Field guide page one", "Field guide page two", "Field guide page three"]),
  );
  await writeFile(
    path.join(books, "Ursula K. Le Guin - A Wizard of Earthsea.txt"),
    Array.from(
      { length: 120 },
      (_, index) =>
        `Paragraph ${index + 1}. Ged walked along the shore of Gont, listening to the true names of the waves.`,
    ).join("\n\n"),
  );
  const colors = ["0x1f3a5f", "0x7a1f1f", "0x2f5f2a", "0x5f2a5f", "0x8a6d1f"];
  const pages: Buffer[] = [];
  for (const [index, color] of colors.entries())
    pages.push(
      await image(ffmpeg, path.join(root, "pages", `${index}.jpg`), color, "x".repeat(index + 1)),
    );
  for (const volume of [1, 2])
    await writeFile(
      path.join(manga, `Akira v0${volume}.cbz`),
      zip([
        [
          "ComicInfo.xml",
          `<?xml version="1.0"?><ComicInfo><Series>Akira</Series><Number>${volume}</Number><Title>${volume === 1 ? "Tetsuo" : "Kaneda"}</Title><Writer>Katsuhiro Otomo</Writer><Year>${1983 + volume}</Year><Manga>YesAndRightToLeft</Manga><Genre>Science Fiction</Genre></ComicInfo>`,
        ],
        ...pages.map((page, index): [string, Buffer] => [
          `${String(index + 1).padStart(3, "0")}.jpg`,
          page,
        ]),
      ]),
    );
  return { books, manga: path.join(root, "manga") };
}

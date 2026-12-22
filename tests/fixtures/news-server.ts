import { createServer, type Socket } from "node:net";
import { randomUUID } from "node:crypto";
import { crc32 } from "node:zlib";

export interface NewsFile {
  name: string;
  content: Buffer;
}

function encode({ name, content }: NewsFile) {
  const lines: Buffer[] = [];
  let line: number[] = [];
  for (const byte of content) {
    const encoded = (byte + 42) % 256;
    const sequence = [0, 9, 10, 13, 46, 61].includes(encoded)
      ? [61, (encoded + 64) % 256]
      : [encoded];
    if (line.length + sequence.length > 128) {
      lines.push(Buffer.from(line));
      line = [];
    }
    line.push(...sequence);
  }
  if (line.length) lines.push(Buffer.from(line));
  return Buffer.concat(
    [
      Buffer.from(`=ybegin line=128 size=${content.length} name=${name}`),
      ...lines,
      Buffer.from(
        `=yend size=${content.length} crc32=${crc32(content).toString(16).padStart(8, "0")}`,
      ),
      Buffer.from("."),
    ].flatMap((part) => [part, Buffer.from("\r\n")]),
  );
}

function escapeXml(value: string) {
  return value.replace(
    /[<>&"]/g,
    (character) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[character]!,
  );
}

export async function newsServer() {
  const password = randomUUID();
  const articles = new Map<string, Buffer>();
  const requested: string[] = [];
  const sockets = new Set<Socket>();
  let held = false;
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    let user = false;
    let authenticated = false;
    let pending = "";
    socket.write("200 Foxytail test articles\r\n");
    socket.on("data", (chunk) => {
      pending += chunk.toString("latin1");
      let end: number;
      while ((end = pending.indexOf("\r\n")) >= 0) {
        const [operation = "", ...rest] = pending.slice(0, end).split(" ");
        const argument = rest.join(" ");
        pending = pending.slice(end + 2);
        const command = operation.toUpperCase();
        if (command === "QUIT") {
          socket.end("205 Closing connection\r\n");
          return;
        }
        if (command === "AUTHINFO" && argument.startsWith("USER ")) {
          user = argument.slice(5) === "fixture";
          socket.write("381 Password required\r\n");
        } else if (command === "AUTHINFO" && argument.startsWith("PASS ")) {
          authenticated = user && argument.slice(5) === password;
          socket.write(
            authenticated ? "281 Authentication accepted\r\n" : "481 Authentication rejected\r\n",
          );
        } else if (!authenticated) socket.write("480 Authentication required\r\n");
        else if (command === "BODY") {
          const id = argument.replace(/^<|>$/g, "");
          requested.push(id);
          if (held) continue;
          const article = articles.get(id);
          socket.write(
            article
              ? Buffer.concat([Buffer.from(`222 0 <${id}>\r\n`), article])
              : "430 Article not found\r\n",
          );
        } else socket.write("500 Unsupported command\r\n");
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing news server address");
  return {
    settings: {
      host: "127.0.0.1",
      port: address.port,
      username: "fixture",
      password,
      connections: 2,
      tls: false,
      vpn: "none" as const,
    },
    publish(files: NewsFile[]) {
      const date = Math.floor(Date.now() / 1000);
      const entries = files.map((file) => {
        const id = `${randomUUID()}@foxytail.test`;
        articles.set(id, encode(file));
        const subject = escapeXml(`"${file.name}" yEnc (1/1)`);
        return `  <file poster="fixture@foxytail.test" date="${date}" subject="${subject}">
    <groups><group>alt.binaries.foxytail</group></groups>
    <segments><segment bytes="${file.content.length}" number="1">${id}</segment></segments>
  </file>`;
      });
      return `<?xml version="1.0" encoding="UTF-8"?>
<nzb xmlns="http://www.newzbin.com/DTD/2003/nzb">
${entries.join("\n")}
</nzb>
`;
    },
    hold(value: boolean) {
      held = value;
    },
    requested,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

import { createServer, type AddressInfo, type Socket } from "node:net";
import { createInterface } from "node:readline";

export interface ReceivedMail {
  recipients: string[];
  data: string;
}

function session(socket: Socket, received: ReceivedMail[]) {
  const lines = createInterface({ input: socket, crlfDelay: Infinity });
  let recipients: string[] = [];
  let data: string[] | null = null;
  socket.write("220 localhost ESMTP\r\n");
  lines.on("line", (line) => {
    if (data) {
      if (line === ".") {
        received.push({ recipients, data: data.join("\r\n") });
        recipients = [];
        data = null;
        socket.write("250 2.0.0 Queued\r\n");
      } else data.push(line.startsWith(".") ? line.slice(1) : line);
      return;
    }
    const command = line.toUpperCase();
    if (command.startsWith("EHLO")) socket.write("250-localhost\r\n250 8BITMIME\r\n");
    else if (command.startsWith("RCPT TO:")) {
      recipients.push(line.slice(8).trim().replace(/^<|>$/g, "").toLowerCase());
      socket.write("250 OK\r\n");
    } else if (command === "DATA") {
      data = [];
      socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
    } else if (command === "QUIT") socket.end("221 Bye\r\n");
    else socket.write("250 OK\r\n");
  });
  socket.on("error", () => socket.destroy());
}

export async function startSmtpSink() {
  const received: ReceivedMail[] = [];
  const server = createServer((socket) => session(socket, received));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`,
    to: (address: string) => received.filter((mail) => mail.recipients.includes(address)),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

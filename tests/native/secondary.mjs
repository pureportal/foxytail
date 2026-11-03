if (!process.send) throw new Error("Secondary native fixture requires an IPC parent");
const fixture = await import("./start.mjs");
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  try {
    await fixture.close();
    process.exit(0);
  } catch {
    process.stderr.write("Secondary native fixture cleanup failed\n");
    process.exit(1);
  }
}
process.on("disconnect", () => void close());
process.on("message", (message) => {
  if (message?.type === "close") void close();
});
process.send({ ready: true, schema: fixture.schema, origin: fixture.origin.origin });

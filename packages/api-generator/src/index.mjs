import { execFile } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { promisify } from "node:util";
import openapiTS, { astToString } from "openapi-typescript";
import { format } from "oxfmt";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateClient } from "./client.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const check = process.argv.includes("--check");
const result = await promisify(execFile)(
  "cargo",
  ["run", "--locked", "--quiet", "--package", "media-server", "--", "openapi"],
  {
    cwd: root,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  },
);
const schema = JSON.parse(result.stdout);
if (schema.openapi !== "3.1.0") throw new Error("Expected OpenAPI 3.1");
const json = `${JSON.stringify(schema, null, 2)}\n`;
const raw = astToString(await openapiTS(schema), { formatOptions: { removeComments: true } });
const options = JSON.parse(await readFile(path.join(root, ".oxfmtrc.json"), "utf8"));
const formatted = await format("generated.ts", raw, options);
if (formatted.errors.length) throw new Error("Generated API types could not be formatted");
const client = await format("generated-api.ts", generateClient(schema), options);
if (client.errors.length) throw new Error("Generated API client could not be formatted");
for (const [relative, content] of [
  ["api/openapi.json", json],
  ["packages/contracts/src/generated.ts", formatted.code],
  ["packages/sdk/src/generated-api.ts", client.code],
]) {
  const file = path.join(root, relative);
  if (check) {
    if ((await readFile(file, "utf8")) !== content)
      throw new Error(`${relative} needs regeneration`);
  } else {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
}
process.stdout.write(check ? "API contracts match\n" : "API contracts generated\n");

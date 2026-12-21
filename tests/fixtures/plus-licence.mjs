import { createPrivateKey, sign } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const signingKey = createPrivateKey({
  key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.alloc(32, 7)]),
  format: "der",
  type: "pkcs8",
});
const entitlements = [
  "transcoding.hardware",
  "offline.downloads",
  "storage.balancing",
  "acquisition.upgrades",
  "music.smart_playlists",
];
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

export async function installPlusLicence(directory, hubUrl) {
  const issued = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "EdDSA", typ: "pp-licence+jwt", kid: "test-foxytail" });
  const claims = encode({
    iss: new URL(hubUrl).origin,
    aud: "foxytail",
    sub: "hld_e2e",
    plan: "plus",
    ent: entitlements,
    lim: {},
    src: "purchase",
    ch: "web",
    paid_through: null,
    iat: issued,
    nbf: issued,
    exp: issued + 30 * 86400,
    jti: `lt_e2e_${issued}`,
  });
  const signature = sign(null, Buffer.from(`${header}.${claims}`), signingKey).toString(
    "base64url",
  );
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "pureportal-licence.json"),
    JSON.stringify({
      holderId: "hld_e2e",
      credential: "hc_e2e",
      token: `${header}.${claims}.${signature}`,
    }),
  );
}

import { pathToFileURL } from "node:url";

const [origin, conformancePackage] = process.argv.slice(2);
const { authChecks, createContext } = await import(
  pathToFileURL(`${conformancePackage}/dist/index.js`).href
);

const unavailable = () => {
  throw new Error("Not part of the sign-in checks");
};
const context = createContext({
  url: origin,
  slug: "foxytail",
  title: "Foxytail",
  signIn: unavailable,
  personalAccessToken: unavailable,
});

let failed = 0;
for (const check of authChecks) {
  try {
    await check.run(context);
    console.log(`passed ${check.name}`);
  } catch (error) {
    if (error?.constructor?.name === "SkipCheck") {
      console.log(`skipped ${check.name}: ${error.message}`);
    } else {
      failed += 1;
      console.log(`failed ${check.name}: ${error?.message ?? error}`);
    }
  }
}
process.exitCode = failed === 0 ? 0 : 1;

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import https from "node:https";

export async function deploymentClient(url, certificate) {
  const origin = new URL(url);
  assert.equal(origin.protocol, "https:");
  const ca = await readFile(certificate);
  let cookie = "";
  let csrf = "";
  function request(url, { method = "GET", data, headers = {}, authenticated = true } = {}) {
    const address = new URL(url, origin);
    assert.equal(address.origin, origin.origin);
    const payload = data === undefined ? undefined : JSON.stringify(data);
    return new Promise((resolve, reject) => {
      const connection = https.request(
        address,
        {
          method,
          ca,
          headers: {
            Origin: origin.origin,
            ...(authenticated && cookie ? { Cookie: cookie, "X-CSRF-Token": csrf } : {}),
            ...(payload === undefined
              ? {}
              : {
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(payload),
                }),
            ...headers,
          },
          timeout: 20000,
        },
        (response) => {
          const chunks = [];
          let size = 0;
          response.on("data", (chunk) => {
            size += chunk.length;
            if (size > 4194304) {
              connection.destroy(new Error("Deployment response exceeds limit"));
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () =>
            resolve({
              status: response.statusCode,
              headers: response.headers,
              body: Buffer.concat(chunks),
            }),
          );
          response.on("error", reject);
        },
      );
      connection.on("error", reject);
      connection.on("timeout", () => connection.destroy(new Error("Deployment request timed out")));
      if (payload !== undefined) connection.write(payload);
      connection.end();
    });
  }
  async function json(path, options) {
    const response = await request(path, options);
    assert.ok(
      response.status >= 200 && response.status < 300,
      `Deployment operation returned ${response.status}`,
    );
    return JSON.parse(response.body.toString("utf8"));
  }
  async function login(username, password) {
    const response = await request("/api/v1/auth/login", {
      method: "POST",
      data: { username, password },
      authenticated: false,
    });
    assert.equal(response.status, 200);
    const value = response.headers["set-cookie"][0];
    assert.ok(
      value.includes("Secure") && value.includes("HttpOnly") && value.includes("SameSite=Strict"),
    );
    cookie = value.split(";")[0];
    const identity = JSON.parse(response.body.toString("utf8"));
    csrf = identity.csrf;
    assert.equal(typeof csrf, "string");
    return identity;
  }
  async function providerOperation(path) {
    const started = await request(path, { method: "POST" });
    assert.equal(started.status, 202);
    const { id } = JSON.parse(started.body.toString("utf8"));
    for (let attempt = 0; attempt < 180; attempt++) {
      const operation = await json(`/api/v1/provider-operations/${id}`);
      if (operation.state === "ready") return operation.result;
      assert.ok(
        ["queued", "running"].includes(operation.state),
        `Provider operation ${operation.state}: ${operation.error_code ?? ""}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error("Provider operation timed out");
  }
  return { origin, request, json, login, providerOperation };
}

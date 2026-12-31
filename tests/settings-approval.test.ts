import assert from "node:assert/strict";
import test from "node:test";
import { message } from "../packages/features/src/api-errors.ts";
import { Api, isApprovalCancelled } from "../packages/sdk/src/index.ts";

const save = (api: Api, name: string) => api.request("/api/v1/libraries", "POST", { name });

function guardedServer(reason = "approval_required") {
  const state = { approved: false, saved: [] as unknown[] };
  const api = new Api("https://media.example", "synthetic-token", async (_, options) => {
    if (!state.approved) return { ok: false, status: 403, json: async () => ({ code: reason }) };
    const body = JSON.parse(String(options?.body));
    state.saved.push(body);
    return { ok: true, status: 200, json: async () => body };
  });
  return { api, state };
}

for (const reason of ["approval_required", "step_up_required"])
  test(`a write refused with ${reason} is sent again after the prompt`, async () => {
    const { api, state } = guardedServer(reason);
    let prompts = 0;
    api.promptForApproval(async () => {
      prompts++;
      state.approved = true;
      return true;
    });
    assert.deepEqual(await save(api, "Films"), { name: "Films" });
    assert.deepEqual(await save(api.sessionClient(), "Series"), { name: "Series" });
    assert.equal(prompts, 1);
    assert.deepEqual(state.saved, [{ name: "Films" }, { name: "Series" }]);
  });

test("writes refused together share one prompt", async () => {
  const { api, state } = guardedServer();
  let prompts = 0;
  let confirm!: (approved: boolean) => void;
  api.promptForApproval(() => {
    prompts++;
    return new Promise((resolve) => {
      confirm = resolve;
    });
  });
  const pending = [save(api, "Films"), save(api.sessionClient(), "Series")];
  while (!prompts) await new Promise(setImmediate);
  await new Promise(setImmediate);
  state.approved = true;
  confirm(true);
  await Promise.all(pending);
  assert.equal(prompts, 1);
  assert.equal(state.saved.length, 2);
});

test("a dismissed prompt stops the write without an error message", async () => {
  const { api, state } = guardedServer();
  let prompts = 0;
  api.promptForApproval(async () => {
    prompts++;
    return false;
  });
  await assert.rejects(save(api, "Films"), (error: unknown) => {
    assert.ok(isApprovalCancelled(error));
    assert.equal(message(error), "");
    return true;
  });
  await assert.rejects(save(api, "Films"), isApprovalCancelled);
  assert.equal(prompts, 2);
  assert.deepEqual(state.saved, []);
});

test("a refusal is reported as is when nothing can ask for approval", async () => {
  const { api, state } = guardedServer();
  const release = api.promptForApproval(async () => {
    state.approved = true;
    return true;
  });
  release();
  await assert.rejects(save(api, "Films"), { code: "approval_required", status: 403 });
  assert.equal(await api.requestApproval(), false);
});

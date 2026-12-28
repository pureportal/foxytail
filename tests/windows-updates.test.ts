import assert from "node:assert/strict";
import test from "node:test";
import { WindowsUpdateController } from "../apps/web/src/windows-update-controller.ts";

test("updates download automatically but install only when requested", async () => {
  const calls: string[] = [];
  const updates = new WindowsUpdateController("0.8.3", {
    check: async () => {
      calls.push("check");
      return "0.9.0";
    },
    download: async () => {
      calls.push("download");
    },
    install: async () => {
      calls.push("install");
    },
  });
  await updates.install();
  await updates.check();
  assert.deepEqual(calls, ["check", "download"]);
  assert.equal(updates.getSnapshot().phase, "ready");
  await updates.check(true);
  await updates.install();
  await updates.install();
  assert.deepEqual(calls, ["check", "download", "install"]);
});

test("checks are throttled and manual checks bypass the interval", async () => {
  let calls = 0;
  const updates = new WindowsUpdateController("0.8.3", {
    check: async () => {
      calls++;
      return null;
    },
    download: async () => {
      assert.fail();
    },
    install: async () => {
      assert.fail();
    },
  });
  await updates.check(false, 1);
  await updates.check(false, 1000);
  assert.equal(calls, 1);
  await updates.check(true, 1000);
  assert.equal(calls, 2);
  assert.equal(updates.getSnapshot().phase, "current");
});

test("failed downloads cannot install and can be retried", async () => {
  let fail = true;
  const updates = new WindowsUpdateController("0.8.3", {
    check: async () => "0.9.0",
    download: async () => {
      if (fail) throw new Error("Invalid signature");
    },
    install: async () => {
      assert.fail();
    },
  });
  await updates.check();
  assert.equal(updates.getSnapshot().error, "Invalid signature");
  await updates.install();
  fail = false;
  await updates.check(true);
  assert.equal(updates.getSnapshot().phase, "ready");
});

test("leaving the server during a check prevents download and installation", async () => {
  let resolve!: (version: string) => void;
  const updates = new WindowsUpdateController("0.8.3", {
    check: () =>
      new Promise<string>((done) => {
        resolve = done;
      }),
    download: async () => {
      assert.fail();
    },
    install: async () => {
      assert.fail();
    },
  });
  const checking = updates.check();
  updates.dispose();
  resolve("0.9.0");
  await checking;
  await updates.install();
});

test("an app behind the server's minor version must update, even after a failed download", async () => {
  let offered: string | null = "0.8.9";
  let fail = false;
  const updates = new WindowsUpdateController("0.8.3", {
    check: async () => offered,
    download: async () => {
      if (fail) throw new Error("Invalid signature");
    },
    install: async () => {
      throw new Error("Installer failed");
    },
  });
  await updates.check();
  assert.equal(updates.getSnapshot().required, false);
  await updates.install();
  offered = "0.9.0";
  fail = true;
  await updates.check(true);
  assert.equal(updates.getSnapshot().phase, "error");
  assert.equal(updates.getSnapshot().required, true);
  offered = null;
  await updates.check(true);
  assert.equal(updates.getSnapshot().required, false);
});

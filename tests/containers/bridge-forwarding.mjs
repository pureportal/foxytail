import assert from "node:assert/strict";

export async function forwardOwnedBridge({ network, owner, docker, run }) {
  const iptables = "/usr/sbin/iptables";
  assert.match(owner, /^[a-f0-9]{16}$/);
  const [configuration] = JSON.parse(await docker("network", "inspect", network));
  assert.equal(configuration.Name, network);
  assert.equal(configuration.Driver, "bridge");
  assert.equal(configuration.Labels["net.foxytail.verification"], owner);
  const bridge = configuration.Options["com.docker.network.bridge.name"];
  assert.equal(bridge, `ft-${owner.slice(0, 12)}`);
  const rule = [
    "FORWARD",
    "-i",
    bridge,
    "-o",
    bridge,
    "-m",
    "comment",
    "--comment",
    `foxytail-verification-${owner}`,
    "-j",
    "ACCEPT",
  ];
  try {
    await run(iptables, "-w", "5", "-I", "FORWARD", "1", ...rule.slice(1));
  } catch (error) {
    try {
      await run(iptables, "-w", "5", "-D", ...rule);
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "Owned bridge forwarding setup failed");
    }
    throw error;
  }
  return () => run(iptables, "-w", "5", "-D", ...rule);
}

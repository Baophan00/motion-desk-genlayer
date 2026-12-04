#!/usr/bin/env node
/**
 * Live guard for the delegated-ballot fix.
 *
 *   node scripts/guard_check.js <contractAddress>
 *
 * Creates one motion, has B vote, then has A delegate to B and try to
 * overwrite B. The contract must refuse; A then delegates to C and still
 * cannot vote, while B and C keep one ballot each.
 */
const fs = require("fs");
const path = require("path");
const { createClient, createAccount } = require("genlayer-js");
const { studionet } = require("genlayer-js/chains");
const FEE_PROFILE = require("../fee-profile.json");

const ADDRESS = process.argv[2];
if (!ADDRESS) {
  console.error("usage: node scripts/guard_check.js <contractAddress>");
  process.exit(1);
}

const BODY =
  "Pay 250 credits to the gardener at 0x1234567890AbCdEf1234567890aBcDeF12345678 " +
  "for the spring work on the common garden: soil, seeds and the two benches.";
const WINDOW = 900;
const TIMELOCK = 60;
const keys = JSON.parse(fs.readFileSync(path.join(__dirname, ".motion-keys.json"), "utf8"));
const clients = {
  proposer: createClient({ chain: studionet, account: createAccount(keys.proposer) }),
  a: createClient({ chain: studionet, account: createAccount(keys.voter_a) }),
  b: createClient({ chain: studionet, account: createAccount(keys.voter_b) }),
  c: createClient({ chain: studionet, account: createAccount(keys.voter_c) }),
};
const watcher = clients.a;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fees() {
  const row = FEE_PROFILE.deploy;
  const estimate = await watcher.estimateTransactionFees({
    leaderTimeunitsAllocation: BigInt(row.leaderTimeunitsAllocation),
    validatorTimeunitsAllocation: BigInt(row.validatorTimeunitsAllocation),
    executionBudgetPerRound: BigInt(row.executionBudgetPerRound),
    totalMessageFees: BigInt(row.totalMessageFees || "0"),
    appealRounds: 0n,
    rotations: [0n],
  });
  return { distribution: estimate.distribution, feeValue: estimate.feeValue };
}

async function call(role, fn, args) {
  const f = await fees();
  const hash = await clients[role].writeContract({
    address: ADDRESS, functionName: fn, args, value: 0n, fees: f,
  });
  const receipt = await clients[role].waitForTransactionReceipt({
    hash, status: "FINALIZED", retries: 240, interval: 3000,
  });
  const leader = receipt.consensus_data?.leader_receipt?.[0] || {};
  const failed = String(leader.execution_result).toUpperCase() === "ERROR";
  const reason = leader.error_message || leader.user_error || "";
  console.log(`${role} ${fn} ${hash} ${failed ? "REFUSED" : "OK"}${reason ? ` (${String(reason).slice(0, 120)})` : ""}`);
  return { hash, failed };
}
async function view(fn, args) {
  return watcher.readContract({ address: ADDRESS, functionName: fn, args });
}

(async () => {
  console.log("contract", ADDRESS);
  const before = await view("stats", []);
  const motionId = before.motions + 1;
  await call("proposer", "submit_motion", [BODY, WINDOW, TIMELOCK]);
  await call("proposer", "structure", [motionId]);
  const motion = await view("get_motion", [motionId]);
  if (motion.status !== "voting") throw new Error(`not voting: ${motion.status} ${motion.reason}`);

  await call("b", "vote", [motionId, "yes"]);
  const b = await view("get_vote", [motionId, clients.b.account.address]);
  if (b !== "yes") throw new Error(`B ballot is ${b}`);

  await call("a", "delegate", [clients.b.account.address.toUpperCase().replace("0X", "0x")]);
  const overwrite = await call("a", "vote", [motionId, "no"]);
  if (!overwrite.failed) throw new Error("A overwrote B");
  const after = await view("get_motion", [motionId]);
  if (after.yes !== 1 || after.no !== 0) throw new Error(`counters moved: ${after.yes}/${after.no}`);

  await call("a", "delegate", [clients.c.account.address]);
  const proxy = await call("a", "vote", [motionId, "yes"]);
  if (!proxy.failed) throw new Error("A voted after delegating to C");
  await call("c", "vote", [motionId, "yes"]);
  const final = await view("get_motion", [motionId]);
  if (final.yes !== 2 || final.no !== 0) throw new Error(`expected two yes ballots, got ${final.yes}/${final.no}`);
  const aBallot = await view("get_vote", [motionId, clients.a.account.address]);
  if (aBallot !== "") throw new Error(`A left a ballot: ${aBallot}`);
  console.log("GUARD_OK", JSON.stringify({ yes: final.yes, no: final.no }));
})().catch((error) => {
  console.error("FAILED", error);
  process.exit(1);
});

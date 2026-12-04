#!/usr/bin/env node
/**
 * Publish MotionDesk to GenLayer Studio Network.
 *
 *   node scripts/deploy_studionet.js
 *
 * A key file is created next to this script on first use and reused after that,
 * so the proposer address in the demo stays stable between runs. The file is
 * gitignored and is never printed.
 */
const fs = require("fs");
const path = require("path");
const { createClient, createAccount, generatePrivateKey } = require("genlayer-js");
const { studionet } = require("genlayer-js/chains");
const FEE_PROFILE = require("../fee-profile.json");

const KEY_PATH = path.join(__dirname, ".motion-keys.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadKeys() {
  if (fs.existsSync(KEY_PATH)) return JSON.parse(fs.readFileSync(KEY_PATH, "utf8"));
  const fresh = {
    proposer: generatePrivateKey(),
    voter_a: generatePrivateKey(),
    voter_b: generatePrivateKey(),
    voter_c: generatePrivateKey(),
    observer: generatePrivateKey(),
  };
  fs.writeFileSync(KEY_PATH, JSON.stringify(fresh, null, 2), { mode: 0o600 });
  return fresh;
}

async function deployFees(client) {
  const row = FEE_PROFILE.deploy;
  const estimate = await client.estimateTransactionFees({
    leaderTimeunitsAllocation: BigInt(row.leaderTimeunitsAllocation),
    validatorTimeunitsAllocation: BigInt(row.validatorTimeunitsAllocation),
    executionBudgetPerRound: BigInt(row.executionBudgetPerRound),
    totalMessageFees: BigInt(row.totalMessageFees || "0"),
    appealRounds: 0n,
    rotations: [0n],
  });
  return { distribution: estimate.distribution, feeValue: estimate.feeValue };
}

async function retrying(label, fn) {
  let last;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      const message = String(error && error.message);
      if (!/DOCTYPE|fetch failed|ECONNRESET|timeout|temporarily unavailable|not available/i.test(message)) {
        throw error;
      }
      last = error;
      console.log(`  ${label}: rpc hiccup, retry ${attempt + 1}`);
      await sleep(4000);
    }
  }
  throw last;
}

(async () => {
  const keys = loadKeys();
  const account = createAccount(keys.proposer);
  const client = createClient({ chain: studionet, account });
  const source = new Uint8Array(fs.readFileSync(path.join(process.cwd(), "contracts/motion_desk.py")));
  const fees = await retrying("fees", () => deployFees(client));

  console.log("proposer", account.address);
  const hash = await retrying("deploy", () => client.deployContract({ code: source, args: [], fees }));
  console.log("deploy tx", hash);

  const receipt = await retrying("receipt", () =>
    client.waitForTransactionReceipt({ hash, status: "FINALIZED", retries: 200, interval: 3000 })
  );
  const address =
    receipt.data?.contract_address ||
    receipt.txDataDecoded?.contractAddress ||
    receipt.data?.contractAddress;
  if (!address) throw new Error(`no address in the receipt: ${JSON.stringify(receipt).slice(0, 600)}`);

  const stats = await retrying("stats", () => client.readContract({ address, functionName: "stats", args: [] }));
  console.log("contract", address);
  console.log("stats   ", JSON.stringify(stats));
  console.log(`\nnext: node scripts/e2e_studionet.js ${address}`);
})().catch((error) => {
  console.error("FAILED:", error.message);
  if (error.cause) console.error(String(error.cause).slice(0, 900));
  process.exit(1);
});

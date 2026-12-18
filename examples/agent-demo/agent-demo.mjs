#!/usr/bin/env node
// MIT License - Two-agent SIC Escrow lifecycle example (post -> assign/claim -> submit -> accept / finalize).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_ANVIL_RPC = "http://127.0.0.1:18545";
const BASE_MAINNET_CHAIN_ID = 8453;
const DEFAULT_AMOUNT_BASE_UNITS = 1_000_000n; // 1.000000 USDC
const DEFAULT_SPEC = "Return a verified two-line status summary for the demo task.";
const DEFAULT_RESULT = "Lifecycle complete: escrowed USDC locked, submitted, and settled without leakage.";

function repoRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
}

export function isTruthyEnv(value) {
  const norm = String(value ?? "").trim().toLowerCase();
  return norm === "1" || norm === "true" || norm === "yes";
}

export function isMainnetAllowed(env = process.env) {
  return isTruthyEnv(env.SIC_MAINNET);
}

export function assertChainSafety(chainId, env = process.env) {
  if (Number(chainId) === BASE_MAINNET_CHAIN_ID && !isMainnetAllowed(env)) {
    throw new Error(
      "Refusing Base mainnet (chainId 8453) without SIC_MAINNET=true. Test on local Anvil or Base Sepolia first.",
    );
  }
  if (![31337, 1337, 84532, 8453].includes(Number(chainId))) {
    throw new Error(`Unsupported chainId ${chainId}. Expected Anvil (31337/1337), Base Sepolia (84532), or Base mainnet (8453).`);
  }
}

export function redactKeys(text, keys = []) {
  let out = String(text);
  for (const key of keys) {
    if (!key || key.length < 10) continue;
    const bare = key.replace(/^0x/i, "");
    const re = new RegExp(`(?:0x)?${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "gi");
    out = out.replace(re, "[redacted]");
  }
  return out;
}

export function readLocalBroadcastAddresses(root = repoRoot()) {
  for (const chainDir of ["31337", "1337"]) {
    const file = path.join(root, "broadcast", "DeployLocal.s.sol", chainDir, "run-latest.json");
    if (!existsSync(file)) continue;
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    const creates = (parsed.transactions ?? []).filter((tx) => tx.transactionType === "CREATE");
    const usdc = creates.find((tx) => tx.contractName === "MockUSDC")?.contractAddress;
    const escrow = creates.find((tx) => tx.contractName === "SICEscrow")?.contractAddress;
    if (usdc && escrow) {
      return { usdc, escrow, source: file };
    }
  }
  return null;
}

export async function fetchChainId(rpcUrl) {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status} querying eth_chainId`);
  const payload = await res.json();
  if (!payload?.result) throw new Error("RPC returned missing eth_chainId result");
  return Number.parseInt(payload.result, 16);
}

export function parseDemoOptions(argv = process.argv.slice(2), env = process.env) {
  const execute = argv.includes("--execute") || isTruthyEnv(env.SIC_ALLOW_WRITES);
  const useFinalize = argv.includes("--finalize");
  const useAssignFlow = !argv.includes("--open-claim");
  const amount = env.SIC_DEMO_AMOUNT ? BigInt(env.SIC_DEMO_AMOUNT) : DEFAULT_AMOUNT_BASE_UNITS;
  const rpcUrl = env.SIC_RPC_URL ?? DEFAULT_ANVIL_RPC;
  const deadlineSeconds = Number(env.SIC_DEMO_DEADLINE_SECONDS ?? 3600);
  return {
    dryRun: !execute,
    useFinalize,
    useAssignFlow,
    amount,
    rpcUrl,
    deadlineSeconds,
    spec: env.SIC_DEMO_SPEC ?? DEFAULT_SPEC,
    result: env.SIC_DEMO_RESULT ?? DEFAULT_RESULT,
  };
}

export async function runAgentDemo(argv = process.argv.slice(2), env = process.env) {
  const opts = parseDemoOptions(argv, env);
  const sdkDistClient = pathToFileURL(path.join(repoRoot(), "sdk/dist/client.js")).href;
  const sdkDistFormat = pathToFileURL(path.join(repoRoot(), "sdk/dist/format.js")).href;

  if (!existsSync(path.join(repoRoot(), "sdk/dist/client.js"))) {
    throw new Error("SDK build output missing. Run `cd sdk && npm install && npm run build` first.");
  }

  const { asAddress, createSicClient, createSicReader, hashPayload } = await import(sdkDistClient);
  const { formatUnitsExact } = await import(sdkDistFormat);

  const fromBroadcast =
    !env.SIC_ESCROW_ADDRESS || !env.SIC_USDC_ADDRESS ? readLocalBroadcastAddresses() : null;
  const escrow = asAddress(env.SIC_ESCROW_ADDRESS ?? fromBroadcast?.escrow ?? "", "escrow");
  const usdc = asAddress(env.SIC_USDC_ADDRESS ?? fromBroadcast?.usdc ?? "", "usdc");

  const chainId = await fetchChainId(opts.rpcUrl);
  assertChainSafety(chainId, env);

  const posterKey = env.SIC_POSTER_PRIVATE_KEY ?? "";
  const workerKey = env.SIC_WORKER_PRIVATE_KEY ?? "";

  if (opts.dryRun) {
    const reader = await createSicReader({ rpcUrl: opts.rpcUrl, escrow, usdc });
    const config = await reader.readConfig();
    const quote = await reader.quoteFee(opts.amount);
    const plan = {
      mode: "DRY_RUN",
      writesExecuted: false,
      chainId,
      escrow,
      usdc,
      feeBps: config.feeBps,
      amountBaseUnits: opts.amount.toString(),
      amountUsdc: formatUnitsExact(opts.amount, 6),
      workerNetUsdc: formatUnitsExact(quote.workerNet, 6),
      feeUsdc: formatUnitsExact(quote.fee, 6),
      specHash: hashPayload(opts.spec),
      resultHash: hashPayload(opts.result),
      steps: [
        opts.useAssignFlow ? "1. postAndAssign (Open -> Assigned)" : "1. postTask (Open) + claimTask (Assigned)",
        "2. submitResult (Assigned -> Submitted)",
        opts.useFinalize ? "3. finalizeTask after reviewWindow (Submitted -> Accepted)" : "3. acceptTask (Submitted -> Accepted)",
      ],
    };
    console.log(JSON.stringify(plan, null, 2));
    return plan;
  }

  if (!posterKey || !workerKey) {
    throw new Error("Both SIC_POSTER_PRIVATE_KEY and SIC_WORKER_PRIVATE_KEY are required when --execute is enabled.");
  }

  const poster = await createSicClient({ rpcUrl: opts.rpcUrl, escrow, usdc, privateKey: posterKey });
  const worker = await createSicClient({ rpcUrl: opts.rpcUrl, escrow, usdc, privateKey: workerKey });
  if (poster.account.toLowerCase() === worker.account.toLowerCase()) {
    throw new Error("Poster and worker must use two distinct wallets (PosterCannotWork).");
  }

  const log = (msg) => console.log(redactKeys(msg, [posterKey, workerKey]));
  const deadline = BigInt(Math.floor(Date.now() / 1000) + opts.deadlineSeconds);

  log(`[step 0] chainId=${chainId} escrow=${escrow} poster=${poster.account} worker=${worker.account}`);

  let taskId;
  const hashes = {};

  if (opts.useAssignFlow) {
    const posted = await poster.postAndAssign(opts.amount, deadline, opts.spec, worker.account);
    taskId = posted.taskId;
    hashes.postAndAssign = posted.hash;
    const t1 = await poster.readTask(taskId);
    log(`[step 1] postAndAssign taskId=${taskId} status=${t1.statusName} tx=${posted.hash}`);
  } else {
    const posted = await poster.postTask(opts.amount, deadline, opts.spec);
    taskId = posted.taskId;
    hashes.postTask = posted.hash;
    const tOpen = await poster.readTask(taskId);
    log(`[step 1a] postTask taskId=${taskId} status=${tOpen.statusName} tx=${posted.hash}`);

    const claimed = await worker.claimTask(taskId);
    hashes.claimTask = claimed.hash;
    const tAssigned = await poster.readTask(taskId);
    log(`[step 1b] claimTask taskId=${taskId} status=${tAssigned.statusName} tx=${claimed.hash}`);
  }

  const submitted = await worker.submitResult(taskId, opts.result);
  hashes.submitResult = submitted.hash;
  const tSubmitted = await poster.readTask(taskId);
  log(`[step 2] submitResult taskId=${taskId} status=${tSubmitted.statusName} tx=${submitted.hash}`);

  const settled = opts.useFinalize ? await worker.finalizeTask(taskId) : await poster.acceptTask(taskId);
  hashes.settle = settled.hash;
  const tFinal = await poster.readTask(taskId);
  log(`[step 3] settle taskId=${taskId} status=${tFinal.statusName} tx=${settled.hash}`);

  return { mode: "EXECUTED", chainId, taskId: taskId.toString(), status: tFinal.statusName, hashes };
}

const isEntry = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isEntry) {
  runAgentDemo().catch((err) => {
    console.error(redactKeys(err?.message ?? String(err), [process.env.SIC_POSTER_PRIVATE_KEY, process.env.SIC_WORKER_PRIVATE_KEY]));
    process.exitCode = 1;
  });
}

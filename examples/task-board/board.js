// Zero-dependency read-only SICEscrow Base mainnet client & ABI helpers.
// MIT License.

export const CONTRACT_ADDRESS = "0x6a156bb17046cb941b79ac7691b242163f98a472";
export const USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const BASE_CHAIN_ID = 8453;
export const BASESCAN_BASE = "https://basescan.org";

export const DEFAULT_RPCS = [
  "https://mainnet.base.org",
  "https://base-rpc.publicnode.com",
  "https://1rpc.io/base",
];

// Verified Keccak-256 4-byte selectors for SICEscrow v0.3.0
export const SELECTORS = {
  VERSION: "0xffa1ad74",
  nextTaskId: "0xfdc3d8d7",
  totalEscrowed: "0xf9168231",
  feeBps: "0x24a9d853",
  maxTaskAmount: "0xb77a9548",
  maxTotalEscrowed: "0xc0456d65",
  newTasksPaused: "0xb9ab1187",
  reviewWindow: "0x9ca4218f",
  getTask: "0x1d65e77e",
};

// keccak256("TaskPosted(uint256,address,uint256,uint64,bytes32,uint16)")
export const TASK_POSTED_TOPIC =
  "0x07de8ee6900cae3cc430b65d983b76e725019e9352ace666ad09cfbafe5c0c96";

export const STATUS_NAMES = [
  "None",
  "Open",
  "Assigned",
  "Submitted",
  "Disputed",
  "Accepted",
  "Refunded",
  "Resolved",
  "Cancelled",
];

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
export const ZERO_HASH =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

const textDecoder = new TextDecoder();

export function isValidHexAddress(value) {
  return typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function isValidHexHash(value) {
  return typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value);
}

export function isZeroAddress(addr) {
  return !addr || addr.toLowerCase() === ZERO_ADDRESS;
}

export function isZeroHash(hash) {
  return !hash || hash.toLowerCase() === ZERO_HASH;
}

export function shortHex(hex, left = 6, right = 4) {
  if (!hex || hex.length <= left + right + 2) return hex || "";
  return `${hex.slice(0, left + 2)}...${hex.slice(-right)}`;
}

export function encodeGetTaskCall(taskId) {
  const id = BigInt(taskId);
  if (id < 0n) throw new Error(`Invalid negative taskId: ${taskId}`);
  return SELECTORS.getTask + id.toString(16).padStart(64, "0");
}

function strip0x(hex) {
  if (typeof hex !== "string" || !hex.startsWith("0x")) {
    throw new Error(`Expected 0x-prefixed hex, got: ${String(hex)}`);
  }
  return hex.slice(2);
}

export function decodeWord(hex, wordIndex) {
  const body = strip0x(hex);
  const start = wordIndex * 64;
  if (body.length < start + 64) {
    throw new Error(`ABI payload too short for word ${wordIndex}`);
  }
  return body.slice(start, start + 64);
}

export function decodeUint(hex, wordIndex = 0) {
  return BigInt("0x" + decodeWord(hex, wordIndex));
}

export function decodeBool(hex, wordIndex = 0) {
  return decodeUint(hex, wordIndex) !== 0n;
}

export function decodeAddress(hex, wordIndex = 0) {
  return "0x" + decodeWord(hex, wordIndex).slice(24).toLowerCase();
}

export function decodeBytes32(hex, wordIndex = 0) {
  return "0x" + decodeWord(hex, wordIndex).toLowerCase();
}

export function decodeString(hex) {
  const body = strip0x(hex);
  if (body.length < 128) throw new Error("ABI string response too short");
  const offsetBytes = Number(BigInt("0x" + body.slice(0, 64)));
  const lenStart = offsetBytes * 2;
  const byteLen = Number(BigInt("0x" + body.slice(lenStart, lenStart + 64)));
  const dataStart = lenStart + 64;
  const strHex = body.slice(dataStart, dataStart + byteLen * 2);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = parseInt(strHex.slice(i * 2, i * 2 + 2), 16);
  }
  return textDecoder.decode(bytes);
}

/**
 * Decodes SICEscrow.getTask(uint256) Task struct (11 static 32-byte words):
 * 0: poster, 1: worker, 2: amount, 3: deadline, 4: postedAt, 5: submittedAt,
 * 6: feeBpsSnapshot, 7: status, 8: specHash, 9: resultHash, 10: disputeReasonHash
 */
export function decodeTaskStruct(taskId, hex) {
  const body = strip0x(hex);
  if (body.length < 11 * 64) {
    throw new Error(`getTask(${taskId}) returned ${body.length / 2} bytes, expected >= 352`);
  }
  const status = Number(decodeUint(hex, 7));
  return {
    id: BigInt(taskId),
    poster: decodeAddress(hex, 0),
    worker: decodeAddress(hex, 1),
    amount: decodeUint(hex, 2),
    deadline: decodeUint(hex, 3),
    postedAt: decodeUint(hex, 4),
    submittedAt: decodeUint(hex, 5),
    feeBpsSnapshot: Number(decodeUint(hex, 6)),
    status,
    statusName: STATUS_NAMES[status] ?? `Unknown(${status})`,
    specHash: decodeBytes32(hex, 8),
    resultHash: decodeBytes32(hex, 9),
    disputeReasonHash: decodeBytes32(hex, 10),
  };
}

/**
 * Decodes TaskPosted(uint256 indexed taskId, address indexed poster,
 *   uint256 amount, uint64 deadline, bytes32 specHash, uint16 feeBpsSnapshot)
 */
export function decodeTaskPostedLog(log) {
  if (!log?.topics || log.topics.length < 3) return null;
  const taskId = BigInt(log.topics[1]);
  const poster = "0x" + strip0x(log.topics[2]).slice(24).toLowerCase();
  const amount = decodeUint(log.data, 0);
  const deadline = decodeUint(log.data, 1);
  const specHash = decodeBytes32(log.data, 2);
  const feeBpsSnapshot = Number(decodeUint(log.data, 3));
  return {
    taskId,
    poster,
    amount,
    deadline,
    specHash,
    feeBpsSnapshot,
    blockNumber: Number(BigInt(log.blockNumber)),
    transactionHash: log.transactionHash,
  };
}

export function formatUsdc(rawAmount) {
  const val = BigInt(rawAmount);
  const whole = val / 1_000_000n;
  const frac = (val % 1_000_000n).toString().padStart(6, "0");
  const trimmed = frac.replace(/0+$/, "");
  const displayFrac = trimmed.length <= 2 ? frac.slice(0, 2) : trimmed;
  return `${whole}.${displayFrac}`;
}

export function formatUtc(unixSeconds) {
  const sec = Number(unixSeconds);
  if (!Number.isFinite(sec) || sec <= 0) return "—";
  const iso = new Date(sec * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function formatRelative(unixSeconds, nowSeconds = Math.floor(Date.now() / 1000)) {
  const sec = Number(unixSeconds);
  if (!Number.isFinite(sec) || sec <= 0) return "—";
  const diff = sec - nowSeconds;
  const abs = Math.abs(diff);
  const d = Math.floor(abs / 86400);
  const h = Math.floor((abs % 86400) / 3600);
  const m = Math.floor((abs % 3600) / 60);
  let span;
  if (d > 0) span = h > 0 ? `${d}d ${h}h` : `${d}d`;
  else if (h > 0) span = m > 0 ? `${h}h ${m}m` : `${h}h`;
  else span = `${Math.max(1, m)}m`;
  return diff >= 0 ? `in ${span}` : `${span} ago`;
}

export function classifyStatusGroup(statusName) {
  if (statusName === "Open") return "open";
  if (["Assigned", "Submitted", "Disputed"].includes(statusName)) return "in_progress";
  if (["Accepted", "Refunded", "Resolved", "Cancelled"].includes(statusName)) return "settled";
  return "other";
}

export function filterTasks(tasks, { statusFilter = "all", query = "" } = {}) {
  const q = query.trim().toLowerCase();
  return tasks.filter((t) => {
    if (statusFilter !== "all") {
      if (["open", "in_progress", "settled"].includes(statusFilter)) {
        if (classifyStatusGroup(t.statusName) !== statusFilter) return false;
      } else if (t.statusName.toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
    }
    if (!q) return true;
    const haystack = [
      t.id.toString(),
      `#${t.id}`,
      t.statusName,
      t.poster,
      t.worker,
      t.specHash,
      t.resultHash,
      t.postTx || "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

function isRetryableRpcError(errObj) {
  if (!errObj) return false;
  const msg = String(errObj.message || "").toLowerCase();
  return (
    errObj.code === -32011 ||
    errObj.code === -32005 ||
    errObj.code === -32016 ||
    errObj.code === 429 ||
    msg.includes("rate limit") ||
    msg.includes("request limit") ||
    msg.includes("too many requests") ||
    msg.includes("timeout")
  );
}

export function createRpcClient({
  primaryRpc = DEFAULT_RPCS[0],
  fallbackRpcs = DEFAULT_RPCS.slice(1),
  fetchImpl = globalThis.fetch,
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
  maxRetries = 2,
  baseDelayMs = 250,
} = {}) {
  const endpoints = Array.from(
    new Set([primaryRpc, ...fallbackRpcs].map((u) => (u || "").trim()).filter(Boolean))
  );
  if (endpoints.length === 0) throw new Error("At least one RPC URL is required.");

  let activeRpc = endpoints[0];
  let requestCounter = 0;

  async function postBatch(url, calls) {
    const payload = calls.map((c, idx) => ({
      jsonrpc: "2.0",
      id: idx + 1,
      method: c.method,
      params: c.params ?? [],
    }));
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.status === 429 || res.status >= 500) {
      const err = new Error(`HTTP ${res.status} from ${url}`);
      err.retryable = true;
      throw err;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    const json = await res.json();
    const arr = Array.isArray(json) ? json : [json];
    arr.sort((a, b) => Number(a.id) - Number(b.id));
    if (arr.length !== calls.length) {
      throw new Error(`Batch length mismatch from ${url}: expected ${calls.length}, got ${arr.length}`);
    }
    for (const item of arr) {
      if (item.error) {
        const err = new Error(`RPC ${item.error.code ?? ""}: ${item.error.message || "Unknown RPC error"}`);
        err.rpcError = item.error;
        err.retryable = isRetryableRpcError(item.error);
        throw err;
      }
    }
    return arr.map((item) => item.result);
  }

  async function batch(calls, { preferredUrls = null } = {}) {
    if (calls.length === 0) return [];
    const order = preferredUrls
      ? Array.from(new Set([...preferredUrls, ...endpoints]))
      : [activeRpc, ...endpoints.filter((u) => u !== activeRpc)];

    const errors = [];
    for (const url of order) {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          requestCounter++;
          const out = await postBatch(url, calls);
          if (!preferredUrls) activeRpc = url;
          return out;
        } catch (err) {
          errors.push(`${url} (try ${attempt + 1}): ${err.message}`);
          if (attempt < maxRetries && err.retryable) {
            await sleepImpl(baseDelayMs * 2 ** attempt);
            continue;
          }
          break;
        }
      }
    }
    throw new Error(`All Base RPC endpoints failed:\n${errors.join("\n")}`);
  }

  return {
    endpoints,
    getActiveRpc: () => activeRpc,
    getRequestCount: () => requestCounter,
    batch,
  };
}

function ethCall(to, data) {
  return { method: "eth_call", params: [{ to, data }, "latest"] };
}

/**
 * Estimates Base block numbers for postedAt timestamps using two real blocks
 * (adapts to Base's ~0.2s flashblock cadence automatically), groups nearby tasks
 * into clusters, calibrates each cluster in one batch, and fetches TaskPosted
 * logs in <= 45,000-block bounded chunks without hammering RPCs.
 */
async function recoverTaskPostedLogs(rpcClient, tasks, headBlock, headTimestamp) {
  const withTime = tasks.filter((t) => t.postedAt > 0n);
  if (withTime.length === 0) return new Map();

  // Sample an older block (~300k blocks back) to measure actual seconds/block.
  const sampleBlock = Math.max(1, headBlock - 300_000);
  const [sampleRes] = await rpcClient.batch([
    { method: "eth_getBlockByNumber", params: ["0x" + sampleBlock.toString(16), false] },
  ]);
  const sampleTs = Number(BigInt(sampleRes.timestamp));
  const secPerBlock = Math.max(0.05, (headTimestamp - sampleTs) / Math.max(1, headBlock - sampleBlock));

  // Estimate block for each task and cluster tasks within 30,000 estimated blocks.
  const estimated = withTime
    .map((t) => {
      const posted = Number(t.postedAt);
      const dt = Math.max(0, headTimestamp - posted);
      return {
        posted,
        estBlock: Math.max(1, Math.round(headBlock - dt / secPerBlock)),
      };
    })
    .sort((a, b) => a.estBlock - b.estBlock);

  const clusters = [];
  for (const item of estimated) {
    const last = clusters[clusters.length - 1];
    if (!last || item.estBlock - last.minEst > 30_000) {
      clusters.push({
        minEst: item.estBlock,
        maxEst: item.estBlock,
        minPosted: item.posted,
        maxPosted: item.posted,
      });
    } else {
      last.maxEst = item.estBlock;
      last.maxPosted = Math.max(last.maxPosted, item.posted);
    }
  }

  // Calibrate every cluster's starting block in a single batched RPC request.
  const anchorBlocks = await rpcClient.batch(
    clusters.map((c) => ({
      method: "eth_getBlockByNumber",
      params: ["0x" + c.minEst.toString(16), false],
    }))
  );

  // Build <= 45,000-block log queries covering each calibrated cluster (safe for PublicNode 50k limit)
  const logCalls = [];
  clusters.forEach((c, idx) => {
    const anchorTs = Number(BigInt(anchorBlocks[idx].timestamp));
    const driftBlocks = Math.round((anchorTs - c.minPosted) / secPerBlock);
    const calibratedStart = Math.max(1, c.minEst - driftBlocks - 3_000);
    const span = Math.max(6_000, Math.round((c.maxPosted - c.minPosted) / secPerBlock) + 6_000);
    for (let from = calibratedStart; from <= calibratedStart + span; from += 45_000) {
      const to = Math.min(headBlock, from + 44_999);
      logCalls.push({
        method: "eth_getLogs",
        params: [
          {
            address: CONTRACT_ADDRESS,
            topics: [TASK_POSTED_TOPIC],
            fromBlock: "0x" + from.toString(16),
            toBlock: "0x" + to.toString(16),
          },
        ],
      });
    }
  });

  // Prefer PublicNode for eth_getLogs (allows 50k range, avoids mainnet.base.org -32011)
  const logOrder = [
    ...rpcClient.endpoints.filter((u) => u.includes("publicnode")),
    ...rpcClient.endpoints.filter((u) => !u.includes("publicnode")),
  ];
  const map = new Map();
  for (let i = 0; i < logCalls.length; i += 8) {
    const logBatches = await rpcClient.batch(logCalls.slice(i, i + 8), { preferredUrls: logOrder });
    for (const list of logBatches) {
      for (const rawLog of list || []) {
        const decoded = decodeTaskPostedLog(rawLog);
        if (decoded) map.set(decoded.taskId.toString(), decoded);
      }
    }
  }
  return map;
}

export async function loadBoardData(rpcClient) {
  // Batch 1: contract metadata + chain/block state in 1 HTTP round trip
  const metaResults = await rpcClient.batch([
    { method: "eth_chainId", params: [] },
    { method: "eth_getBlockByNumber", params: ["latest", false] },
    ethCall(CONTRACT_ADDRESS, SELECTORS.VERSION),
    ethCall(CONTRACT_ADDRESS, SELECTORS.nextTaskId),
    ethCall(CONTRACT_ADDRESS, SELECTORS.totalEscrowed),
    ethCall(CONTRACT_ADDRESS, SELECTORS.feeBps),
    ethCall(CONTRACT_ADDRESS, SELECTORS.maxTaskAmount),
    ethCall(CONTRACT_ADDRESS, SELECTORS.maxTotalEscrowed),
    ethCall(CONTRACT_ADDRESS, SELECTORS.newTasksPaused),
    ethCall(CONTRACT_ADDRESS, SELECTORS.reviewWindow),
  ]);

  const chainId = Number(BigInt(metaResults[0]));
  if (chainId !== BASE_CHAIN_ID) {
    throw new Error(`Expected Base mainnet (${BASE_CHAIN_ID}), but RPC returned chainId ${chainId}.`);
  }

  const latestBlock = metaResults[1];
  const blockNumber = Number(BigInt(latestBlock.number));
  const blockTimestamp = Number(BigInt(latestBlock.timestamp));

  const config = {
    contractAddress: CONTRACT_ADDRESS,
    usdcAddress: USDC_ADDRESS,
    chainId,
    blockNumber,
    blockTimestamp,
    version: decodeString(metaResults[2]),
    nextTaskId: decodeUint(metaResults[3]),
    totalEscrowed: decodeUint(metaResults[4]),
    feeBps: Number(decodeUint(metaResults[5])),
    maxTaskAmount: decodeUint(metaResults[6]),
    maxTotalEscrowed: decodeUint(metaResults[7]),
    newTasksPaused: decodeBool(metaResults[8]),
    reviewWindowSeconds: Number(decodeUint(metaResults[9])),
  };

  // Batch 2: fetch all tasks [1 .. nextTaskId - 1] in chunks of 20
  const taskIds = [];
  for (let id = 1n; id < config.nextTaskId; id++) taskIds.push(id);

  const tasks = [];
  for (let i = 0; i < taskIds.length; i += 20) {
    const slice = taskIds.slice(i, i + 20);
    const res = await rpcClient.batch(
      slice.map((id) => ethCall(CONTRACT_ADDRESS, encodeGetTaskCall(id)))
    );
    res.forEach((hex, idx) => {
      tasks.push(decodeTaskStruct(slice[idx], hex));
    });
  }

  // Batch 3: recover TaskPosted amounts/txs for settled tasks without breaking if logs are blocked
  let logsRecovered = false;
  let logsWarning = null;
  if (tasks.length > 0) {
    try {
      const postedMap = await recoverTaskPostedLogs(rpcClient, tasks, blockNumber, blockTimestamp);
      for (const task of tasks) {
        const posted = postedMap.get(task.id.toString());
        if (posted) {
          task.postedAmount = posted.amount;
          task.postTx = posted.transactionHash;
          task.postBlock = posted.blockNumber;
        } else {
          task.postedAmount = task.amount > 0n ? task.amount : null;
          task.postTx = null;
          task.postBlock = null;
        }
      }
      logsRecovered = postedMap.size > 0;
    } catch (err) {
      logsWarning = err.message;
      for (const task of tasks) {
        task.postedAmount = task.amount > 0n ? task.amount : null;
        task.postTx = null;
        task.postBlock = null;
      }
    }
  }

  return {
    config,
    tasks,
    activeRpc: rpcClient.getActiveRpc(),
    rpcCalls: rpcClient.getRequestCount(),
    logsRecovered,
    logsWarning,
  };
}

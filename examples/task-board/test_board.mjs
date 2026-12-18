import test from "node:test";
import assert from "node:assert/strict";
import {
  BASE_CHAIN_ID,
  CONTRACT_ADDRESS,
  SELECTORS,
  createRpcClient,
  decodeString,
  decodeTaskPostedLog,
  decodeTaskStruct,
  encodeGetTaskCall,
  filterTasks,
  formatRelative,
  formatUsdc,
  formatUtc,
  loadBoardData,
} from "./board.js";

function encodeWordHex(val) {
  return BigInt(val).toString(16).padStart(64, "0");
}

function encodeAddrWord(addr) {
  return addr.replace(/^0x/, "").toLowerCase().padStart(64, "0");
}

function encodeAbiString(text) {
  const bytes = new TextEncoder().encode(text);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64 || 64, "0");
  return "0x" + encodeWordHex(32) + encodeWordHex(bytes.length) + padded;
}

function buildGetTaskWordHex(fields) {
  return (
    "0x" +
    encodeAddrWord(fields.poster) +
    encodeAddrWord(fields.worker) +
    encodeWordHex(fields.amount) +
    encodeWordHex(fields.deadline) +
    encodeWordHex(fields.postedAt) +
    encodeWordHex(fields.submittedAt) +
    encodeWordHex(fields.feeBpsSnapshot) +
    encodeWordHex(fields.status) +
    fields.specHash.replace(/^0x/, "") +
    fields.resultHash.replace(/^0x/, "") +
    fields.disputeReasonHash.replace(/^0x/, "")
  );
}

test("encodeGetTaskCall builds selector + 32-byte uint256", () => {
  assert.equal(
    encodeGetTaskCall(4n),
    "0x1d65e77e0000000000000000000000000000000000000000000000000000000000000004"
  );
});

test("decodeString & decodeTaskStruct decode ABI payloads accurately", () => {
  assert.equal(decodeString(encodeAbiString("SICEscrow-0.3.0")), "SICEscrow-0.3.0");

  const raw = buildGetTaskWordHex({
    poster: "0xBFCa846b085C94C490488d036735ce903da2FaAa",
    worker: "0x1088eB47B6FB18160c68BE204C1e628c3fD4e8F1",
    amount: 5_000_000n,
    deadline: 1797694408n,
    postedAt: 1796484851n,
    submittedAt: 1796529558n,
    feeBpsSnapshot: 50n,
    status: 1n,
    specHash: "0x" + "aa".repeat(32),
    resultHash: "0x" + "00".repeat(32),
    disputeReasonHash: "0x" + "00".repeat(32),
  });

  const task = decodeTaskStruct(3n, raw);
  assert.equal(task.id, 3n);
  assert.equal(task.statusName, "Open");
  assert.equal(task.amount, 5_000_000n);
  assert.equal(task.feeBpsSnapshot, 50);
  assert.equal(task.poster, "0xbfca846b085c94c490488d036735ce903da2faaa");
});

test("decodeTaskPostedLog extracts taskId, amount, and txHash", () => {
  const decoded = decodeTaskPostedLog({
    topics: [
      "0x07de8ee6900cae3cc430b65d983b76e725019e9352ace666ad09cfbafe5c0c96",
      "0x" + encodeWordHex(2n),
      "0x" + encodeAddrWord("0xBFCa846b085C94C490488d036735ce903da2FaAa"),
    ],
    data:
      "0x" +
      encodeWordHex(5_000_000n) +
      encodeWordHex(1797694408n) +
      "bb".repeat(32) +
      encodeWordHex(50n),
    blockNumber: "0x3f64403",
    transactionHash: "0x" + "11".repeat(32),
  });

  assert.equal(decoded.taskId, 2n);
  assert.equal(decoded.amount, 5_000_000n);
  assert.equal(decoded.feeBpsSnapshot, 50);
  assert.equal(decoded.blockNumber, 66470915);
});

test("formatting and filtering helpers handle USDC decimals, relative time, and queries", () => {
  assert.equal(formatUsdc(0n), "0.00");
  assert.equal(formatUsdc(5_000_000n), "5.00");
  assert.equal(formatUsdc(14_925_000n), "14.925");
  assert.equal(formatUtc(1797694408), "2026-12-19 15:33 UTC");
  assert.equal(formatRelative(1000 + 3600 * 26, 1000), "in 1d 2h");
  assert.equal(formatRelative(1000 - 180, 1000), "3m ago");

  const sample = [
    { id: 1n, statusName: "Accepted", poster: "0xaaa", worker: "0xbbb", specHash: "0x111", resultHash: "0x222" },
    { id: 2n, statusName: "Open", poster: "0xccc", worker: "0x000", specHash: "0x333", resultHash: "0x000" },
  ];
  assert.equal(filterTasks(sample, { statusFilter: "open" }).length, 1);
  assert.equal(filterTasks(sample, { statusFilter: "settled" }).length, 1);
  assert.equal(filterTasks(sample, { query: "#2" })[0].id, 2n);
});

test("createRpcClient retries 429 and fails over on JSON-RPC -32011 rate limit", async () => {
  let primaryHits = 0;
  const mockFetch = async (url, init) => {
    const calls = JSON.parse(init.body);
    if (url === "https://primary.invalid") {
      primaryHits++;
      if (primaryHits === 1) {
        return { ok: false, status: 429 };
      }
      return {
        ok: true,
        status: 200,
        json: async () =>
          calls.map((c) => ({ jsonrpc: "2.0", id: c.id, error: { code: -32011, message: "request limit reached" } })),
      };
    }

    return {
      ok: true,
      status: 200,
      json: async () =>
        calls.map((c) => {
          if (c.method === "eth_chainId") return { jsonrpc: "2.0", id: c.id, result: "0x" + BASE_CHAIN_ID.toString(16) };
          if (c.method === "eth_getBlockByNumber") {
            return { jsonrpc: "2.0", id: c.id, result: { number: "0x446bb57", timestamp: "0x6b22c100" } };
          }
          if (c.method === "eth_getLogs") return { jsonrpc: "2.0", id: c.id, result: [] };
          const data = c.params[0].data;
          if (data === SELECTORS.VERSION) return { jsonrpc: "2.0", id: c.id, result: encodeAbiString("SICEscrow-0.3.0") };
          if (data === SELECTORS.nextTaskId) return { jsonrpc: "2.0", id: c.id, result: "0x" + encodeWordHex(2n) };
          if (data === encodeGetTaskCall(1n)) {
            return {
              jsonrpc: "2.0",
              id: c.id,
              result: buildGetTaskWordHex({
                poster: CONTRACT_ADDRESS,
                worker: "0x" + "00".repeat(20),
                amount: 15_000_000n,
                deadline: 1800000000n,
                postedAt: 1797500000n,
                submittedAt: 0n,
                feeBpsSnapshot: 50n,
                status: 1n,
                specHash: "0x" + "ab".repeat(32),
                resultHash: "0x" + "00".repeat(32),
                disputeReasonHash: "0x" + "00".repeat(32),
              }),
            };
          }
          return { jsonrpc: "2.0", id: c.id, result: "0x" + encodeWordHex(0n) };
        }),
    };
  };

  const client = createRpcClient({
    primaryRpc: "https://primary.invalid",
    fallbackRpcs: ["https://fallback-publicnode.valid"],
    fetchImpl: mockFetch,
    sleepImpl: async () => {},
    maxRetries: 1,
  });

  const board = await loadBoardData(client);
  assert.equal(primaryHits, 2);
  assert.equal(board.activeRpc, "https://fallback-publicnode.valid");
  assert.equal(board.config.version, "SICEscrow-0.3.0");
  assert.equal(board.tasks.length, 1);
  assert.equal(board.tasks[0].statusName, "Open");
  assert.equal(board.tasks[0].postedAmount, 15_000_000n);
});

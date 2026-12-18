import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { assertChainSafety, isMainnetAllowed, parseDemoOptions, redactKeys } from "./agent-demo.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

describe("examples/agent-demo safety guarantees", () => {
  test("defaults to dry-run without explicit --execute or SIC_ALLOW_WRITES", () => {
    const opts = parseDemoOptions([], {});
    assert.equal(opts.dryRun, true);
    assert.equal(opts.useAssignFlow, true);
    assert.equal(opts.useFinalize, false);
  });

  test("enables writes only when --execute or SIC_ALLOW_WRITES=true", () => {
    assert.equal(parseDemoOptions(["--execute"], {}).dryRun, false);
    assert.equal(parseDemoOptions([], { SIC_ALLOW_WRITES: "true" }).dryRun, false);
  });

  test("refuses Base mainnet (8453) unless SIC_MAINNET=true", () => {
    assert.equal(isMainnetAllowed({}), false);
    assert.throws(() => assertChainSafety(8453, {}), /SIC_MAINNET=true/);
    assert.doesNotThrow(() => assertChainSafety(8453, { SIC_MAINNET: "true" }));
    assert.doesNotThrow(() => assertChainSafety(84532, {}));
    assert.doesNotThrow(() => assertChainSafety(31337, {}));
  });

  test("redacts poster and worker private keys from logs/errors", () => {
    const fakeKey = "0x1111111111111111111111111111111111111111111111111111111111111111";
    const cleaned = redactKeys(`failed using key ${fakeKey}`, [fakeKey]);
    assert.equal(cleaned.includes("11111111"), false);
    assert.equal(cleaned.includes("[redacted]"), true);
  });

  test("README uses placeholder keys only and documents mainnet opt-in", () => {
    const readme = readFileSync(path.join(HERE, "README.md"), "utf8");
    assert.equal(readme.includes("SIC_MAINNET=true"), true);
    assert.equal(readme.includes("0xYOUR_POSTER_PRIVATE_KEY"), true);
    assert.equal(readme.includes("0xYOUR_WORKER_PRIVATE_KEY"), true);
  });
});

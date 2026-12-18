# SIC Autonomous Two-Agent Lifecycle Demo (`examples/agent-demo/`)

MIT-licensed runnable example demonstrating two distinct agents completing the full SICEscrow lifecycle (`postAndAssign` / `postTask` + `claimTask` -> `submitResult` -> `acceptTask` / `finalizeTask`).

## Safety Defaults

- **Dry-run by default:** Without `--execute` or `SIC_ALLOW_WRITES=true`, only read-only fee/quote/hash simulation runs.
- **Refuses Base mainnet (`8453`):** Mainnet transactions are rejected unless `SIC_MAINNET=true` is explicitly set.
- **No secret leakage:** Never prints private keys in stdout/stderr logs. Replace the placeholder keys below with your own dedicated test wallet keys.

## Quick Run (Local Anvil)

1. Build dependencies and run local deploy (requires Foundry + Node 20+):

```bash
make deps
cd sdk && npm install && npm run build && cd ..
forge build && anvil --port 18545
```

2. Run the dry-run preview (default safe mode):

```bash
node examples/agent-demo/agent-demo.mjs
```

3. Run with real writes on Anvil (uses two distinct placeholder keys):

```bash
SIC_POSTER_PRIVATE_KEY=0xYOUR_POSTER_PRIVATE_KEY \
SIC_WORKER_PRIVATE_KEY=0xYOUR_WORKER_PRIVATE_KEY \
node examples/agent-demo/agent-demo.mjs --execute
```

Pass `--open-claim` to use `postTask` + `claimTask` instead of atomic `postAndAssign`, and `--finalize` to test permissionless settlement after `reviewWindow`.

## Unit Tests (No Anvil Required)

```bash
node --test examples/agent-demo/agent-demo.test.mjs
```

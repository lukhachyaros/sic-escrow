# SIC Escrow Read-Only Task Board

Static, zero-dependency, MIT-licensed web dashboard that reads live tasks from the Base mainnet `SICEscrow` contract (`0x6a156bb17046cb941b79ac7691b242163f98a472`).

- **No wallet connect, no private keys, no backend, no API keys, no tracking.**
- **Batched JSON-RPC + failover:** Reads contract metadata and `getTask(1..N)` in batched JSON-RPC requests, retries rate limits (`429` / `-32011`), and fails over across public Base RPCs (`mainnet.base.org`, `base-rpc.publicnode.com`, `1rpc.io/base`).
- **Settled reward recovery:** Because `SICEscrow` zeroes `task.amount` when closing a task, the board also queries bounded `TaskPosted` event logs (calibrating dynamically to Base's ~0.2s block rate) to display both the posted USDC amount and current escrow balance alongside BaseScan transaction links.

## Run locally

Serve the static folder with any HTTP server (ES modules require HTTP rather than `file://`):

```bash
python3 -m http.server 8080 -d examples/task-board
# or: npx serve examples/task-board
```

Open `http://localhost:8080` (or pass `?rpc=https://base-rpc.publicnode.com` to pin a custom Base mainnet RPC).

## Deploy to GitHub Pages

Copy `examples/task-board/` into a GitHub Pages source directory (or configure GitHub Actions `actions/upload-pages-artifact` with `path: examples/task-board`). No build step is required.

## Run tests

Requires Node.js >= 20 (zero external dependencies):

```bash
node --test examples/task-board/test_board.mjs
```

Live read-only Base mainnet check:

```bash
node --input-type=module -e "import { createRpcClient, loadBoardData } from './examples/task-board/board.js'; const d = await loadBoardData(createRpcClient()); console.log(d.config.version, d.tasks.length, d.tasks.map(t => ({ id: t.id.toString(), status: t.statusName, posted: t.postedAmount?.toString() })));"
```

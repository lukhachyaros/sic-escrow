import {
  BASESCAN_BASE,
  DEFAULT_RPCS,
  classifyStatusGroup,
  createRpcClient,
  filterTasks,
  formatRelative,
  formatUsdc,
  formatUtc,
  isValidHexAddress,
  isValidHexHash,
  isZeroAddress,
  isZeroHash,
  loadBoardData,
  shortHex,
} from "./board.js";

const els = {
  versionBadge: document.getElementById("version-badge"),
  pauseBadge: document.getElementById("pause-badge"),
  metaTvl: document.getElementById("meta-tvl"),
  metaCaps: document.getElementById("meta-caps"),
  metaCount: document.getElementById("meta-count"),
  rpcForm: document.getElementById("rpc-form"),
  rpcInput: document.getElementById("rpc-input"),
  rpcStatus: document.getElementById("rpc-status"),
  filterPills: document.getElementById("filter-pills"),
  searchInput: document.getElementById("search-input"),
  errorBanner: document.getElementById("error-banner"),
  errorText: document.getElementById("error-text"),
  retryBtn: document.getElementById("retry-btn"),
  warningBanner: document.getElementById("warning-banner"),
  taskList: document.getElementById("task-list"),
};

const state = {
  data: null,
  statusFilter: "all",
  query: "",
  loading: false,
};

function getInitialRpc() {
  const params = new URLSearchParams(window.location.search);
  const paramRpc = params.get("rpc")?.trim();
  if (paramRpc && /^https?:\/\//i.test(paramRpc)) return paramRpc;
  return DEFAULT_RPCS[0];
}

function makeLink(href, label, extraClass = "link mono") {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.className = extraClass;
  a.textContent = label;
  return a;
}

function makeField(label, valueNodeOrText) {
  const wrap = document.createElement("div");
  const lbl = document.createElement("span");
  lbl.className = "field-label";
  lbl.textContent = label;
  wrap.appendChild(lbl);

  if (typeof valueNodeOrText === "string") {
    const val = document.createElement("span");
    val.className = "mono";
    val.textContent = valueNodeOrText;
    wrap.appendChild(val);
  } else {
    wrap.appendChild(valueNodeOrText);
  }
  return wrap;
}

function statusBadgeClass(statusName) {
  const group = classifyStatusGroup(statusName);
  if (group === "open") return "status-badge status-open";
  if (group === "in_progress") return "status-badge status-progress";
  return "status-badge status-settled";
}

function renderTaskCard(task) {
  const card = document.createElement("article");
  card.className = `task-card${task.statusName === "Open" ? " is-open" : ""}`;

  const head = document.createElement("div");
  head.className = "task-head";

  const titleGroup = document.createElement("div");
  titleGroup.className = "task-title-group";

  const idEl = document.createElement("span");
  idEl.className = "task-id";
  idEl.textContent = `Task #${task.id}`;
  titleGroup.appendChild(idEl);

  const badge = document.createElement("span");
  badge.className = statusBadgeClass(task.statusName);
  badge.textContent = task.statusName;
  titleGroup.appendChild(badge);

  if (task.postTx && isValidHexHash(task.postTx)) {
    titleGroup.appendChild(makeLink(`${BASESCAN_BASE}/tx/${task.postTx}`, "Post Tx ↗", "link"));
  }

  const amountBox = document.createElement("div");
  amountBox.className = "amount-box";
  const primary = document.createElement("div");
  primary.className = "amount-primary";
  const postedLabel =
    task.postedAmount !== null ? `${formatUsdc(task.postedAmount)} USDC` : "Posted (log unavailable)";
  primary.textContent = postedLabel;

  const sub = document.createElement("div");
  sub.className = "amount-sub";
  sub.textContent =
    task.amount > 0n
      ? `In escrow: ${formatUsdc(task.amount)} USDC · Fee ${task.feeBpsSnapshot} bps`
      : `Escrow balance: 0.00 USDC · Fee ${task.feeBpsSnapshot} bps`;

  amountBox.append(primary, sub);
  head.append(titleGroup, amountBox);
  card.appendChild(head);

  const grid = document.createElement("div");
  grid.className = "task-grid";

  const posterNode = isValidHexAddress(task.poster)
    ? makeLink(`${BASESCAN_BASE}/address/${task.poster}`, shortHex(task.poster))
    : task.poster;
  grid.appendChild(makeField("Poster", posterNode));

  const workerNode = isZeroAddress(task.worker)
    ? "Unassigned"
    : isValidHexAddress(task.worker)
      ? makeLink(`${BASESCAN_BASE}/address/${task.worker}`, shortHex(task.worker))
      : task.worker;
  grid.appendChild(makeField("Worker", workerNode));

  const deadlineText = `${formatUtc(task.deadline)} (${formatRelative(task.deadline)})`;
  grid.appendChild(makeField("Deadline", deadlineText));

  grid.appendChild(makeField("Posted", `${formatUtc(task.postedAt)} (${formatRelative(task.postedAt)})`));
  grid.appendChild(makeField("Spec Hash", shortHex(task.specHash, 10, 6)));

  const resultVal = isZeroHash(task.resultHash) ? "—" : shortHex(task.resultHash, 10, 6);
  grid.appendChild(makeField("Result Hash", resultVal));

  card.appendChild(grid);
  return card;
}

function renderTasks() {
  els.taskList.textContent = "";
  if (!state.data) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = state.loading ? "Reading tasks from Base mainnet…" : "No data loaded.";
    els.taskList.appendChild(empty);
    return;
  }

  const visible = filterTasks(state.data.tasks, {
    statusFilter: state.statusFilter,
    query: state.query,
  });

  if (visible.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No tasks match the current filter.";
    els.taskList.appendChild(empty);
    return;
  }

  // Show open tasks first, then newest task ids first
  const sorted = [...visible].sort((a, b) => {
    const aOpen = a.statusName === "Open" ? 0 : 1;
    const bOpen = b.statusName === "Open" ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    return Number(b.id - a.id);
  });

  for (const task of sorted) {
    els.taskList.appendChild(renderTaskCard(task));
  }
}

function renderMeta(data) {
  const { config, tasks, activeRpc, rpcCalls, logsWarning } = data;
  els.versionBadge.textContent = config.version;
  els.versionBadge.className = "pill pill-ok";

  els.pauseBadge.textContent = config.newTasksPaused ? "New Tasks Paused" : "Accepting Tasks";
  els.pauseBadge.className = `pill ${config.newTasksPaused ? "pill-warn" : "pill-ok"}`;

  els.metaTvl.textContent = `${formatUsdc(config.totalEscrowed)} USDC`;
  els.metaCaps.textContent = `${(config.feeBps / 100).toFixed(2)}% · Max ${formatUsdc(config.maxTaskAmount)} / ${formatUsdc(config.maxTotalEscrowed)} USDC`;
  els.metaCount.textContent = `${tasks.length} tasks · Block #${config.blockNumber.toLocaleString()}`;
  els.rpcStatus.textContent = `Connected via ${activeRpc} (${rpcCalls} batched RPC call${rpcCalls === 1 ? "" : "s"}).`;

  if (logsWarning) {
    els.warningBanner.textContent = `Note: TaskPosted log lookup fallback used (${logsWarning}). Settled tasks may show 0.00 current escrow balance.`;
    els.warningBanner.classList.remove("hidden");
  } else {
    els.warningBanner.classList.add("hidden");
  }
}

async function refresh() {
  state.loading = true;
  els.errorBanner.classList.add("hidden");
  renderTasks();

  const primaryRpc = els.rpcInput.value.trim() || DEFAULT_RPCS[0];
  const fallbackRpcs = DEFAULT_RPCS.filter((u) => u !== primaryRpc);
  const client = createRpcClient({ primaryRpc, fallbackRpcs });

  try {
    const data = await loadBoardData(client);
    state.data = data;
    state.loading = false;
    renderMeta(data);
    renderTasks();
  } catch (err) {
    state.loading = false;
    els.errorText.textContent = err.message;
    els.errorBanner.classList.remove("hidden");
    els.rpcStatus.textContent = "RPC read failed.";
    renderTasks();
  }
}

els.rpcForm.addEventListener("submit", (e) => {
  e.preventDefault();
  refresh();
});

els.retryBtn.addEventListener("click", () => {
  refresh();
});

els.filterPills.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-filter]");
  if (!btn) return;
  state.statusFilter = btn.dataset.filter;
  for (const el of els.filterPills.querySelectorAll(".filter-btn")) {
    el.classList.toggle("active", el === btn);
  }
  renderTasks();
});

els.searchInput.addEventListener("input", (e) => {
  state.query = e.target.value;
  renderTasks();
});

els.rpcInput.value = getInitialRpc();
refresh();

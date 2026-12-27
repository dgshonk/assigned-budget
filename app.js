const KEY = "assigned-budget-v3";
const money = n => (n < 0 ? "-" : "") + "$" + Math.abs(Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const uid = () => Math.random().toString(36).slice(2, 10);
const MONTHS = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

const DEFAULT_CATS = [
  ["inc-pay", "Income", "Paycheck", "income"],
  ["inc-bank", "Income", "Transfers in", "income"],
  ["inc-misc", "Income", "Other income", "income"],
  ["inc-other", "Side business", "Revenue", "income"],
  ["domanic", "Side business", "Restock, Domanic Hall", "expense"],
  ["give", "Giving", "Giving", "expense"],
  ["save-b", "Saving", "Buffer", "expense"],
  ["house", "Housing", "Rent", "expense"],
  ["util", "Housing", "Utilities", "expense"],
  ["phone", "Housing", "Phone", "expense"],
  ["gas", "Transport", "Gas", "expense"],
  ["groc", "Food", "Groceries", "expense"],
  ["out", "Food", "Eating out", "expense"],
  ["home", "Personal", "Household and cash", "expense"],
  ["subs", "Personal", "Subscriptions", "expense"],
  ["debt", "Debt", "Cash App loans and overdraft", "expense"],
  ["invest", "Saving", "Investments", "expense"],
  ["xfer", "Internal", "Moved inside Cash App", "internal"]
];

function defaultRules() {
  return [
    { id: "d", pattern: "domanic hall", categoryId: "domanic", exclude: false },
    { id: "g", pattern: "speedway|marathon|casey|shell|sunoco|bp\\b|circle k|pilot", categoryId: "gas", exclude: false },
    { id: "gr", pattern: "wal mart|walmart|wm supercenter|dollar general|kroger|meijer|aldi|iga", categoryId: "groc", exclude: false },
    { id: "o", pattern: "steak|mcdonald|taco|wendy|arbys|hardee|dairy queen|doordash|burger king|kfc", categoryId: "out", exclude: false },
    { id: "s", pattern: "xbox|patreon|netflix|spotify|hulu|disney|icloud|apple.com/bill", categoryId: "subs", exclude: false },
    { id: "p", pattern: "dailypay|osl retail|direct deposit|direct dep|payroll", categoryId: "inc-pay", exclude: false },
    { id: "debt", pattern: "loan repayment|loan drawdown|overdraft", categoryId: "debt", exclude: false },
    { id: "save", pattern: "to savings|from savings|paycheck: transfer to savings|from spending|to spending", categoryId: "xfer", exclude: true },
    { id: "inv", pattern: "cash invest|bitcoin|\\bbtc\\b|stock buy|stock sale", categoryId: "invest", exclude: false },
    { id: "bank", pattern: "bancorp|standard transfer", categoryId: "inc-bank", exclude: false }
  ];
}

let state = migrate(load());
let tab = "plan";
let planFilter = "all";
let activityQuery = state.filter || "";
save();

function blank() {
  const now = new Date();
  return {
    month: now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0"),
    cats: DEFAULT_CATS.map(([id, group, name, kind]) => ({ id, group, name, kind, plan: {} })),
    tx: [],
    rules: defaultRules(),
    filter: ""
  };
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && (s.tx || s.cats)) return s;
  } catch (e) {}
  return blank();
}

function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

function kindOf(c) {
  if (!c) return "expense";
  if (c.kind) return c.kind;
  if (c.id === "inc-pay" || c.id === "inc-other" || c.id === "inc-bank" || c.id === "inc-misc") return "income";
  if (c.id === "xfer") return "internal";
  return "expense";
}

function isIncome(id) {
  return kindOf(state.cats.find(c => c.id === id)) === "income";
}

function isInternalCat(id) {
  return kindOf(state.cats.find(c => c.id === id)) === "internal";
}

function migrate(raw) {
  const s = raw && typeof raw === "object" ? raw : blank();
  if (!s.month) {
    const now = new Date();
    s.month = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
  }
  if (!Array.isArray(s.cats)) s.cats = [];
  if (!Array.isArray(s.tx)) s.tx = [];
  if (!Array.isArray(s.rules)) s.rules = [];

  const have = new Set(s.cats.map(c => c.id));
  const restored = [];
  for (const [id, group, name, kind] of DEFAULT_CATS) {
    if (!have.has(id)) restored.push({ id, group, name, kind, plan: {} });
  }
  if (restored.length) {
    const ordered = [];
    const existing = new Map(s.cats.map(c => [c.id, c]));
    const seen = new Set();
    for (const [id] of DEFAULT_CATS) {
      if (existing.has(id)) ordered.push(existing.get(id));
      else {
        const add = restored.find(c => c.id === id);
        if (add) ordered.push(add);
      }
      seen.add(id);
    }
    for (const c of s.cats) if (!seen.has(c.id)) ordered.push(c);
    s.cats = ordered;
  }

  for (const c of s.cats) {
    if (!c.plan || typeof c.plan !== "object") c.plan = {};
    if (!c.kind) c.kind = kindOf(c);
    if (!c.group) c.group = "Personal";
    if (!c.name) c.name = c.id;
  }

  const ruleIds = new Set(s.rules.map(r => r.id));
  const patterns = new Set(s.rules.map(r => String(r.pattern || "").toLowerCase()));
  for (const rule of defaultRules()) {
    if (!ruleIds.has(rule.id) && !patterns.has(String(rule.pattern).toLowerCase())) s.rules.push(rule);
  }

  s.tx = s.tx.map(t => ({
    id: t.id || uid(),
    date: t.date || "",
    payee: t.payee || "Unknown",
    memo: t.memo || "",
    amount: Number(t.amount) || 0,
    fee: Number(t.fee) || 0,
    feeIncluded: !!t.feeIncluded,
    source: t.source || "Saved",
    account: t.account || "",
    type: t.type || "",
    categoryId: t.categoryId || ((Number(t.amount) || 0) > 0 ? "inc-misc" : "home"),
    excluded: !!t.excluded,
    savings: !!t.savings,
    matched: !!t.matched
  }));
  if (typeof s.filter !== "string") s.filter = "";
  return s;
}

function monthOf(d) { return (d || "").slice(0, 7); }
function active(m) { return state.tx.filter(t => monthOf(t.date) === m && !t.excluded); }
function extraFee(t) { return t.feeIncluded ? 0 : (Number(t.fee) || 0); }
function cashIn(m) { return active(m).filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0); }
function cashOut(m) { return active(m).filter(t => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount) + extraFee(t), 0); }
function spent(id, m) { return active(m).filter(t => t.categoryId === id && t.amount < 0).reduce((s, t) => s + Math.abs(t.amount) + extraFee(t), 0); }
function received(id, m) { return active(m).filter(t => t.categoryId === id && t.amount > 0).reduce((s, t) => s + t.amount, 0); }
function catName(id) { const c = state.cats.find(x => x.id === id); return c ? c.name : id; }
function plannedIncome(m) { return state.cats.filter(c => kindOf(c) === "income").reduce((s, c) => s + Number(c.plan[m] || 0), 0); }
function plannedOut(m) { return state.cats.filter(c => kindOf(c) === "expense").reduce((s, c) => s + Number(c.plan[m] || 0), 0); }
function leftToAssign(m) { return plannedIncome(m) - plannedOut(m); }
function overspentTotal(m) {
  return state.cats.filter(c => kindOf(c) === "expense").reduce((s, c) => {
    const plan = Number(c.plan[m] || 0);
    if (plan <= 0) return s;
    return s + Math.max(0, spent(c.id, m) - plan);
  }, 0);
}
function moved(id, m) {
  return state.tx.filter(t => monthOf(t.date) === m && t.categoryId === id).reduce((s, t) => s + Math.abs(t.amount) + extraFee(t), 0);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function textOf(t) {
  return ((t.payee || "") + " " + (t.memo || "") + " " + (t.type || "")).toLowerCase();
}

function isInternal(t) {
  const p = textOf(t);
  if (/canceled|voided/.test(p)) return true;
  if (/instant transfer|atm withdrawal|atm\b|visa debit|mastercard debit/.test(p)) return false;
  return /to savings|from savings|paycheck: transfer to savings|from spending|to spending/.test(p);
}

function matchRule(text) {
  const t = (text || "").toLowerCase();
  for (const rule of state.rules) {
    try {
      if (new RegExp(rule.pattern, "i").test(t)) return rule;
    } catch (e) {}
  }
  return null;
}

function decorate(t) {
  const rule = matchRule((t.payee || "") + " " + (t.memo || "") + " " + (t.type || ""));
  const categoryId = t.categoryId || (rule ? rule.categoryId : (t.amount > 0 ? "inc-misc" : "home"));
  let excluded = t.excluded;
  if (excluded == null) {
    if (t.internal) excluded = true;
    else if (rule) excluded = !!rule.exclude;
    else excluded = isInternalCat(categoryId) || isInternal({ ...t, categoryId });
  }
  return {
    id: t.id || uid(),
    date: t.date,
    payee: t.payee || "Unknown",
    memo: t.memo || "",
    amount: Number(t.amount) || 0,
    fee: Number(t.fee) || 0,
    feeIncluded: !!t.feeIncluded,
    source: t.source || "Import",
    account: t.account || "Cash App",
    type: t.type || "",
    categoryId,
    excluded: !!excluded,
    savings: !!t.savings,
    matched: !!t.matched
  };
}

function yearFromFilename(name) {
  const m = String(name || "").match(/(20\d{2})/);
  return m ? m[1] : String(new Date().getFullYear());
}

function confirmAction(message) {
  return window.confirm(message);
}

function groupsOf() {
  const groups = [];
  for (const c of state.cats) if (!groups.includes(c.group)) groups.push(c.group);
  return groups;
}

function catOptions(selected) {
  return state.cats.map(c => `<option value="${esc(c.id)}" ${c.id === selected ? "selected" : ""}>${esc(c.name)}</option>`).join("");
}

function renderHero() {
  const m = state.month;
  document.getElementById("month").value = m;
  const toAssign = leftToAssign(m);
  const a = document.getElementById("assignNum");
  a.textContent = money(toAssign);
  a.className = "num " + (Math.abs(toAssign) < 0.005 ? "pos" : toAssign > 0 ? "zero" : "neg");
  const planned = plannedIncome(m) > 0 || plannedOut(m) > 0;
  document.getElementById("assignLabel").textContent = !planned ? "Left to assign" : Math.abs(toAssign) < 0.005 ? "Assigned to zero" : toAssign > 0 ? "Left to assign" : "Over-assigned";
  const over = overspentTotal(m);
  const o = document.getElementById("overNum");
  o.textContent = money(-over);
  o.className = "num-sm " + (over > 0.004 ? "neg" : "pos");
  const left = cashIn(m) - cashOut(m);
  const csh = document.getElementById("cashNum");
  csh.textContent = money(left);
  csh.className = "num-sm " + (left < -0.004 ? "neg" : "pos");
  const ignored = state.tx.filter(t => monthOf(t.date) === m && t.excluded).length;
  document.getElementById("heroMeta").textContent =
    "Expected income " + money(plannedIncome(m)) + " · assigned " + money(plannedOut(m)) + " · cash in " + money(cashIn(m)) + " · cash out " + money(cashOut(m)) + " · " + ignored + " internal moves ignored";
}

function render() {
  renderHero();
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  const view = document.getElementById("view");
  if (tab === "plan") view.innerHTML = planView(state.month);
  else if (tab === "activity") view.innerHTML = activityView(state.month);
  else if (tab === "add") view.innerHTML = addView();
  else if (tab === "import") view.innerHTML = importView();
  else if (tab === "insights") view.innerHTML = insightsView(state.month);
  else if (tab === "rules") view.innerHTML = rulesView();
  bind();
}

function planView(m) {
  const groups = groupsOf();
  const overIds = new Set(state.cats.filter(c => kindOf(c) === "expense" && Number(c.plan[m] || 0) > 0 && spent(c.id, m) - Number(c.plan[m] || 0) > 0.004).map(c => c.id));
  const chips = `<div class="chips">
    <button type="button" data-planfilter="all" class="${planFilter === "all" ? "on" : ""}">All</button>
    <button type="button" data-planfilter="over" class="${planFilter === "over" ? "on" : ""}">Overspent</button>
  </div>`;
  const rows = groups.map(g => {
    const cats = state.cats.filter(c => c.group === g && (planFilter !== "over" || overIds.has(c.id)));
    if (!cats.length) return "";
    return `<div class="group">${esc(g)}</div>` + cats.map(c => catRow(c, m)).join("");
  }).join("");
  return `<p class="note">Type expected income, then give every other dollar a job. Left to assign hits $0.00 when every dollar has a job. Side-business restock is inventory, not household profit.</p>
    <div class="row" style="margin:8px 0">
      <button class="primary" id="suggest" type="button">Fill from history</button>
      <button id="balance" type="button">Put leftover in Buffer</button>
    </div>
    ${chips}
    ${rows || `<p class="note">${planFilter === "over" ? "No category is overspent this month." : "No categories yet."}</p>`}
    <div class="card stack">
      <b>Categories</b>
      <p class="note">Add a category or rename one. Custom names stay.</p>
      <input id="newCatName" type="text" placeholder="New category name">
      <input id="newCatGroup" type="text" placeholder="Group, e.g. Food">
      <select id="newCatKind">
        <option value="expense">Spending</option>
        <option value="income">Income</option>
        <option value="internal">Internal / ignored</option>
      </select>
      <button class="primary" id="addCat" type="button">Add category</button>
    </div>`;
}

function catRow(c, m) {
  const plan = Number(c.plan[m] || 0);
  const income = kindOf(c) === "income";
  const internal = kindOf(c) === "internal";
  const used = income ? received(c.id, m) : internal ? moved(c.id, m) : spent(c.id, m);
  const remain = plan - used;
  const pct = plan > 0 ? Math.min(100, Math.round(used / plan * 100)) : 0;
  const hot = !income && !internal && plan > 0 && used > plan;
  let fact;
  if (internal) fact = "Ignored · " + money(used) + " moved";
  else if (income) fact = "Expected " + money(plan) + " · received " + money(used);
  else if (plan <= 0) fact = "Spent " + money(used) + (used > 0 ? " · no plan yet" : "");
  else fact = "Spent " + money(used) + " · " + (remain < -0.004 ? "over " + money(-remain) : "left " + money(remain));
  if (!income && !internal) {
    const back = received(c.id, m);
    if (back > 0) fact += " · back " + money(back);
  }
  return `<div class="cat">
    <div class="cat-row">
      <div class="cat-main">
        <div class="cat-title"><b>${esc(c.name)}</b><button type="button" class="linkish" data-rename="${esc(c.id)}">Rename</button></div>
        <div class="mini">${fact}</div>
        <div class="bar ${hot ? "hot" : ""}"><span style="width:${pct}%"></span></div>
      </div>
      <input class="plan" type="number" step="0.01" data-plan="${esc(c.id)}" value="${plan || ""}" placeholder="${income ? "expected" : "plan"}" ${internal ? "disabled" : ""}>
    </div>
  </div>`;
}

function activityRows(m) {
  const q = (activityQuery || "").toLowerCase();
  return state.tx.filter(t => monthOf(t.date) === m && (!q || (t.payee + " " + (t.memo || "") + " " + catName(t.categoryId)).toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.payee.localeCompare(a.payee));
}

function activityView(m) {
  const rows = activityRows(m);
  return `<input id="filter" type="text" placeholder="Search payee, memo, or category" value="${esc(activityQuery)}">
    <p class="note" id="activityCount">${rows.length} lines this month. Exclude only if the money never left Cash App.</p>
    <div id="activityList">${rows.length ? rows.map(txRow).join("") : `<p class="note">No matching lines this month.</p>`}</div>`;
}

function txRow(t) {
  return `<div class="tx">
    <div class="tx-top">
      <div><b>${esc(t.payee)}</b> <span class="tag">${t.excluded ? "internal" : esc(catName(t.categoryId))}</span>
        <div class="mini">${esc(t.date)} · ${esc(t.memo || t.account || t.source)}${t.savings ? " · savings" : ""}${t.matched ? " · matched" : ""}</div>
      </div>
      <b class="${t.amount < 0 ? "neg" : "pos"}">${money(t.amount)}</b>
    </div>
    <select data-cat="${esc(t.id)}" style="margin-top:6px">${catOptions(t.categoryId)}</select>
    <div class="row" style="margin-top:6px">
      <button type="button" data-ex="${esc(t.id)}">${t.excluded ? "Include" : "Exclude"}</button>
      <button type="button" class="danger" data-del="${esc(t.id)}">Delete</button>
    </div>
  </div>`;
}

function addView() {
  const today = new Date();
  const fallback = state.month + "-" + String(Math.min(today.getDate(), 28)).padStart(2, "0");
  return `<div class="card stack">
    <b>Add a line the statements do not have</b>
    <p class="note">Cash, rent, a missing paycheck, or anything Cash App never saw. Use a negative amount for spending.</p>
    <input id="addDate" type="date" value="${esc(fallback)}">
    <input id="addPayee" type="text" placeholder="Who or what">
    <input id="addAmt" type="number" step="0.01" placeholder="Amount, negative if you spent it">
    <select id="addCat">${catOptions("home")}</select>
    <button class="primary" id="addBtn" type="button">Add line</button>
  </div>`;
}

function importView() {
  const sav = state.tx.filter(t => t.savings).length;
  const internal = state.tx.filter(t => t.excluded).length;
  return `<div class="drop">
      <b>Cash App statement</b>
      <div class="mini">PDF or CSV. Files stay on this device.</div>
      <input id="file" type="file" accept=".pdf,.csv,application/pdf,text/csv" multiple style="margin-top:10px">
      <p class="note" id="importStatus"></p>
    </div>
    <div class="sheet">
      <b>Savings check</b>
      <p class="note">${sav ? sav + " savings lines loaded. Internal moves are matched so a transfer is not spent twice." : "Add the savings statement here. To Savings and From Savings stay excluded until that money leaves Cash App."}</p>
      <p class="note">${internal} internal lines ignored across all months.</p>
    </div>
    <div class="sheet stack">
      <b>Backup between phone and laptop</b>
      <p class="note">This is separate from statement import. Restoring a backup replaces this device's budget after you confirm.</p>
      <button id="exportBtn" type="button">Export backup</button>
      <input id="backup" type="file" accept="application/json,.json">
    </div>`;
}

function insightsView(m) {
  const inn = cashIn(m), out = cashOut(m);
  const rows = state.cats.filter(c => kindOf(c) === "expense").map(c => ({ c, used: spent(c.id, m), plan: Number(c.plan[m] || 0) })).filter(r => r.used > 0).sort((a, b) => b.used - a.used);
  const top = rows.slice(0, 5).map(r => `<div class="card"><b>${esc(r.c.name)}</b><div class="mini">Spent ${money(r.used)}${r.plan ? ` · plan ${money(r.plan)} · ${r.used > r.plan ? "over " + money(r.used - r.plan) : "inside plan"}` : ""}</div></div>`).join("");
  const rev = received("inc-other", m), restock = spent("domanic", m), profit = rev - restock;
  const debt = spent("debt", m), home = spent("home", m), eat = spent("out", m);
  const cuts = [];
  if (debt > 200) cuts.push("Cash App loans and overdraft took " + money(debt) + ". Stop new draws. That loop is borrowing, not extra income.");
  if (home > 800) cuts.push("Household and cash is " + money(home) + ". Cap ATM cash at a weekly number so the rest stays visible.");
  if (eat > 150) cuts.push("Eating out is " + money(eat) + ". Cutting it in half frees money for Buffer or the smallest debt.");
  if (restock > rev && rev > 0) cuts.push("Restock is bigger than revenue this month. Hold new inventory until sales catch up.");
  if (!cuts.length) cuts.push("No obvious leak this month. Keep assigning every dollar.");
  return `<div class="group">This month</div>
    <div class="card insight">Money in <b>${money(inn)}</b> · money out <b>${money(out)}</b> · cash left <b class="${inn - out < 0 ? "neg" : "pos"}">${money(inn - out)}</b></div>
    <div class="group">Where it went</div>${top || "<p class=note>No spending yet this month.</p>"}
    <div class="group">Side business</div>
    <div class="card">Revenue ${money(rev)} − restock ${money(restock)} = <b class="${profit < 0 ? "neg" : "pos"}">${money(profit)}</b>
      <div class="mini">Only the profit is household money. Restock is inventory.</div>
    </div>
    <div class="group">Cut back</div>
    ${cuts.map(x => `<div class="card">${x}</div>`).join("")}
    <div class="group">Ask Assigned</div>
    <div class="card stack">
      <p class="note">Ask about this month. Assigned sends a short snapshot of these numbers to Grok when an API key is set. Otherwise it answers from the local rules on this device.</p>
      <div class="chips">
        <button type="button" data-ask="Where can I cut back this month?">Where can I cut?</button>
        <button type="button" data-ask="Am I on track with this plan?">Am I on track?</button>
        <button type="button" data-ask="What should I assign next?">What should I assign?</button>
      </div>
      <textarea id="askText" placeholder="Ask about this month's budget"></textarea>
      <button class="primary" id="askBtn" type="button">Ask</button>
      <div class="card answer" id="askAnswer" hidden></div>
      <button id="copyAsk" type="button">Copy a summary</button>
    </div>`;
}

function rulesView() {
  const rows = state.rules.map(r => `<div class="tx">
    <div class="tx-top">
      <div><b>${esc(r.pattern)}</b><div class="mini">${esc(catName(r.categoryId))}${r.exclude ? " · exclude" : ""}</div></div>
      <button type="button" data-delrule="${esc(r.id)}">Remove</button>
    </div>
  </div>`).join("");
  return `<div class="sheet stack">
      <b>Auto-categorize</b>
      <p class="note">Rules run on import. If you recategorize a line, Assigned learns that payee for next time.</p>
      <input id="pat" type="text" placeholder="keyword, e.g. speedway">
      <select id="ruleCat">${catOptions("home")}</select>
      <label class="note"><input id="ruleEx" type="checkbox"> Exclude matching lines</label>
      <button id="addRule" class="primary" type="button">Add rule</button>
    </div>${rows || `<p class="note">No rules yet.</p>`}`;
}

function bind() {
  document.querySelectorAll("[data-plan]").forEach(el => {
    el.onchange = () => {
      const c = state.cats.find(x => x.id === el.dataset.plan);
      if (!c) return;
      c.plan[state.month] = Number(el.value || 0);
      save();
      render();
    };
  });
  document.querySelectorAll("[data-planfilter]").forEach(el => {
    el.onclick = () => { planFilter = el.dataset.planfilter; render(); };
  });
  document.querySelectorAll("[data-rename]").forEach(el => {
    el.onclick = () => renameCat(el.dataset.rename);
  });
  const addCat = document.getElementById("addCat");
  if (addCat) addCat.onclick = addCategory;
  document.querySelectorAll("[data-cat]").forEach(el => {
    el.onchange = () => {
      const t = state.tx.find(x => x.id === el.dataset.cat);
      if (!t) return;
      t.categoryId = el.value;
      t.excluded = isInternalCat(el.value) || isInternal(t);
      learn(t);
      save();
      render();
    };
  });
  document.querySelectorAll("[data-ex]").forEach(el => {
    el.onclick = () => {
      const t = state.tx.find(x => x.id === el.dataset.ex);
      if (!t) return;
      t.excluded = !t.excluded;
      save();
      render();
    };
  });
  document.querySelectorAll("[data-del]").forEach(el => {
    el.onclick = () => deleteTx(el.dataset.del);
  });
  const f = document.getElementById("filter");
  if (f) {
    f.oninput = () => {
      activityQuery = f.value;
      state.filter = activityQuery;
      save();
      const list = document.getElementById("activityList");
      const count = document.getElementById("activityCount");
      const rows = activityRows(state.month);
      if (count) count.textContent = rows.length + " lines this month. Exclude only if the money never left Cash App.";
      if (list) {
        list.innerHTML = rows.length ? rows.map(txRow).join("") : `<p class="note">No matching lines this month.</p>`;
        bindActivityList();
      }
    };
  }
  const add = document.getElementById("addBtn");
  if (add) add.onclick = addLine;
  const sug = document.getElementById("suggest");
  if (sug) sug.onclick = suggest;
  const bal = document.getElementById("balance");
  if (bal) bal.onclick = putLeftoverInBuffer;
  const file = document.getElementById("file");
  if (file) file.onchange = () => handleFiles(file.files);
  const backup = document.getElementById("backup");
  if (backup) backup.onchange = () => importBackup(backup.files[0]);
  const ex = document.getElementById("exportBtn");
  if (ex) ex.onclick = exportBackup;
  const copy = document.getElementById("copyAsk");
  if (copy) copy.onclick = copySummary;
  const askBtn = document.getElementById("askBtn");
  if (askBtn) askBtn.onclick = () => askCoach(document.getElementById("askText").value);
  document.querySelectorAll("[data-ask]").forEach(el => {
    el.onclick = () => {
      const box = document.getElementById("askText");
      if (box) box.value = el.dataset.ask;
      askCoach(el.dataset.ask);
    };
  });
  const addRule = document.getElementById("addRule");
  if (addRule) addRule.onclick = addRuleFromForm;
  document.querySelectorAll("[data-delrule]").forEach(el => {
    el.onclick = () => {
      if (!confirmAction("Remove this auto-categorize rule?")) return;
      state.rules = state.rules.filter(r => r.id !== el.dataset.delrule);
      save();
      render();
    };
  });
}

function bindActivityList() {
  document.querySelectorAll("[data-cat]").forEach(el => {
    el.onchange = () => {
      const t = state.tx.find(x => x.id === el.dataset.cat);
      if (!t) return;
      t.categoryId = el.value;
      t.excluded = isInternalCat(el.value) || isInternal(t);
      learn(t);
      save();
      render();
    };
  });
  document.querySelectorAll("[data-ex]").forEach(el => {
    el.onclick = () => {
      const t = state.tx.find(x => x.id === el.dataset.ex);
      if (!t) return;
      t.excluded = !t.excluded;
      save();
      render();
    };
  });
  document.querySelectorAll("[data-del]").forEach(el => {
    el.onclick = () => deleteTx(el.dataset.del);
  });
}

function renameCat(id) {
  const c = state.cats.find(x => x.id === id);
  if (!c) return;
  const name = prompt("Rename category", c.name);
  if (name == null) return;
  const trimmed = name.trim();
  if (!trimmed) return;
  c.name = trimmed;
  const group = prompt("Group name", c.group);
  if (group != null && group.trim()) c.group = group.trim();
  save();
  render();
}

function addCategory() {
  const name = (document.getElementById("newCatName").value || "").trim();
  const group = (document.getElementById("newCatGroup").value || "").trim() || "Personal";
  const kind = document.getElementById("newCatKind").value || "expense";
  if (!name) return alert("Type a category name.");
  state.cats.push({ id: "c" + uid(), group, name, kind, plan: {} });
  save();
  render();
}

function addLine() {
  const date = document.getElementById("addDate").value || state.month + "-01";
  const payee = (document.getElementById("addPayee").value || "").trim() || "Manual";
  const amount = Number(document.getElementById("addAmt").value || 0);
  const categoryId = document.getElementById("addCat").value;
  if (!isFinite(amount) || amount === 0) return alert("Enter an amount. Use a negative number for spending.");
  state.tx.push(decorate({ date, payee, amount, categoryId, source: "Manual", excluded: isInternalCat(categoryId) }));
  save();
  tab = "activity";
  if (monthOf(date) !== state.month) state.month = monthOf(date);
  render();
}

function deleteTx(id) {
  const t = state.tx.find(x => x.id === id);
  if (!t) return;
  if (!confirmAction("Delete " + t.payee + " for " + money(t.amount) + "?")) return;
  state.tx = state.tx.filter(x => x.id !== id);
  save();
  render();
}

function suggest() {
  const m = state.month;
  const hasPlan = state.cats.some(c => Number(c.plan[m] || 0));
  if (hasPlan && !confirmAction("Replace this month's plan with averages from the last 3 months?")) return;
  const [y, mo] = m.split("-").map(Number);
  const prev = [];
  for (let i = 1; i <= 3; i++) {
    const d = new Date(y, mo - 1 - i, 1);
    prev.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
  }
  let filled = 0;
  for (const c of state.cats) {
    if (kindOf(c) === "internal") continue;
    const vals = prev.map(pm => kindOf(c) === "income" ? received(c.id, pm) : spent(c.id, pm)).filter(v => v > 0);
    if (!vals.length) continue;
    c.plan[m] = Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 100) / 100;
    filled++;
  }
  save();
  render();
  if (!filled) alert("No history in the last 3 months yet.");
}

function putLeftoverInBuffer() {
  const m = state.month;
  const left = leftToAssign(m);
  const buf = state.cats.find(c => c.id === "save-b");
  if (!buf) return alert("Buffer category is missing.");
  if (Math.abs(left) < 0.005) return alert("Nothing leftover. Every dollar already has a job.");
  buf.plan[m] = Math.round((Number(buf.plan[m] || 0) + left) * 100) / 100;
  save();
  render();
}

function learn(t) {
  const word = (t.payee || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim().split(" ").slice(0, 3).join(" ");
  if (word.length < 4) return;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (state.rules.some(r => String(r.pattern).toLowerCase() === escaped || String(r.pattern).toLowerCase() === word)) return;
  state.rules.unshift({ id: uid(), pattern: escaped, categoryId: t.categoryId, exclude: !!t.excluded });
}

function addRuleFromForm() {
  const pattern = document.getElementById("pat").value.trim();
  if (!pattern) return;
  state.rules.unshift({
    id: uid(),
    pattern: pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    categoryId: document.getElementById("ruleCat").value,
    exclude: document.getElementById("ruleEx").checked
  });
  save();
  render();
}

function summaryText() {
  const m = state.month;
  const lines = ["Assigned summary " + m, "Money in " + money(cashIn(m)), "Money out " + money(cashOut(m)), "Cash left " + money(cashIn(m) - cashOut(m)), "Left to assign " + money(leftToAssign(m))];
  for (const c of state.cats) {
    const used = kindOf(c) === "income" ? received(c.id, m) : spent(c.id, m);
    if (used > 0) lines.push(c.name + ": " + money(used) + ", plan " + money(Number(c.plan[m] || 0)));
  }
  return lines.join("\n");
}

async function copySummary() {
  const text = summaryText();
  try {
    await navigator.clipboard.writeText(text);
    alert("Summary copied.");
  } catch (e) {
    alert(text);
  }
}

function monthSnapshot(m) {
  return {
    month: m,
    leftToAssign: leftToAssign(m),
    overspent: overspentTotal(m),
    cashIn: cashIn(m),
    cashOut: cashOut(m),
    cashLeft: cashIn(m) - cashOut(m),
    sideBusiness: {
      revenue: received("inc-other", m),
      restock: spent("domanic", m)
    },
    categories: state.cats.map(c => ({
      name: c.name,
      kind: kindOf(c),
      plan: Number(c.plan[m] || 0),
      used: kindOf(c) === "income" ? received(c.id, m) : spent(c.id, m)
    })),
    lines: active(m).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map(t => ({
      date: t.date,
      payee: t.payee,
      category: catName(t.categoryId),
      amount: t.amount
    }))
  };
}

function localCoach(question, snap) {
  const q = String(question || "").toLowerCase();
  const cuts = [];
  const debt = spent("debt", snap.month);
  const home = spent("home", snap.month);
  const eat = spent("out", snap.month);
  if (debt > 0) cuts.push("Cash App loans and overdraft took " + money(debt) + ".");
  if (home > 0) cuts.push("Household and cash is " + money(home) + ".");
  if (eat > 0) cuts.push("Eating out is " + money(eat) + ".");
  if (/side business|revenue|restock|profit/.test(q)) {
    const rev = snap.sideBusiness && snap.sideBusiness.revenue || 0;
    const restock = snap.sideBusiness && snap.sideBusiness.restock || 0;
    return "Side business revenue is " + money(rev) + " and restock is " + money(restock) + ". Profit is " + money(rev - restock) + ". Only the profit is household money.";
  }
  if (/cut|save|leak|spend/.test(q)) {
    return (cuts.length ? cuts.join(" ") : "No large leak stands out yet.") + " Cash left is " + money(snap.cashLeft) + ".";
  }
  if (/track|over budget|\bok\b|fine/.test(q)) {
    return "Cash left is " + money(snap.cashLeft) + ". Overspent on planned rows is " + money(snap.overspent) + ". Left to assign is " + money(snap.leftToAssign) + ".";
  }
  if (/assign|what should i plan|next/.test(q)) {
    if (Math.abs(snap.leftToAssign) < 0.005) return "Left to assign is $0.00. Every planned dollar already has a job.";
    if (snap.leftToAssign > 0) return money(snap.leftToAssign) + " is still left to assign. Put it on a bill, Buffer, or debt.";
    return "The plan is over-assigned by " + money(-snap.leftToAssign) + ". Lower a spending row or raise expected income.";
  }
  return "This month: money in " + money(snap.cashIn) + ", money out " + money(snap.cashOut) + ", cash left " + money(snap.cashLeft) + ". " + (cuts[0] || "Import a statement or add a line if this month looks empty.");
}

async function askCoach(question) {
  const text = String(question || "").trim();
  const answerEl = document.getElementById("askAnswer");
  if (!text) return;
  if (answerEl) {
    answerEl.hidden = false;
    answerEl.textContent = "Checking this month...";
  }
  const snapshot = monthSnapshot(state.month);
  let answer = "";
  try {
    const status = await fetch("/api/ask");
    const ready = status.ok ? await status.json().catch(() => ({})) : {};
    if (ready.ready) {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, snapshot })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.answer) answer = data.answer;
    }
  } catch (e) {}
  if (!answer) answer = localCoach(text, snapshot);
  if (answerEl) {
    answerEl.textContent = answer;
    answerEl.scrollIntoView({ block: "nearest" });
  }
}

function parseCsv(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }
        else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim()));
}

function normDate(s, filename) {
  s = String(s || "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    return y + "-" + m[1].padStart(2, "0") + "-" + m[2].padStart(2, "0");
  }
  m = s.match(/^([A-Za-z]{3})\s+(\d{1,2})(?:\s+(\d{4}))?/);
  if (m) {
    const mm = MONTHS[m[1].toLowerCase()];
    if (!mm) return "";
    return (m[3] || yearFromFilename(filename)) + "-" + mm + "-" + m[2].padStart(2, "0");
  }
  return "";
}

function fallbackCsv(text, filename) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const h = rows[0].map(x => String(x).toLowerCase());
  const idx = names => h.findIndex(x => names.some(n => x.includes(n)));
  const iDate = idx(["date"]);
  const iAmt = idx(["net amount", "amount"]);
  const iName = idx(["name of sender/receiver", "merchant", "name", "description", "payee"]);
  const iMemo = idx(["notes", "details", "memo"]);
  const iFee = idx(["fee"]);
  const iType = idx(["transaction type", "type"]);
  const iStatus = idx(["status"]);
  const out = [];
  for (const r of rows.slice(1)) {
    const date = normDate(r[iDate] || "", filename);
    let amount = Number(String(r[iAmt] || "").replace(/[$,+\s]/g, ""));
    if (!date || !isFinite(amount)) continue;
    const status = iStatus >= 0 ? String(r[iStatus] || "") : "";
    if (/cancel|fail/i.test(status)) continue;
    const raw = String(r[iAmt] || "");
    if (raw.includes("+")) amount = Math.abs(amount);
    else if (!raw.includes("-") && amount > 0 && /transfer to|payment to|withdrawal|sent/.test((r[iName] || "") + " " + (r[iMemo] || "") + " " + (iType >= 0 ? r[iType] : ""))) amount = -amount;
    out.push({
      date,
      payee: (iName >= 0 ? r[iName] : "") || "Cash App",
      memo: iMemo >= 0 ? r[iMemo] : "",
      amount,
      fee: iFee >= 0 ? Number(String(r[iFee]).replace(/[$,]/g, "")) || 0 : 0,
      type: iType >= 0 ? r[iType] : "",
      source: filename,
      account: /saving/i.test(filename) ? "Cash App Savings" : "Cash App",
      savings: /saving/i.test(filename)
    });
  }
  return out;
}

function normalizeImported(result, filename) {
  const rows = Array.isArray(result) ? result : (result && (result.transactions || result.rows || result.items)) || [];
  return rows.map(item => ({
    date: item.date,
    payee: item.payee || item.name || "Cash App",
    memo: item.memo || item.notes || "",
    amount: Number(item.amount) || 0,
    fee: Number(item.fee) || 0,
    feeIncluded: !!item.feeIncluded,
    type: item.type || "",
    source: item.source || filename,
    account: item.account || (/saving/i.test(filename) ? "Cash App Savings" : "Cash App"),
    savings: item.savings != null ? !!item.savings : /saving/i.test(filename),
    categoryId: item.categoryId,
    excluded: item.excluded,
    internal: !!item.internal
  })).filter(item => item.date && isFinite(item.amount));
}

function loadClassicImport() {
  return new Promise(resolve => {
    if (window.AssignedImport && (window.AssignedImport.parseCashAppCsv || window.AssignedImport.parseCashAppPdf)) {
      resolve(window.AssignedImport);
      return;
    }
    const existing = document.querySelector("script[data-assigned-import]");
    if (existing) {
      existing.addEventListener("load", () => resolve(window.AssignedImport || null));
      existing.addEventListener("error", () => resolve(null));
      return;
    }
    const script = document.createElement("script");
    script.src = "import.js";
    script.dataset.assignedImport = "1";
    script.onload = () => resolve(window.AssignedImport || null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });
}

async function getImportApi() {
  if (window.AssignedImport && (window.AssignedImport.parseCashAppCsv || window.AssignedImport.parseCashAppPdf)) {
    return window.AssignedImport;
  }
  try {
    const mod = await import("./import.js");
    const api = Object.assign({}, mod.default || {}, mod);
    if (api.parseCashAppCsv || api.parseCashAppPdf) {
      window.AssignedImport = api;
      return api;
    }
  } catch (e) {}
  const classic = await loadClassicImport();
  if (classic && (classic.parseCashAppCsv || classic.parseCashAppPdf)) return classic;
  return null;
}

function matchSavings() {
  const spend = state.tx.filter(t => !t.savings && isInternal(t));
  const save = state.tx.filter(t => t.savings);
  for (const t of spend) {
    const hit = save.find(s => s.date === t.date && Math.abs(s.amount + t.amount) < 0.02);
    t.matched = !!hit;
    if (hit) hit.matched = true;
  }
}

async function handleFiles(files) {
  if (!files || !files.length) return;
  const api = await getImportApi();
  let added = 0, skipped = 0;
  const notes = [];
  const addedMonths = [];
  for (const file of files) {
    if (/\.json$/i.test(file.name)) {
      alert("JSON backups use Restore backup below, not the statement picker.");
      continue;
    }
    let items = [];
    try {
      if (/\.pdf$/i.test(file.name)) {
        if (api && api.parseCashAppPdf) items = normalizeImported(await api.parseCashAppPdf(await file.arrayBuffer(), file.name), file.name);
        else {
          notes.push(file.name + ": PDF import needs import.js. Use a Cash App CSV until that module is in place.");
          continue;
        }
      } else if (api && api.parseCashAppCsv) {
        items = normalizeImported(await api.parseCashAppCsv(await file.text(), file.name), file.name);
      } else {
        items = fallbackCsv(await file.text(), file.name);
      }
    } catch (e) {
      notes.push(file.name + ": " + (e && e.message ? e.message : "could not read file"));
      continue;
    }
    if (!items.length) notes.push(file.name + ": no statement lines found.");
    for (const item of items) {
      const key = item.date + "|" + Number(item.amount).toFixed(2) + "|" + String(item.payee || "").toLowerCase();
      if (state.tx.some(t => (t.date + "|" + Number(t.amount).toFixed(2) + "|" + String(t.payee || "").toLowerCase()) === key)) {
        skipped++;
        continue;
      }
      state.tx.push(decorate(item));
      added++;
      if (item.date) addedMonths.push(monthOf(item.date));
    }
  }
  matchSavings();
  save();
  if (addedMonths.length) state.month = addedMonths[addedMonths.length - 1];
  tab = "import";
  render();
  const status = document.getElementById("importStatus");
  const message = "Added " + added + ". Skipped " + skipped + " duplicates." + (notes.length ? " " + notes.join(" ") : "");
  if (status) status.textContent = message;
}

function exportBackup() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }));
  a.download = "assigned-backup-" + state.month + ".json";
  a.click();
}

async function importBackup(file) {
  if (!file) return;
  let next;
  try { next = JSON.parse(await file.text()); }
  catch (e) { return alert("That file is not an Assigned backup."); }
  if (!next || !Array.isArray(next.tx) || !Array.isArray(next.cats)) return alert("That file is not an Assigned backup.");
  if (!confirmAction("Restore this backup? It replaces the budget on this device.")) return;
  state = migrate(next);
  activityQuery = state.filter || "";
  save();
  render();
}

document.getElementById("month").onchange = e => {
  state.month = e.target.value;
  save();
  render();
};
document.getElementById("overStat").onclick = () => {
  tab = "plan";
  planFilter = "over";
  render();
};
document.querySelectorAll("nav button").forEach(b => {
  b.onclick = () => {
    tab = b.dataset.tab;
    if (tab === "plan") planFilter = "all";
    render();
  };
});
render();

import Papa from "papaparse";
export { analyzeDataset, parseDate, binIndex, formatNum, cleanName } from "./analyze.js";

let sqlPromise = null;
let wasmUrl = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.11.0/sql-wasm.wasm";

export function setWasmUrl(url) {
  wasmUrl = url;
  sqlPromise = null;
}

async function getSqlJs() {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const mod = await import("sql.js");
      const initSqlJs = typeof mod.default === "function" ? mod.default : mod.default?.default || mod;
      return initSqlJs({ locateFile: () => wasmUrl });
    })();
  }
  return sqlPromise;
}

export function detectFormat(url) {
  const path = url.split("?")[0].split("#")[0].toLowerCase();
  if (path.endsWith(".tsv") || path.endsWith(".tab")) return "tsv";
  if (path.endsWith(".db") || path.endsWith(".sqlite") || path.endsWith(".sqlite3"))
    return "sqlite";
  return "csv";
}

export async function fetchDataset(url) {
  const format = detectFormat(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);

  if (format === "sqlite") {
    const buffer = await res.arrayBuffer();
    return { buffer, text: null, format };
  }
  const text = await res.text();
  return { buffer: null, text, format };
}

export function parseCSV(text) {
  const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error("CSV parse error: " + parsed.errors[0].message);
  }
  const columns = parsed.meta.fields || [];
  return { columns, rows: parsed.data };
}

export function parseTSV(text) {
  const parsed = Papa.parse(text, {
    header: true,
    skipEmptyLines: true,
    delimiter: "\t",
  });
  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error("TSV parse error: " + parsed.errors[0].message);
  }
  const columns = parsed.meta.fields || [];
  return { columns, rows: parsed.data };
}

function q(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

function execRows(db, sql) {
  const r = db.exec(sql);
  if (!r.length) return { columns: [], values: [] };
  return r[0];
}

// Flatten a normalized SQLite database into one wide table.
// The fact table is the one that reaches the most other tables through
// foreign keys. Each FK path is joined under its own alias (so a customer's
// city and a store's city stay separate), up to 3 hops. Many-to-many bridge
// tables (film_actor, film_category) become list columns ("A, B, C").
export function flattenSQLite(db, tables) {
  const fks = {};
  const info = {};
  for (const t of tables) {
    info[t] = execRows(db, `PRAGMA table_info(${q(t)})`).values.map((r) => ({
      name: String(r[1]), type: String(r[2] || "").toUpperCase(), pk: Number(r[5]) > 0,
    }));
    const byId = new Map();
    for (const r of execRows(db, `PRAGMA foreign_key_list(${q(t)})`).values) {
      const id = r[0];
      if (!byId.has(id)) byId.set(id, { from: t, to: String(r[2]), pairs: [] });
      byId.get(id).pairs.push({ from: String(r[3]), to: r[4] == null ? null : String(r[4]) });
    }
    fks[t] = [...byId.values()].filter((f) => tables.includes(f.to) && f.to !== t);
  }
  for (const t of tables) {
    for (const f of fks[t]) {
      for (const p of f.pairs) {
        if (!p.to) p.to = (info[f.to].find((c) => c.pk) || { name: "rowid" }).name;
      }
    }
  }
  const count = (t) => Number(execRows(db, `SELECT COUNT(*) FROM ${q(t)}`).values[0][0]) || 0;

  // Bridge tables: two FKs, nothing else but keys and timestamps.
  const isBridge = (t) =>
    fks[t].length === 2 &&
    info[t].every((c) => fks[t].some((f) => f.pairs.some((p) => p.from === c.name)) || /^(last_update|created|modified|updated)/i.test(c.name));
  const bridges = tables.filter(isBridge);

  // Fact table: most tables reachable via outgoing FKs, ties broken by row count.
  let fact = null, best = -1, bestRows = -1;
  for (const t of tables) {
    if (bridges.includes(t)) continue;
    const seen = new Set([t]);
    const queue = [t];
    while (queue.length) {
      const cur = queue.shift();
      for (const f of fks[cur]) if (!seen.has(f.to)) { seen.add(f.to); queue.push(f.to); }
    }
    const n = count(t);
    if (seen.size > best || (seen.size === best && n > bestRows)) { fact = t; best = seen.size; bestRows = n; }
  }
  if (!fact || best <= 1) return null;

  const selects = [];
  const joins = [];
  const keyCols = (t) => new Set([
    ...info[t].filter((c) => c.pk).map((c) => c.name),
    ...fks[t].flatMap((f) => f.pairs.map((p) => p.from)),
  ]);
  const skipCol = (c) => /^(last_update|password|picture|username)$/i.test(c.name) || /BLOB/.test(c.type) && !/TEXT/.test(c.type);
  const labelCols = (t) => {
    const text = info[t].filter((c) => !keyCols(t).has(c.name) && !skipCol(c) && /CHAR|TEXT|CLOB|^$/.test(c.type));
    const first = text.find((c) => /first_?name/i.test(c.name)), last = text.find((c) => /last_?name/i.test(c.name));
    if (first && last) return [first, last];
    const named = text.find((c) => /(name|title|label)/i.test(c.name));
    return named ? [named] : text.slice(0, 1);
  };

  // Short output names: "city", "customer_first_name"; longer only on collision.
  const taken = new Set();
  const nameFor = (hops, col) => {
    const last = hops[hops.length - 1];
    const short = !last ? col : col === last || col.startsWith(last + "_") ? col : `${last}_${col}`;
    const candidates = [short, hops.length > 1 ? `${hops[0]}_${short}` : short, [...hops, col].join("_")];
    for (const c of candidates) if (!taken.has(c.toLowerCase())) { taken.add(c.toLowerCase()); return c; }
    let i = 2;
    while (taken.has(`${short}_${i}`.toLowerCase())) i++;
    taken.add(`${short}_${i}`.toLowerCase());
    return `${short}_${i}`;
  };

  const outputs = {}; // view columns that come from each alias
  const addColumns = (alias, t, hops) => {
    const keys = keyCols(t);
    outputs[alias] = [];
    for (const c of info[t]) {
      if (skipCol(c)) continue;
      if (keys.has(c.name) && !(alias === "t0" && c.pk)) continue;
      const out = nameFor(hops, c.name);
      outputs[alias].push(out);
      selects.push(`${alias}.${q(c.name)} AS ${q(out)}`);
    }
    // Many-to-many lists through bridge tables
    for (const b of bridges) {
      const toMe = fks[b].find((f) => f.to === t);
      const other = fks[b].find((f) => f !== toMe);
      if (!toMe || !other || other.to === t) continue;
      const labels = labelCols(other.to);
      if (!labels.length) continue;
      const labelExpr = labels.map((c) => `x.${q(c.name)}`).join(" || ' ' || ");
      const on = other.pairs.map((p) => `x.${q(p.to)} = bt.${q(p.from)}`).join(" AND ");
      const where = toMe.pairs.map((p) => `bt.${q(p.from)} = ${alias}.${q(p.to)}`).join(" AND ");
      selects.push(`(SELECT group_concat(${labelExpr}, ', ') FROM ${q(b)} bt JOIN ${q(other.to)} x ON ${on} WHERE ${where}) AS ${q(nameFor([other.to], other.to))}`);
    }
  };

  // Breadth-first so the shortest path to each table wins. Tables the fact
  // table references directly are not joined again further out, and any
  // table is joined at most twice (customer address, store address).
  const rowCount = {};
  for (const t of tables) rowCount[t] = count(t);
  let n = 0;
  addColumns("t0", fact, []);
  const used = {};
  const parents = [];
  const direct = new Set(fks[fact].map((f) => f.to));
  const queue = [{ alias: "t0", t: fact, hops: [], path: [fact], depth: 0 }];
  while (queue.length) {
    const { alias, t, hops, path, depth } = queue.shift();
    if (depth >= 4) continue;
    const edges = fks[t].slice().sort((a, b) => rowCount[b.to] - rowCount[a.to]);
    for (const f of edges) {
      if (path.includes(f.to) || n >= 20 || (used[f.to] || 0) >= 2) continue;
      if (depth > 0 && direct.has(f.to)) continue;
      used[f.to] = (used[f.to] || 0) + 1;
      const a = `t${++n}`;
      const role = f.pairs[0].from.replace(/_?id$/i, "");
      const hop = role && role.toLowerCase() !== f.to.toLowerCase() && !f.to.toLowerCase().includes(role.toLowerCase()) ? role : f.to;
      const on = f.pairs.map((pr) => `${a}.${q(pr.to)} = ${alias}.${q(pr.from)}`).join(" AND ");
      joins.push(`LEFT JOIN ${q(f.to)} ${a} ON ${on}`);
      addColumns(a, f.to, [...hops, hop]);
      parents.push({ alias: a, table: f.to, key: f.pairs.map((pr) => pr.to) });
      queue.push({ alias: a, t: f.to, hops: [...hops, hop], path: [...path, f.to], depth: depth + 1 });
    }
  }

  const from = `FROM ${q(fact)} t0 ${joins.join(" ")}`;
  const sql = `SELECT ${selects.join(", ")} ${from}`;
  return { sql, fact, repeated: findRepeated(db, from, fact, rowCount[fact], parents, outputs) };
}

// The grain rule: a number can be a measure only if each row of its table
// appears at most once in the view. Equal row counts don't show that, so
// count how often the keys of each joined table occur. The fact table itself
// repeats when a join matches more than one row.
function findRepeated(db, from, fact, factRows, parents, outputs) {
  const counts = ["COUNT(*)"];
  for (const { alias, key } of parents) {
    const cols = key.map((k) => `${alias}.${q(k)}`);
    const value = cols.length === 1
      ? cols[0]
      : `CASE WHEN ${cols.map((c) => `${c} IS NULL`).join(" OR ")} THEN NULL ELSE ${cols.map((c) => `quote(${c})`).join(" || ',' || ")} END`;
    counts.push(`COUNT(${value})`, `COUNT(DISTINCT ${value})`);
  }
  const [total, ...n] = execRows(db, `SELECT ${counts.join(", ")} ${from}`).values[0].map(Number);
  const tables = [{ alias: "t0", table: fact, uses: total, rows: factRows }];
  parents.forEach((p, i) => tables.push({ ...p, uses: n[2 * i], rows: n[2 * i + 1] }));
  return tables
    .filter((t) => t.uses > t.rows && outputs[t.alias].length)
    .map(({ alias, table, uses, rows }) => ({ table, uses, rows, columns: outputs[alias] }));
}

export async function parseSQLite(buffer, options = {}) {
  const { table } = options;
  const SQL = await getSqlJs();
  const db = new SQL.Database(new Uint8Array(buffer));

  const tableResult = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '_settings' ORDER BY name"
  );
  const tables =
    tableResult.length > 0
      ? tableResult[0].values.map((r) => String(r[0]))
      : [];

  if (tables.length === 0) {
    db.close();
    throw new Error("No tables found in database");
  }

  let sql;
  let source;
  let repeated = [];
  if (table) {
    if (!tables.includes(table)) {
      db.close();
      throw new Error(`Table "${table}" not found. Available: ${tables.join(", ")}`);
    }
    sql = `SELECT * FROM ${q(table)}`;
    source = table;
  } else if (tables.length === 1) {
    sql = `SELECT * FROM ${q(tables[0])}`;
    source = tables[0];
  } else {
    const flat = flattenSQLite(db, tables);
    if (flat) {
      sql = flat.sql;
      repeated = flat.repeated;
      source = `${flat.fact} (joined)`;
    } else {
      // No foreign keys: use the largest table.
      let largest = tables[0], max = -1;
      for (const t of tables) {
        const c = Number(execRows(db, `SELECT COUNT(*) FROM ${q(t)}`).values[0][0]) || 0;
        if (c > max) { max = c; largest = t; }
      }
      sql = `SELECT * FROM ${q(largest)}`;
      source = largest;
    }
  }

  const result = db.exec(sql);
  db.close();

  if (result.length === 0) {
    return { columns: [], rows: [], tables, source, sql, repeated };
  }

  const columns = result[0].columns;
  const rows = result[0].values.map((row) => {
    const obj = {};
    columns.forEach((col, i) => {
      const v = row[i];
      obj[col] = v == null || v instanceof Uint8Array ? "" : String(v);
    });
    return obj;
  });

  return { columns, rows, tables, source, sql, repeated };
}

export async function readDataset(urlOrInput, options = {}) {
  if (typeof urlOrInput === "string") {
    const { buffer, text, format } = await fetchDataset(urlOrInput);
    if (format === "sqlite") return parseSQLite(buffer, options);
    if (format === "tsv") return parseTSV(text);
    return parseCSV(text);
  }

  if (urlOrInput instanceof ArrayBuffer) {
    return parseSQLite(urlOrInput, options);
  }

  throw new Error("readDataset expects a URL string or ArrayBuffer");
}

// Read a File (from an <input type="file">): CSV, TSV, or SQLite.
export async function readFile(file, options = {}) {
  const format = detectFormat(file.name || "");
  if (format === "sqlite") return parseSQLite(await file.arrayBuffer(), options);
  const text = await file.text();
  return format === "tsv" ? parseTSV(text) : parseCSV(text);
}

// Schema edits made on the Open page, saved per dataset in localStorage.
const OVERRIDES_PREFIX = "dataset-reader:overrides:";

export function loadOverrides(key) {
  if (!key) return {};
  try {
    const raw = window.localStorage.getItem(OVERRIDES_PREFIX + key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveOverrides(key, overrides) {
  if (!key) return;
  try {
    const empty = !overrides || (!Object.keys(overrides.columns || {}).length && !(overrides.order || []).length && !Object.keys(overrides.card || {}).length);
    if (empty) window.localStorage.removeItem(OVERRIDES_PREFIX + key);
    else window.localStorage.setItem(OVERRIDES_PREFIX + key, JSON.stringify(overrides));
  } catch {
    // storage unavailable: edits last until the page is reloaded
  }
}

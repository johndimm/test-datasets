import Papa from "papaparse";

let sqlPromise = null;
let wasmUrl = null;

export function setWasmUrl(url) {
  wasmUrl = url;
  sqlPromise = null;
}

async function resolveWasmPath() {
  if (wasmUrl) return wasmUrl;
  const isBrowser =
    typeof window !== "undefined" && typeof window.document !== "undefined";
  if (isBrowser)
    return "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.11.0/sql-wasm.wasm";
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const sqlJsPath = require.resolve("sql.js");
  const { dirname, join } = await import("node:path");
  return join(dirname(sqlJsPath), "sql-wasm.wasm");
}

async function getSqlJs() {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const locator = await resolveWasmPath();
      const mod = await import("sql.js");
      const initSqlJs = mod.default;
      return initSqlJs({ locateFile: () => locator });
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

export async function parseSQLite(buffer, options = {}) {
  const { table } = options;
  const SQL = await getSqlJs();
  const db = new SQL.Database(new Uint8Array(buffer));

  const tableResult = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  const tables =
    tableResult.length > 0
      ? tableResult[0].values.map((r) => String(r[0]))
      : [];

  if (tables.length === 0) {
    db.close();
    throw new Error("No tables found in database");
  }

  const targetTable = table || tables[0];
  if (!tables.includes(targetTable)) {
    db.close();
    throw new Error(
      `Table "${targetTable}" not found. Available: ${tables.join(", ")}`
    );
  }

  const result = db.exec(`SELECT * FROM "${targetTable}"`);
  db.close();

  if (result.length === 0) {
    return { columns: [], rows: [], tables };
  }

  const columns = result[0].columns;
  const rows = result[0].values.map((row) => {
    const obj = {};
    columns.forEach((col, i) => {
      obj[col] = row[i] != null ? String(row[i]) : "";
    });
    return obj;
  });

  return { columns, rows, tables };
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

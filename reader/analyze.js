// Column analysis shared by Breakdown and FilterPanel.
//
// analyzeDataset(rows) takes an array of row objects (string values, as produced
// by readDataset) and returns cleaned rows plus a profile for every column:
//
//   role: "dimension" | "measure" | "detail" | "hidden"
//   kind: "category" | "list" | "boolean" | "year" | "ordinal" | "number" |
//         "date" | "text" | "image" | "link" | "id"
//
// Transforms applied to the rows:
//   - null tokens (NA, N/A, NULL, ...) become ""
//   - numbers with currency, thousands separators, %, or a consistent unit
//     ("142 min", "9.3/10", "$1,000") become JS numbers (null when missing)
//   - dates get a derived <name>_year column (and <name>_month for short spans)
//   - list cells ("Drama, Comedy", "a|b", "['a', 'b']") are normalized to
//     "a, b" with duplicates removed
//   - "Title (1995)" columns get a derived year column
//   - "Won 3 Oscars. Another 10 wins..." award text is parsed into counts
//
// The apps decide how to present each role: Breakdown uses dimensions for
// group-by and measures for SUM/AVG columns; FilterPanel uses dimensions for
// checkboxes and measures for range sliders.

const NULL_TOKENS = new Set(["", "na", "n/a", "null", "nan", "none", "undefined", "-"]);

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9,
  october: 10, november: 11, december: 12,
};

// Amazon now answers 400 to image URLs with a /W/<rendering>/ segment; the same file loads without it.
const AMAZON_RENDERING = /^(https?:\/\/m\.media-amazon\.com\/images\/)W\/[^/]+\/images\//;
const IMAGE_NAME = /(poster|image|img|photo|thumb|avatar|logo|icon|picture|cover)/i;
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|svg)(\?.*)?$/i;
const ID_NAME = /(^|_|\s)(id|uuid|guid|key|index|rank|isbn|sku)$|[a-z]Id$|^id_|_id_/i;
const SUM_NAME = /(^amount$|^total$|sales|revenue|gross|budget|box_?office|deaths|population|votes|vote_count|quantity|qty|freight|appearances|number_of|bags|medals|goals|wins|noms|nominations|units|sold|cases|engagement|no_of_ratings|ratings_count|count$)/i;
const AVG_NAME = /(rate|rating|avg|average|mean|pct|percent|share|score|points|price|popularity|index)/i;
const ORDINAL_NAME = /(^|_)(key|mode|season|episode|month|day|week|quarter|via|type|class|level|round|stage|grade|tier|group|division)$/i;

export function cleanName(name) {
  const s = String(name).trim().replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!s) return "col";
  return /^[0-9]/.test(s) ? "c_" + s : s;
}

function isNullToken(v) {
  return v == null || NULL_TOKENS.has(String(v).trim().toLowerCase());
}

// ---------- numbers ----------

const NUM_BODY = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:e[-+]?\d+)?$/i;

// Returns { value, unit } or null.
function parseLooseNumber(raw) {
  let s = String(raw).trim();
  if (!s) return null;
  let neg = false;
  if (s.startsWith("-") || s.startsWith("−")) { neg = true; s = s.slice(1).trim(); }
  s = s.replace(/^[$€£₹¥]\s*/, "");
  let unit = "";
  const frac = s.match(/^(.*?)\s*\/\s*(\d+)$/); // 9.3/10
  if (frac) { s = frac[1]; unit = "/" + frac[2]; }
  if (s.endsWith("%")) { s = s.slice(0, -1).trim(); unit = "%"; }
  const u = s.match(/^(.*?\d)\s*([A-Za-z]{1,8}\.?)$/); // 142 min, 60 kg
  if (u) { s = u[1]; unit = u[2].toLowerCase().replace(/\.$/, ""); }
  if (!s || !/\d/.test(s) || !NUM_BODY.test(s)) return null;
  if (/^[-+]?0\d/.test(s) && !s.includes(".")) return null; // leading zero: a code, not a number
  const value = parseFloat(s.replace(/,/g, ""));
  if (!isFinite(value)) return null;
  return { value: neg ? -value : value, unit };
}

// ---------- dates ----------

function monthNum(name) {
  return MONTHS[String(name).toLowerCase().replace(/\.$/, "")] || 0;
}

// Returns { y, m } or null.
export function parseDate(raw) {
  const s = String(raw).trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?(?:[ T]\d{1,2}:\d{2}.*)?$/))) {
    return valid(+m[1], +m[2]);
  }
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/))) return valid(+m[3], +m[1]);
  if ((m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})$/))) return valid(+m[3], monthNum(m[2]));
  if ((m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/))) return valid(+m[3], monthNum(m[1]));
  if ((m = s.match(/^(\d{4}),?\s+([A-Za-z]{3,9})$/))) return valid(+m[1], monthNum(m[2]));
  if ((m = s.match(/^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/))) return valid(+m[2], monthNum(m[1]));
  return null;

  function valid(y, mo) {
    if (y < 1000 || y > 2200 || !(mo >= 1 && mo <= 12)) return null;
    return { y, m: mo };
  }
}

// ---------- lists ----------

// Escapes appear as text in a list's repr: 'Midnight Black\r\n'.
const unescapePython = (s) => s.replace(/\\([rnt\\])/g, (_, c) => (c === "\\" ? c : " "));

function splitPythonList(s) {
  const items = [];
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(s))) items.push(unescapePython(m[1] ?? m[2]).trim());
  return items;
}

const LIST_SEPS = [", ", "|", "; ", ","];

// Decide whether a column holds lists. Returns { sep, python, stripParens } or null.
function detectList(values) {
  const distinct = [...new Set(values)];
  if (distinct.length < 3) return null;

  const pyCount = distinct.filter((v) => /^\[.*\]$/.test(v)).length;
  if (pyCount / distinct.length > 0.9) {
    return { sep: null, python: true, stripParens: false };
  }

  for (const sep of LIST_SEPS) {
    const hits = distinct.filter((v) => v.includes(sep));
    if (hits.length / distinct.length < 0.1 || hits.length < 3) continue;
    // Row-weighted: occasional commas in labels ("Korea, South") are not lists.
    let rowHits = 0;
    for (const v of values) if (v.includes(sep)) rowHits++;
    if (rowHits / values.length < 0.08) continue;
    // Unique labels that only sometimes contain the separator ("American President, The (1995)").
    if (distinct.length / values.length > 0.9 && rowHits / values.length < 0.5) continue;
    if (sep === "," && distinct.filter((v) => v.includes(", ")).length > hits.length * 0.5) continue;

    let twoPart = 0, words = 0, chars = 0, parts = 0, parenParts = 0;
    const itemCounts = new Map();
    for (const v of hits) {
      const p = v.split(sep).map((x) => x.trim()).filter(Boolean);
      if (p.length === 2) twoPart++;
      for (const x of p) {
        parts++;
        chars += x.length;
        words += x.split(/\s+/).length;
        if (/\([^)]*\)\s*$/.test(x)) parenParts++;
        const key = x.replace(/\s*\([^)]*\)\s*$/, "");
        itemCounts.set(key, (itemCounts.get(key) || 0) + 1);
      }
    }
    if (parts === 0) continue;
    // "SURNAME, Given" or "August 14, 2020": always two parts, not a list.
    if (twoPart / hits.length > 0.95) continue;
    // Prose, not a list.
    if (words / parts > 4.5 || chars / parts > 40) continue;
    // List items should recur across rows (genres, countries, actors);
    // addresses and free text do not.
    if (itemCounts.size / parts > 0.8) continue;
    return { sep, python: false, stripParens: parenParts / parts > 0.2 };
  }
  return null;
}

function splitList(v, spec) {
  if (!v) return [];
  let items = spec.python ? splitPythonList(v) : v.split(spec.sep);
  items = items.map((x) => {
    let t = x.trim().replace(/^["']+|["']+$/g, "");
    if (spec.stripParens) t = t.replace(/\s*\([^)]*\)\s*$/, "");
    return t.replace(/,\s*/g, " ").trim();
  }).filter((x) => x && !isNullToken(x));
  return [...new Set(items)];
}

// ---------- awards ----------

function parseAwards(text) {
  const r = { Oscar_wins: 0, Oscar_noms: 0, Other_wins: 0, Other_noms: 0 };
  if (!text) return r;
  let m;
  if ((m = text.match(/[Ww]on (\d+) Oscar/))) r.Oscar_wins = +m[1];
  if ((m = text.match(/[Nn]ominated for (\d+) Oscar/))) r.Oscar_noms = +m[1];
  if ((m = text.match(/(?:Another |^)(\d+) wins?/))) r.Other_wins = +m[1];
  if ((m = text.match(/(\d+) nominations?/))) r.Other_noms = +m[1];
  return r;
}

// ---------- binning (for Breakdown range dimensions) ----------

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return n * p;
}

export function formatNum(n) {
  const a = Math.abs(n);
  if (a >= 1e9) return +(n / 1e9).toPrecision(3) + "B";
  if (a >= 1e6) return +(n / 1e6).toPrecision(3) + "M";
  if (a >= 1e4) return +(n / 1e3).toPrecision(3) + "K";
  return String(+n.toPrecision(4));
}

// Equal-width "nice" bins between the 2nd and 98th percentile, with open
// ends. Returns { edges, labels } or null.
function makeBins(sortedNums, unit) {
  const n = sortedNums.length;
  if (n < 20) return null;
  const lo = sortedNums[Math.floor(n * 0.02)];
  const hi = sortedNums[Math.floor(n * 0.98)];
  if (!(hi > lo)) return null;
  const step = niceStep((hi - lo) / 8);
  const start = Math.floor(lo / step) * step;
  const edges = [];
  for (let e = start; e <= hi + step * 0.001; e += step) edges.push(+e.toPrecision(12));
  if (edges.length < 3) return null;
  const u = unit && unit !== "%" && !unit.startsWith("/") ? " " + unit : unit === "%" ? "%" : "";
  const labels = [];
  labels.push(`< ${formatNum(edges[1])}${u}`);
  for (let i = 1; i < edges.length - 1; i++) labels.push(`${formatNum(edges[i])}–${formatNum(edges[i + 1])}${u}`);
  labels.push(`≥ ${formatNum(edges[edges.length - 1])}${u}`);
  return { edges: edges.slice(1), labels }; // value < edges[i] → labels[i]
}

export function binIndex(bins, v) {
  if (v == null || !isFinite(v)) return -1;
  let i = 0;
  while (i < bins.edges.length && v >= bins.edges[i]) i++;
  return i;
}

// ---------- dimension scoring ----------

function dimScore(col, rowCount, position) {
  const c = col.cardinality;
  if (c < 2) return 0;
  let g;
  if (c === 2) g = 0.35;
  else if (c <= 4) g = 0.7;
  else if (c <= 60) g = 1;
  else if (c <= 200) g = 0.8;
  else if (c <= 1000) g = 0.5;
  else g = 0.25;
  if (col.kind === "list") g *= 1.25;
  if (col.kind === "boolean") g *= 0.6;
  if (col.kind === "year") g *= 0.85;
  if (col.derived === "month") g *= 0.6;
  if (col.derived === "range") g *= 0.5;
  if (col.kind === "ordinal" && !col.derived) g *= 0.7;
  if (ID_NAME.test(col.name)) g *= 0.6;
  // Earlier columns are usually more important to whoever made the file.
  const pos = 1 - Math.min(position, 60) * 0.004;
  return +(g * Math.sqrt(col.fill) * pos).toFixed(4);
}

// ---------- main ----------

export function analyzeDataset(inputRows, options = {}) {
  const imageBaseUrl = options.imageBaseUrl || "";
  // options.repeated, from parseSQLite: tables whose rows repeat in the view.
  const repeatedFrom = new Map();
  for (const t of options.repeated || []) for (const c of t.columns) repeatedFrom.set(c, t);
  const rawNames = inputRows.length ? Object.keys(inputRows[0]) : [];
  const transforms = [];

  // Unique clean names.
  const used = new Set();
  const names = rawNames.map((r) => {
    let n = cleanName(r), k = n, i = 2;
    while (used.has(k.toLowerCase())) k = `${n}_${i++}`;
    used.add(k.toLowerCase());
    return k;
  });

  // Drop rows that are entirely empty.
  const src = inputRows.filter((r) => rawNames.some((h) => !isNullToken(r[h])));
  const N = src.length;
  const out = src.map(() => ({}));
  const columns = [];
  const add = (col) => { columns.push(col); return col; };

  let monthDone = false; // only the first date column gets a month dimension
  const SAMPLE = N > 50000 ? 50000 : N;
  const stride = N / SAMPLE;

  rawNames.forEach((raw, ci) => {
    const name = names[ci];
    const label = String(raw).trim() || name;
    const vals = src.map((r) => (isNullToken(r[raw]) ? "" : String(r[raw]).trim()));
    const nonEmpty = [];
    for (let i = 0; i < SAMPLE; i++) {
      const v = vals[Math.floor(i * stride)];
      if (v !== "") nonEmpty.push(v);
    }
    const fill = SAMPLE ? nonEmpty.length / SAMPLE : 0;
    const distinctSet = new Set(nonEmpty);
    const distinct = distinctSet.size;
    const base = { name, label, source: raw, fill, position: ci };

    const store = (col, valueFn) => {
      for (let i = 0; i < N; i++) out[i][col.name] = valueFn(vals[i], i);
      return add(col);
    };

    if (distinct === 0) {
      store({ ...base, role: "hidden", kind: "text", cardinality: 0, reason: "empty" }, (v) => v);
      return;
    }
    if (distinct === 1) {
      store({ ...base, role: "hidden", kind: "text", cardinality: 1, reason: `constant (${[...distinctSet][0]})` }, (v) => v);
      return;
    }

    // URLs and images
    const urlLike = nonEmpty.filter((v) => /^https?:\/\//i.test(v)).length / nonEmpty.length;
    const relImage = nonEmpty.filter((v) => /^\/?[\w\-./]+$/.test(v) && IMAGE_EXT.test(v)).length / nonEmpty.length;
    if (urlLike > 0.8 || (relImage > 0.9 && (imageBaseUrl || IMAGE_NAME.test(name)))) {
      const imgExt = nonEmpty.filter((v) => IMAGE_EXT.test(v)).length / nonEmpty.length;
      const isImage = IMAGE_NAME.test(name) || imgExt > 0.5;
      const retired = isImage ? nonEmpty.filter((v) => AMAZON_RENDERING.test(v)).length : 0;
      if (retired) transforms.push({ type: "parse", description: `"${name}": shortened ${retired.toLocaleString()} Amazon image URLs that no longer load in their long form`, columns: [name] });
      store({
        ...base, role: "detail", kind: isImage ? "image" : "link", cardinality: distinct,
        imageBaseUrl: isImage && relImage > 0.9 ? imageBaseUrl : "",
      }, retired ? (v) => v.replace(AMAZON_RENDERING, "$1") : (v) => v);
      return;
    }

    // Hashes / opaque identifiers
    if (nonEmpty.filter((v) => /^[0-9a-f]{20,}$/i.test(v)).length / nonEmpty.length > 0.9) {
      store({ ...base, role: "hidden", kind: "id", cardinality: distinct, reason: "hash values" }, (v) => v);
      return;
    }

    // Booleans
    const lowerDistinct = [...distinctSet].map((v) => v.toLowerCase());
    if (distinct === 2 && lowerDistinct.every((v) => ["true", "false", "yes", "no", "y", "n", "t", "f", "0", "1"].includes(v))) {
      store({ ...base, role: "dimension", kind: "boolean", cardinality: 2 }, (v) => v);
      return;
    }

    // Numbers
    const parsed = nonEmpty.map(parseLooseNumber);
    const numOk = parsed.filter(Boolean);
    const junk = new Set(nonEmpty.filter((v, i) => !parsed[i]));
    const numFrac = numOk.length / nonEmpty.length;
    // Mostly numbers, with a few stray labels ("Get", "FREE Delivery") treated as missing.
    if (numFrac >= 0.95 || (numFrac >= 0.8 && junk.size <= 10)) {
      if (junk.size) transforms.push({ type: "parse", description: `"${name}": ignored non-numeric values ${[...junk].slice(0, 4).map((j) => JSON.stringify(j)).join(", ")}`, columns: [name] });
      const unitCounts = {};
      numOk.forEach((p) => { unitCounts[p.unit] = (unitCounts[p.unit] || 0) + 1; });
      const [topUnit, topCount] = Object.entries(unitCounts).sort((a, b) => b[1] - a[1])[0];
      if (topCount / numOk.length >= 0.9) {
        const nums = numOk.map((p) => p.value);
        const allInt = nums.every((x) => Number.isInteger(x));
        const min = Math.min(...nums), max = Math.max(...nums);
        const dn = new Set(nums).size;
        const toNum = (v) => {
          if (v === "") return null;
          const p = parseLooseNumber(v);
          return p ? p.value : null;
        };
        const unit = topUnit;
        if (unit && unit !== "") {
          transforms.push({ type: "parse", description: `Parsed "${name}" as a number (unit: ${unit})`, columns: [name] });
        } else if (numOk.some((p, i) => /[$€£₹¥,%]/.test(nonEmpty[i]))) {
          transforms.push({ type: "parse", description: `Parsed "${name}" as a number (removed $ , %)`, columns: [name] });
        }

        // Identifiers: unique integers or id-like names with high cardinality.
        if ((ID_NAME.test(name) && dn > 0.3 * nonEmpty.length) || (allInt && dn === nonEmpty.length && dn > 50 && !/year/i.test(name))) {
          store({ ...base, role: "hidden", kind: "id", cardinality: dn, reason: "identifier" }, (v) => v);
          return;
        }
        // Years
        if (allInt && min >= 1800 && max <= 2100 && (/(year|yr|season|decade)/i.test(name) || dn <= 150)) {
          store({ ...base, role: "dimension", kind: "year", cardinality: dn, ordinal: true }, (v) => {
            const n = toNum(v);
            return n == null ? "" : String(n);
          });
          return;
        }
        // Seasons, episodes, etc.: ordered categories even when there are many.
        if (allInt && ORDINAL_NAME.test(name) && dn <= 100) {
          store({ ...base, role: "dimension", kind: "ordinal", cardinality: dn, ordinal: true }, (v) => {
            const n = toNum(v);
            return n == null ? "" : String(n);
          });
          return;
        }
        // Small integer sets: categories with a natural order (key, season, episode, 0/1 flags).
        if (allInt && dn <= 15 && max - min <= 30) {
          const alsoMeasure = !ORDINAL_NAME.test(name) && !ID_NAME.test(name) && dn > 2;
          store({
            ...base, role: "dimension", kind: dn === 2 ? "boolean" : "ordinal", cardinality: dn, ordinal: true,
            alsoMeasure, agg: alsoMeasure ? (SUM_NAME.test(name) ? "SUM" : "AVG") : undefined, unit,
          }, (v) => {
            const n = toNum(v);
            return n == null ? "" : String(n);
          });
          return;
        }
        // Low-cardinality integer codes (employee_id 1..9, ship_via): categories.
        if (allInt && ID_NAME.test(name)) {
          store({ ...base, role: "dimension", kind: "category", cardinality: dn }, (v) => v);
          return;
        }
        // Measures
        let agg;
        if (SUM_NAME.test(name) && !/(rate|avg|average|mean|pct|percent|share)/i.test(name)) agg = "SUM";
        else if (AVG_NAME.test(name)) agg = "AVG";
        else agg = "AVG";
        const sorted = nums.slice().sort((a, b) => a - b);
        store({
          ...base, role: "measure", kind: "number", cardinality: dn, agg, unit,
          min, max, integer: allInt, bins: makeBins(sorted, unit),
        }, (v) => toNum(v));
        return;
      }
    }

    // Dates
    const dates = nonEmpty.map(parseDate);
    const dateOk = dates.filter(Boolean);
    if (dateOk.length / nonEmpty.length >= 0.9) {
      const years = dateOk.map((d) => d.y);
      const span = Math.max(...years) - Math.min(...years);
      store({ ...base, role: "detail", kind: "date", cardinality: distinct }, (v) => v);
      const yName = uniqueName(/date$/i.test(name) && name.length > 4 ? name.replace(/_?date$/i, "") + "_year" : name + "_year");
      const yCol = add({ name: yName, label: yName, source: raw, fill, position: ci + 0.1, role: "dimension", kind: "year", derived: "year", from: name, ordinal: true });
      const ys = new Set();
      for (let i = 0; i < N; i++) {
        const d = vals[i] ? parseDate(vals[i]) : null;
        out[i][yName] = d ? String(d.y) : "";
        if (d) ys.add(d.y);
      }
      yCol.cardinality = ys.size;
      transforms.push({ type: "derive", description: `Truncated date "${name}" to year: ${yName}`, columns: [name, yName] });
      if (span <= 4 && !monthDone) {
        monthDone = true;
        const mName = uniqueName(yName.replace(/_year$/, "_month"));
        const mCol = add({ name: mName, label: mName, source: raw, fill, position: ci + 0.2, role: "dimension", kind: "ordinal", derived: "month", from: name, ordinal: true });
        const ms = new Set();
        for (let i = 0; i < N; i++) {
          const d = vals[i] ? parseDate(vals[i]) : null;
          out[i][mName] = d ? `${d.y}-${String(d.m).padStart(2, "0")}` : "";
          if (d) ms.add(out[i][mName]);
        }
        mCol.cardinality = ms.size;
        transforms.push({ type: "derive", description: `Truncated date "${name}" to month: ${mName}`, columns: [name, mName] });
      }
      return;
    }

    // Award text (IMDB style)
    if (/^awards?$/i.test(name) && nonEmpty.filter((v) => /(win|nomination|Oscar)/i.test(v)).length / nonEmpty.length > 0.5) {
      store({ ...base, role: "detail", kind: "text", cardinality: distinct }, (v) => v);
      for (const f of ["Oscar_wins", "Oscar_noms", "Other_wins", "Other_noms"]) {
        const fName = uniqueName(f);
        const fCol = add({ name: fName, label: fName.replace(/_/g, " "), source: raw, fill: 1, position: ci + 0.1, role: "measure", kind: "number", agg: "SUM", derived: "awards", from: name, integer: true, cardinality: 0 });
        const seen = new Set();
        for (let i = 0; i < N; i++) { out[i][fName] = parseAwards(vals[i])[f]; seen.add(out[i][fName]); }
        fCol.cardinality = seen.size;
      }
      transforms.push({ type: "parse", description: `Parsed "${name}" into Oscar_wins, Oscar_noms, Other_wins, Other_noms`, columns: [name] });
      return;
    }

    const avgLen = nonEmpty.reduce((s, v) => s + v.length, 0) / nonEmpty.length;

    // Lists
    const listSpec = avgLen < 400 ? detectList(nonEmpty) : null;
    if (listSpec) {
      const items = new Set();
      let multi = 0;
      for (let i = 0; i < N; i++) {
        const parts = splitList(vals[i], listSpec);
        if (parts.length > 1) multi++;
        parts.forEach((p) => items.add(p));
        out[i][name] = parts.join(", ");
      }
      const hexItems = [...items].filter((x) => /^#[0-9a-f]{3,8}$/i.test(x)).length;
      if (hexItems / items.size > 0.8) {
        add({ ...base, role: "detail", kind: "list", cardinality: items.size, reason: "color codes" });
        return;
      }
      add({ ...base, role: "dimension", kind: "list", cardinality: items.size, listSep: listSpec.python ? "python" : listSpec.sep, multiFraction: multi / Math.max(1, N) });
      transforms.push({ type: "split", description: `"${name}" holds lists (${items.size} distinct values); a row matches each value in its list`, columns: [name] });
      return;
    }

    // Free text and row-level labels
    const uniqueness = distinct / nonEmpty.length;
    const opaque = nonEmpty.filter((v) => /^[A-Za-z0-9_\-:.]{8,}$/.test(v) && /\d/.test(v) && !/^[A-Za-z]+$/.test(v)).length / nonEmpty.length;
    if (opaque > 0.95 && uniqueness > 0.3) {
      store({ ...base, role: "hidden", kind: "id", cardinality: distinct, reason: "identifier" }, (v) => v);
      return;
    }
    if (avgLen > 80 || (uniqueness > 0.9 && N > 30)) {
      const looksId = ID_NAME.test(name) || nonEmpty.every((v) => !/\s/.test(v)) && nonEmpty.some((v) => /\d/.test(v));
      store({
        ...base, role: looksId ? "hidden" : "detail", kind: looksId ? "id" : "text", cardinality: distinct, avgLen,
        reason: looksId ? "identifier" : avgLen > 80 ? "long text" : "unique per row",
      }, (v) => v);
      // "Toy Story (1995)": derive a year
      const ym = nonEmpty.filter((v) => /\((\d{4})\)\s*$/.test(v)).length / nonEmpty.length;
      if (!looksId && ym > 0.8) {
        const yName = uniqueName("year");
        const ys = new Set();
        for (let i = 0; i < N; i++) {
          const m = vals[i].match(/\((\d{4})\)\s*$/);
          out[i][yName] = m ? m[1] : "";
          if (m) ys.add(m[1]);
        }
        add({ name: yName, label: yName, source: raw, fill: ym, position: ci + 0.1, role: "dimension", kind: "year", derived: "year", from: name, ordinal: true, cardinality: ys.size });
        transforms.push({ type: "derive", description: `Extracted year from "${name}"`, columns: [name, yName] });
      }
      return;
    }

    store({ ...base, role: "dimension", kind: "category", cardinality: distinct, avgLen }, (v) => v);
  });

  function uniqueName(n) {
    let k = n, i = 2;
    while (used.has(k.toLowerCase())) k = `${n}_${i++}`;
    used.add(k.toLowerCase());
    return k;
  }

  for (const c of columns) {
    if (c.derived && c.role === "dimension" && c.cardinality < 2) { c.role = "hidden"; c.reason = "constant"; }
  }

  // One-hot boolean columns that repeat the items of a list column (Bob Ross colors).
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, "");
  for (const L of columns.filter((c) => c.kind === "list")) {
    const items = new Set();
    for (let i = 0; i < N; i++) out[i][L.name].split(", ").forEach((x) => x && items.add(norm(x)));
    const oneHot = columns.filter((c) => c.kind === "boolean" && c.role === "dimension" && items.has(norm(c.label)));
    if (oneHot.length >= 3) {
      oneHot.forEach((c) => { c.role = "hidden"; c.reason = `one-hot copy of ${L.name}`; });
      transforms.push({ type: "exclude", description: `${oneHot.length} yes/no columns repeat the values of "${L.name}"`, columns: oneHot.map((c) => c.name) });
    }
  }

  // Near-duplicate dimensions (Country / Country_code, tournament_id / tournament_name):
  // keep the more readable one.
  const dims = columns.filter((c) => c.role === "dimension");
  const readability = (c) => {
    let s = c.avgLen || 0;
    if (ID_NAME.test(c.name) || /code$/i.test(c.name)) s -= 100;
    if (/name|title/i.test(c.name)) s += 50;
    if (/(email|phone|fax|address|postal|zip|hex)/i.test(c.name)) s -= 50;
    if (c.derived) s -= 50;
    return s;
  };
  for (let a = 0; a < dims.length; a++) {
    for (let b = a + 1; b < dims.length; b++) {
      const A = dims[a], B = dims[b];
      if (A.role !== "dimension" || B.role !== "dimension") continue;
      if (A.kind === "boolean" || B.kind === "boolean" || A.cardinality < 2 || B.cardinality < 2) continue;
      if (Math.abs(A.fill - B.fill) > 0.05) continue;
      if (Math.abs(A.cardinality - B.cardinality) > 0.05 * Math.max(A.cardinality, B.cardinality) + 1) continue;
      const pairs = new Set();
      let rows = 0;
      for (let i = 0; i < N; i += Math.max(1, Math.floor(N / 20000))) {
        const va = out[i][A.name], vb = out[i][B.name];
        if (va === "" || vb === "") continue;
        pairs.add(va + "\u0001" + vb);
        rows++;
      }
      if (rows < 10) continue;
      if (pairs.size <= Math.floor(Math.max(A.cardinality, B.cardinality) * 1.02)) {
        const drop = readability(A) >= readability(B) ? B : A;
        const keep = drop === A ? B : A;
        drop.role = "detail";
        drop.reason = `duplicates ${keep.name}`;
        transforms.push({ type: "exclude", description: `"${drop.name}" duplicates "${keep.name}"`, columns: [drop.name] });
      }
    }
  }

  // Integer "measures" that map 1:1 onto a text dimension are codes (collection / collection_name).
  for (const m of columns.filter((c) => c.role === "measure" && c.integer && !c.derived)) {
    for (const d of columns.filter((c) => c.role === "dimension" && c.kind === "category")) {
      if (Math.abs(m.cardinality - d.cardinality) > 0.03 * d.cardinality + 1) continue;
      const pairs = new Set();
      let rows = 0;
      for (let i = 0; i < N; i++) {
        const x = out[i][m.name], y = out[i][d.name];
        if (x == null || y === "") continue;
        pairs.add(x + "\u0001" + y);
        rows++;
      }
      if (rows >= 10 && pairs.size <= d.cardinality * 1.03 + 1) {
        m.role = "hidden";
        m.kind = "id";
        m.reason = `code for ${d.name}`;
        break;
      }
    }
  }

  // Identical measures (ratings_value vs imdbrating)
  const meas = columns.filter((c) => c.role === "measure");
  for (let a = 0; a < meas.length; a++) {
    for (let b = a + 1; b < meas.length; b++) {
      if (meas[b].role !== "measure" || meas[a].role !== "measure") continue;
      let same = 0, tot = 0;
      for (let i = 0; i < N; i += Math.max(1, Math.floor(N / 5000))) {
        const x = out[i][meas[a].name], y = out[i][meas[b].name];
        if (x == null && y == null) continue;
        tot++;
        if (x === y) same++;
      }
      if (tot > 0 && same / tot > 0.99) {
        let [keep, drop] = meas[a].unit && !meas[b].unit ? [meas[b], meas[a]] : [meas[a], meas[b]];
        if (repeatedFrom.has(keep.source) && !repeatedFrom.has(drop.source)) [keep, drop] = [drop, keep];
        drop.role = "detail";
        drop.reason = `duplicates ${keep.name}`;
        transforms.push({ type: "exclude", description: `"${drop.name}" duplicates "${keep.name}"`, columns: [drop.name] });
      }
    }
  }

  // The grain rule: a number that repeats in the view is a dimension, as its
  // copies can't be totaled and their average is weighted by the repeats. With
  // many values it keeps kind "number" (ranges, slider); with few, they are categories.
  const demoted = new Map();
  for (const c of columns) {
    const from = repeatedFrom.get(c.source);
    if (!from || !(c.role === "measure" || c.alsoMeasure)) continue;
    if (c.role === "measure" && !(c.bins && c.cardinality >= 15)) {
      for (let i = 0; i < N; i++) out[i][c.name] = out[i][c.name] == null ? "" : String(out[i][c.name]);
      c.kind = "ordinal";
      c.ordinal = true;
    }
    c.role = "dimension";
    c.alsoMeasure = false;
    c.agg = "AVG"; // if it is made a measure by hand
    c.reason = `not a measure: ${from.table} rows repeat (${from.rows.toLocaleString()} in ${from.uses.toLocaleString()} rows)`;
    if (!demoted.has(from)) demoted.set(from, []);
    demoted.get(from).push(c.name);
  }
  for (const [from, cols] of demoted) {
    transforms.push({ type: "detect", description: `${cols.map((c) => `"${c}"`).join(", ")}: ${cols.length > 1 ? "dimensions, not measures" : "a dimension, not a measure"}, because each ${from.table} row can repeat (${from.rows.toLocaleString()} in ${from.uses.toLocaleString()} rows)`, columns: cols });
  }

  // User overrides from the Open page. They win over every automatic decision.
  //   overrides = {
  //     columns: { <name>: { role: "dimension" | "measure" | "both" | "detail" | "hidden", agg: "SUM" | "AVG" } },
  //     order:   [<dimension names, best first>],
  //     card:    { image, title, description },
  //   }
  // Columns that were changed keep the automatic decision in c.auto.
  const ov = options.overrides || {};
  const changed = [];
  for (const [name, o] of Object.entries(ov.columns || {})) {
    const c = columns.find((x) => x.name === name);
    if (!c || !o) continue;
    const auto = { role: c.alsoMeasure && c.role === "dimension" ? "both" : c.role, agg: c.agg };
    let role = o.role || auto.role;
    if (c.kind === "list" && (role === "measure" || role === "both")) role = auto.role;
    if (role === auto.role && (!o.agg || o.agg === auto.agg)) continue;
    c.auto = auto;
    c.overridden = true;
    c.alsoMeasure = role === "both";
    c.role = role === "both" ? "dimension" : role;
    if (role === "measure" || role === "both") {
      // Make sure the values are numbers.
      const nums = [];
      for (let i = 0; i < N; i++) {
        const v = out[i][name];
        let n = typeof v === "number" ? v : v == null || v === "" ? null : (parseLooseNumber(v) || {}).value;
        if (n == null || !isFinite(n)) n = null;
        if (role === "measure") out[i][name] = n;
        if (n != null) nums.push(n);
      }
      if (role === "measure" && c.kind !== "number") {
        nums.sort((a, b) => a - b);
        c.kind = "number";
        c.ordinal = false;
        c.min = nums[0];
        c.max = nums[nums.length - 1];
        c.integer = nums.every((x) => Number.isInteger(x));
        c.bins = makeBins(nums, c.unit);
        c.cardinality = new Set(nums).size;
      }
      c.agg = o.agg || c.agg || (SUM_NAME.test(name) ? "SUM" : "AVG");
    }
    if (c.role === "dimension" && c.kind === "number") {
      // A measure used as a category: values become text.
      for (let i = 0; i < N; i++) out[i][name] = out[i][name] == null ? "" : String(out[i][name]);
      c.kind = "ordinal";
      c.ordinal = true;
    }
    if (c.role === "dimension" && !c.cardinality) {
      const s = new Set();
      for (let i = 0; i < N; i++) if (out[i][name] !== "") s.add(out[i][name]);
      c.cardinality = s.size;
    }
    if (c.role === "dimension" || c.role === "measure") delete c.reason;
    else c.reason = c.reason || "set by you";
    changed.push(`${name} → ${role}${c.agg && (role === "measure" || role === "both") ? ` (${c.agg})` : ""}`);
  }
  if (changed.length) transforms.push({ type: "override", description: `Changed by you: ${changed.join(", ")}`, columns: Object.keys(ov.columns || {}) });

  // Rollup values: a dimension with an "All ..." or "Total" member that is
  // the sum of the other members (pre-aggregated cubes).
  for (const c of columns) {
    if (c.role !== "dimension" || c.kind === "list" || c.cardinality > 30) continue;
    const counts = new Map();
    for (let i = 0; i < N; i++) {
      const v = out[i][c.name];
      counts.set(v, (counts.get(v) || 0) + 1);
    }
    const roll = [...counts.keys()].find((v) => /^(all\b|total$|overall$)/i.test(v));
    if (roll && counts.get(roll) >= 0.5 * (N / counts.size)) {
      c.rollup = roll;
      transforms.push({ type: "detect", description: `"${c.name}" has a rollup value "${roll}"; totals use it unless "${c.name}" is selected or grouped`, columns: [c.name] });
    }
  }

  // Score dimensions
  for (const c of columns) {
    if (c.role === "dimension") c.score = dimScore(c, N, c.position);
  }

  const avgMeasures = columns.filter((c) => (c.role === "measure" || c.alsoMeasure) && c.agg === "AVG").map((c) => c.name);
  if (avgMeasures.length) {
    transforms.push({ type: "detect", description: `Averaged rather than summed: ${avgMeasures.join(", ")}`, columns: avgMeasures });
  }
  const hidden = columns.filter((c) => c.role === "hidden" || (c.role === "detail" && c.kind === "text" && c.reason));
  if (hidden.length) {
    transforms.push({ type: "exclude", description: `Not used for selection: ${hidden.map((c) => `${c.name} (${c.reason})`).join(", ")}`, columns: hidden.map((c) => c.name) });
  }

  // Card fields: image, title, description
  const image = columns.find((c) => c.kind === "image");
  const textCols = columns.filter((c) => (c.role === "detail" && c.kind === "text") || (c.role === "dimension" && c.kind === "category"));
  const title = textCols
    .filter((c) => (c.avgLen || 0) < 80)
    .sort((a, b) => {
      const pref = (c) => (/^(title|name)$/i.test(c.name) ? 2 : /(title|name|drink)/i.test(c.name) ? 1 : 0);
      const ta = pref(a), tb = pref(b);
      if (ta !== tb) return tb - ta;
      return b.cardinality - a.cardinality || a.position - b.position;
    })[0];
  const description = columns
    .filter((c) => c.kind === "text" && (c.avgLen || 0) >= 60 && (!title || c.name !== title.name))
    .sort((a, b) => (b.avgLen || 0) - (a.avgLen || 0))[0];

  const orderIdx = new Map((ov.order || []).map((n, i) => [n, i]));
  const rank = (c) => (orderIdx.has(c.name) ? orderIdx.get(c.name) : Infinity);
  function cardFields() {
    const auto = {
      image: image ? image.name : "",
      imageBaseUrl: image ? image.imageBaseUrl || "" : "",
      title: title ? title.name : "",
      description: description ? description.name : "",
    };
    const card = { ...auto };
    for (const k of ["image", "title", "description"]) {
      if (ov.card && ov.card[k] != null && (ov.card[k] === "" || columns.some((c) => c.name === ov.card[k]))) card[k] = ov.card[k];
    }
    if (card.image !== auto.image) {
      const ic = columns.find((c) => c.name === card.image);
      card.imageBaseUrl = (ic && ic.imageBaseUrl) || imageBaseUrl;
    }
    card.auto = auto;
    return card;
  }

  const dimensions = columns
    .filter((c) => c.role === "dimension")
    .sort((a, b) => b.score - a.score)
    .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)))
    .map((c) => c.name);
  const measures = columns
    .filter((c) => c.role === "measure" || c.alsoMeasure)
    .sort((a, b) => a.position - b.position)
    .map((c) => c.name);

  return {
    rows: out,
    columns,
    columnMap: Object.fromEntries(columns.map((c) => [c.name, c])),
    dimensions,
    measures,
    card: cardFields(),
    transforms,
    rowCount: N,
  };
}

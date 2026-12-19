// The Open page shared by FilterPanel and Breakdown.
//
// Top: where to get data (the test-datasets catalog, a URL, a local file, and
// any app-specific sources such as Breakdown's MySQL form).
// Below, once a dataset is loaded: what the shared analysis did with it, and
// the schema, which can be edited. Edits are returned to the app as
// "overrides" for analyzeDataset().
//
// One schema serves both apps. Every column has a role:
//   dimension  FilterPanel: checkbox filter     Breakdown: group by / filter
//   measure    FilterPanel: range slider filter Breakdown: SUM or AVG column
//   both       a dimension that is also a measure (small integer scales)
//   detail     shown on cards / in the detail view, not used to select
//   hidden     not shown
// The "filters" in FilterPanel's left panel are the dimensions plus the measures.
//
// Written with React.createElement (no JSX) so both apps can import it from
// node_modules without a transpile step.

import React, { useEffect, useMemo, useState } from "react";

const h = React.createElement;

export const CATALOG_URL = "https://test-datasets.johndimm.org/";
// Read at run time so the list is current without reinstalling this package.
export const CATALOG_JSON = "https://raw.githubusercontent.com/johndimm/test-datasets/main/datasets.json";

let catalogPromise = null;

// Datasets from the test-datasets catalog that can be opened by URL.
export function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = fetch(CATALOG_JSON)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) =>
        list
          .map((d) => {
            let url = "", imageBaseUrl = "";
            try {
              const p = new URL(d.breakdown_url || d.filterpanel_url).searchParams;
              url = p.get("url") || "";
              imageBaseUrl = p.get("imageBaseUrl") || "";
            } catch {
              // no app link
            }
            return { name: d.name, description: d.description, rows: d.rows, url, imageBaseUrl };
          })
          .filter((d) => d.url)
      )
      .catch(() => {
        catalogPromise = null;
        return [];
      });
  }
  return catalogPromise;
}

const ROLES = [
  ["dimension", "Dimension"],
  ["measure", "Measure"],
  ["both", "Dimension + measure"],
  ["detail", "Detail"],
  ["hidden", "Hidden"],
];

const SECTIONS = [
  ["dimension", "Dimensions", "Categories. Checkbox filters in FilterPanel; group-by and filter in Breakdown. Order sets which come first."],
  ["measure", "Measures", "Numbers. Range-slider filters in FilterPanel; totaled or averaged columns in Breakdown."],
  ["detail", "Detail", "Shown on cards and in the detail view, but not used to select."],
  ["hidden", "Hidden", "Not shown."],
];

const label = (name) => String(name).replace(/_/g, " ");

function autoRole(c) {
  if (c.overridden && c.auto) return c.auto.role;
  return c.role === "dimension" && c.alsoMeasure ? "both" : c.role;
}
function autoAgg(c) {
  return c.overridden && c.auto ? c.auto.agg : c.agg;
}

function usage(c, role, agg) {
  const list = c.kind === "list";
  const ranged = c.kind === "number" && autoRole(c) === "dimension";
  const fp = {
    dimension: ranged ? "range slider" : list ? "checkboxes, + etc" : "checkboxes",
    both: "checkboxes",
    measure: "range slider",
    detail: c.kind === "image" ? "card image" : "detail",
    hidden: "—",
  }[role];
  const bd = {
    dimension: ranged ? "group by range" : list ? "group by, + etc" : "group by",
    both: `group by, ${agg || "AVG"}`,
    measure: `${agg || "AVG"}${c.bins && (c.cardinality || 0) >= 15 ? ", + range" : ""}`,
    detail: c.kind === "image" ? "image" : "detail",
    hidden: "—",
  }[role];
  return { fp, bd };
}

function sampleValues(analysis, c, limit = 4) {
  const rows = analysis.rows;
  const step = Math.max(1, Math.floor(rows.length / 3000));
  const counts = new Map();
  for (let i = 0; i < rows.length; i += step) {
    const v = rows[i][c.name];
    if (v == null || v === "") continue;
    const parts = c.kind === "list" ? String(v).split(", ") : [String(v)];
    for (const p of parts) if (p) counts.set(p, (counts.get(p) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  // Unique-per-row columns: frequency means nothing, show the first few.
  return top.slice(0, limit).map(([v]) => (v.length > 40 ? v.slice(0, 38) + "…" : v));
}

function emptyOverrides(o) {
  return !o || (!Object.keys(o.columns || {}).length && !(o.order || []).length && !Object.keys(o.card || {}).length);
}

// ---------- sources ----------

function Sources({ app, onOpenUrl, onOpenFile, extraSources, current }) {
  const [filter, setFilter] = useState("");
  const [url, setUrl] = useState("");
  const [catalog, setCatalog] = useState(null);
  useEffect(() => {
    let live = true;
    loadCatalog().then((list) => live && setCatalog(list));
    return () => { live = false; };
  }, []);
  const shown = (catalog || []).filter((d) => !filter || (d.name + " " + d.description).toLowerCase().includes(filter.toLowerCase()));

  return h(React.Fragment, null,
    h("a", { className: "dsr-back", href: CATALOG_URL }, "← Back to the Test Datasets catalog"),
    h("div", { className: "dsr-sources" },
      h("div", { className: "dsr-card dsr-catalog" },
        h("h3", null, "Test datasets"),
        h("input", { type: "search", placeholder: "Search the catalog", value: filter, onChange: (e) => setFilter(e.target.value) }),
        h("div", { className: "dsr-catalog-list" },
          catalog == null ? h("div", { className: "dsr-small dsr-pad" }, "Loading the catalog…") : null,
          catalog && !catalog.length ? h("div", { className: "dsr-small dsr-pad" }, "Could not load the catalog.") : null,
          shown.map((d) =>
            h("a", {
              key: d.name,
              href: "#",
              className: "dsr-catalog-item" + (current && current.url === d.url ? " dsr-current" : ""),
              title: d.description,
              onClick: (e) => { e.preventDefault(); onOpenUrl(d.url, d.name, d.imageBaseUrl); },
            },
              h("span", { className: "dsr-catalog-name" }, d.name),
              d.rows ? h("span", { className: "dsr-catalog-rows" }, Number(d.rows).toLocaleString()) : null,
            )
          )
        ),
      ),
      h("div", { className: "dsr-col" },
        h("div", { className: "dsr-card" },
          h("h3", null, "From a URL"),
          h("p", { className: "dsr-small" }, "A CSV, TSV, or SQLite file."),
          h("form", {
            className: "dsr-row",
            onSubmit: (e) => { e.preventDefault(); if (url.trim()) onOpenUrl(url.trim()); },
          },
            h("input", { type: "text", placeholder: "https://…/data.csv", value: url, onChange: (e) => setUrl(e.target.value) }),
            h("button", { type: "submit", className: "dsr-btn" }, "Open"),
          ),
        ),
        h("div", { className: "dsr-card" },
          h("h3", null, "From your computer"),
          h("p", { className: "dsr-small" }, "Read in the browser. Nothing is uploaded."),
          h("label", { className: "dsr-btn dsr-file" },
            "Choose file",
            h("input", {
              type: "file",
              accept: ".csv,.tsv,.tab,.txt,.db,.sqlite,.sqlite3",
              onChange: (e) => { const f = e.target.files && e.target.files[0]; if (f) onOpenFile(f); e.target.value = ""; },
            }),
          ),
        ),
        extraSources || null,
      ),
    ),
  );
}

// ---------- schema ----------

function Schema({ app, analysis, overrides, onApply, onExplore, appSettings }) {
  const cols = analysis.columns;
  const samples = useMemo(() => Object.fromEntries(cols.map((c) => [c.name, sampleValues(analysis, c)])), [analysis]);

  const [draft, setDraft] = useState(() => ({
    columns: { ...(overrides.columns || {}) },
    order: overrides.order ? [...overrides.order] : null,
    card: { ...(overrides.card || {}) },
  }));
  const [dirty, setDirty] = useState(false);

  const roleOf = (c) => (draft.columns[c.name] && draft.columns[c.name].role) || autoRole(c);
  const aggOf = (c) => (draft.columns[c.name] && draft.columns[c.name].agg) || autoAgg(c) || "AVG";
  const isDim = (c) => roleOf(c) === "dimension" || roleOf(c) === "both";

  // Dimension order: the draft order, then the analysis order, then anything new.
  const baseOrder = draft.order || analysis.dimensions;
  const idx = (c) => { const i = baseOrder.indexOf(c.name); return i < 0 ? 1e6 + (c.position || 0) : i; };
  const dims = cols.filter(isDim).sort((a, b) => idx(a) - idx(b));

  const sectionOf = (c) => (isDim(c) ? "dimension" : roleOf(c));

  function update(fn) {
    setDraft((d) => { const n = { columns: { ...d.columns }, order: d.order, card: { ...d.card } }; fn(n); return n; });
    setDirty(true);
  }

  function setCol(c, patch) {
    update((d) => {
      const cur = { role: roleOf(c), agg: aggOf(c), ...patch };
      const entry = {};
      if (cur.role !== autoRole(c)) entry.role = cur.role;
      if ((cur.role === "measure" || cur.role === "both") && cur.agg !== (autoAgg(c) || "AVG")) entry.agg = cur.agg;
      if (Object.keys(entry).length) d.columns[c.name] = entry;
      else delete d.columns[c.name];
    });
  }

  function move(c, dir) {
    const names = dims.map((x) => x.name);
    const i = names.indexOf(c.name), j = i + dir;
    if (j < 0 || j >= names.length) return;
    [names[i], names[j]] = [names[j], names[i]];
    update((d) => { d.order = names; });
  }

  function setCard(k, v) {
    update((d) => {
      if (v === (analysis.card.auto || analysis.card)[k]) delete d.card[k];
      else d.card[k] = v;
    });
  }

  function apply() {
    const out = { columns: draft.columns };
    if (draft.order) out.order = dims.map((x) => x.name);
    if (Object.keys(draft.card).length) out.card = draft.card;
    onApply(emptyOverrides(out) ? {} : out);
  }

  const N = analysis.rowCount || analysis.rows.length;
  const hasOverrides = !emptyOverrides(overrides);

  function row(c, i, list) {
    const role = roleOf(c), agg = aggOf(c);
    const u = usage(c, role, agg);
    const changed = !!draft.columns[c.name];
    const dim = sectionOf(c) === "dimension";
    return h("tr", { key: c.name, className: changed ? "dsr-changed" : "" },
      h("td", { className: "dsr-order" },
        dim ? [
          h("button", { key: "u", disabled: i === 0, onClick: () => move(c, -1), title: "Move up" }, "▲"),
          h("button", { key: "d", disabled: i === list.length - 1, onClick: () => move(c, 1), title: "Move down" }, "▼"),
        ] : null,
      ),
      h("td", { className: "dsr-name" },
        h("div", null, label(c.name)),
        c.source && c.source !== c.name && !c.derived ? h("div", { className: "dsr-small" }, c.source) : null,
        c.derived ? h("div", { className: "dsr-small" }, `from ${c.from || c.source}`) : null,
      ),
      h("td", { className: "dsr-kind" }, c.kind + (c.unit ? ` (${c.unit})` : "")),
      h("td", { className: "dsr-num" }, c.cardinality != null ? Number(c.cardinality).toLocaleString() : ""),
      h("td", { className: "dsr-num" }, Math.round((c.fill || 0) * 100) + "%"),
      h("td", { className: "dsr-samples" }, (samples[c.name] || []).join(", "), c.reason ? h("div", { className: "dsr-small dsr-reason" }, c.reason) : null),
      h("td", null,
        h("select", { value: role, onChange: (e) => setCol(c, { role: e.target.value }) },
          ROLES.map(([v, t]) => h("option", { key: v, value: v, disabled: c.kind === "list" && (v === "measure" || v === "both") }, t)),
        ),
        changed ? h("div", { className: "dsr-small" }, `auto: ${autoRole(c)}`) : null,
      ),
      h("td", null,
        role === "measure" || role === "both"
          ? h("select", { value: agg, onChange: (e) => setCol(c, { agg: e.target.value }) },
              h("option", { value: "AVG" }, "Average"),
              h("option", { value: "SUM" }, "Total"),
            )
          : null,
      ),
      h("td", { className: "dsr-use" + (app === "filterpanel" ? " dsr-this" : "") }, u.fp),
      h("td", { className: "dsr-use" + (app === "breakdown" ? " dsr-this" : "") }, u.bd),
    );
  }

  const textCols = cols.filter((c) => c.kind === "text" || c.kind === "category" || c.kind === "list");
  const card = analysis.card;
  const cardVal = (k) => (draft.card[k] != null ? draft.card[k] : (card.auto || card)[k]);
  const cardSelect = (k, options) =>
    h("label", { key: k }, label(k), " ",
      h("select", { value: cardVal(k) || "", onChange: (e) => setCard(k, e.target.value) },
        h("option", { value: "" }, "(none)"),
        options.map((c) => h("option", { key: c.name, value: c.name }, label(c.name))),
      ),
    );

  const buttons = h("div", { className: "dsr-actions" },
    dirty
      ? h("button", { className: "dsr-btn dsr-primary", onClick: apply }, "Apply and explore")
      : h("button", { className: "dsr-btn dsr-primary", onClick: onExplore }, "Explore"),
    dirty ? h("button", { className: "dsr-btn", onClick: () => { setDraft({ columns: { ...(overrides.columns || {}) }, order: overrides.order ? [...overrides.order] : null, card: { ...(overrides.card || {}) } }); setDirty(false); } }, "Undo changes") : null,
    hasOverrides || dirty ? h("button", { className: "dsr-btn", onClick: () => onApply({}) }, "Reset to automatic") : null,
  );

  return h("div", { className: "dsr-schema" },
    buttons,
    h("table", { className: "dsr-table" },
      h("thead", null,
        h("tr", null,
          h("th", null), h("th", null, "Column"), h("th", null, "Kind"), h("th", null, "Distinct"), h("th", null, "Filled"),
          h("th", null, "Most common values"), h("th", null, "Role"), h("th", null, "Aggregate"),
          h("th", { className: app === "filterpanel" ? "dsr-this" : "" }, "FilterPanel"),
          h("th", { className: app === "breakdown" ? "dsr-this" : "" }, "Breakdown"),
        ),
      ),
      SECTIONS.map(([key, title, desc]) => {
        const list = key === "dimension" ? dims : cols.filter((c) => sectionOf(c) === key);
        return h("tbody", { key },
          h("tr", { className: "dsr-section" },
            h("td", { colSpan: 10 }, h("b", null, `${title} (${list.length})`), " — ", desc),
          ),
          list.length ? list.map((c, i) => row(c, i, list)) : h("tr", null, h("td", { colSpan: 10, className: "dsr-small" }, "None")),
        );
      }),
    ),
    h("div", { className: "dsr-card dsr-cards" },
      h("h3", null, "Cards"),
      h("p", { className: "dsr-small" }, "FilterPanel shows rows as cards when there is an image column, with the title and description under the image."),
      h("div", { className: "dsr-row" },
        cardSelect("image", cols.filter((c) => c.kind === "image" || c.kind === "link")),
        cardSelect("title", textCols),
        cardSelect("description", textCols),
      ),
    ),
    appSettings ? h("div", { className: "dsr-card" }, appSettings) : null,
    buttons,
  );
}

// ---------- page ----------

export function OpenPage({
  app,
  analysis,
  source,
  overrides = {},
  loading,
  error,
  onOpenUrl,
  onOpenFile,
  onApply,
  onExplore,
  extraSources,
  appSettings,
  links,
  hideSources,
}) {
  const [showSql, setShowSql] = useState(false);
  const N = analysis ? analysis.rowCount || analysis.rows.length : 0;
  const count = (role) => analysis.columns.filter((c) => c.role === role).length;

  return h("div", { className: "dsr-open" },
    h("style", null, CSS),
    hideSources ? null : h(Sources, { app, onOpenUrl, onOpenFile, extraSources, current: source }),
    loading ? h("div", { className: "dsr-loading" }, h("div", { className: "dsr-spinner" }), "Loading…") : null,
    error ? h("div", { className: "dsr-error" }, error) : null,
    analysis && !loading
      ? h("div", { className: "dsr-dataset" },
          h("h2", null, (source && source.name) || "Current dataset"),
          h("p", { className: "dsr-summary" },
            `${N.toLocaleString()} rows · ${analysis.columns.length} columns: ${count("dimension")} dimensions, ${analysis.measures.length} measures, ${count("detail")} detail, ${count("hidden")} hidden`,
          ),
          source && source.url ? h("p", { className: "dsr-small" }, "Source: ", h("a", { href: source.url, target: "_blank", rel: "noopener noreferrer" }, source.url)) : null,
          source && source.sql
            ? h("div", { className: "dsr-small" },
                `Joined from a SQLite database (fact table ${source.table || "?"}). `,
                h("a", { href: "#", onClick: (e) => { e.preventDefault(); setShowSql(!showSql); } }, showSql ? "Hide SQL" : "Show SQL"),
                showSql ? h("pre", { className: "dsr-sql" }, source.sql.replace(/ (FROM|LEFT JOIN) /g, "\n$1 ").replace(/, (?=t\d+\.|\(SELECT)/g, ",\n  ")) : null,
              )
            : null,
          analysis.transforms.length
            ? h("div", { className: "dsr-card" },
                h("h3", null, "What the analysis did"),
                h("ul", { className: "dsr-transforms" },
                  analysis.transforms.map((t, i) => h("li", { key: i, className: "dsr-t-" + t.type }, t.description)),
                ),
              )
            : null,
          h(Schema, {
            key: JSON.stringify(overrides) + "|" + analysis.columns.length + "|" + ((source && source.url) || ""),
            app, analysis, overrides, onApply, onExplore, appSettings,
          }),
        )
      : null,
    links && links.length
      ? h("div", { className: "dsr-links" }, links.map((l) => h("a", { key: l.href, href: l.href }, l.label)))
      : null,
  );
}

const CSS = `
.dsr-open { max-width: 1200px; margin: 0 auto; padding: 20px 16px 60px; color: #222; font-size: 14px; line-height: 1.4;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
.dsr-open h2 { font-size: 20px; margin: 28px 0 4px; }
.dsr-open h3 { font-size: 15px; margin: 0 0 8px; }
.dsr-open a { color: #2244aa; }
.dsr-small { font-size: 12px; color: #666; margin: 2px 0; }
.dsr-back { display: inline-block; margin-bottom: 14px; font-size: 14px; }
.dsr-sources { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
@media (max-width: 720px) { .dsr-sources { grid-template-columns: minmax(0, 1fr); } }
.dsr-col { display: flex; flex-direction: column; gap: 14px; }
.dsr-card { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 14px; margin-top: 14px; }
.dsr-sources .dsr-card { margin-top: 0; }
.dsr-catalog input[type=search] { width: 100%; box-sizing: border-box; margin-bottom: 8px; }
.dsr-catalog-list { max-height: 260px; overflow-y: auto; border: 1px solid #eee; border-radius: 6px; margin-bottom: 6px; }
.dsr-catalog-item { display: flex; justify-content: space-between; gap: 8px; padding: 6px 10px; text-decoration: none; color: #222 !important; border-bottom: 1px solid #f0f0f0; }
.dsr-catalog-item:hover { background: #f0f3ff; }
.dsr-catalog-item.dsr-current { background: #e6ecff; font-weight: 600; }
.dsr-pad { padding: 8px 10px; }
.dsr-catalog-rows { color: #888; font-size: 12px; font-variant-numeric: tabular-nums; }
.dsr-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.dsr-row input[type=text] { flex: 1; min-width: 180px; }
.dsr-open input[type=text], .dsr-open input[type=search], .dsr-open select { padding: 5px 7px; border: 1px solid #bbb; border-radius: 5px; font-size: 13px; background: #fff; color: #222; }
.dsr-btn { display: inline-block; padding: 6px 14px; border: 1px solid #99a; border-radius: 6px; background: #f4f4f8; color: #222; cursor: pointer; font-size: 13px; }
.dsr-btn:hover { background: #e8e8f0; }
.dsr-primary { background: #221177; border-color: #221177; color: #fff; }
.dsr-primary:hover { background: #110066; }
.dsr-file input { display: none; }
.dsr-summary { margin: 0 0 4px; color: #444; }
.dsr-sql { background: #f6f6f6; padding: 10px; overflow-x: auto; font-size: 12px; white-space: pre; }
.dsr-transforms { margin: 0; padding-left: 18px; }
.dsr-transforms li { margin: 3px 0; }
.dsr-t-override { color: #a05a00; font-weight: 600; }
.dsr-actions { display: flex; gap: 8px; margin: 16px 0; flex-wrap: wrap; }
.dsr-schema { overflow-x: auto; }
.dsr-table { border-collapse: collapse; width: 100%; background: #fff; font-size: 13px; }
.dsr-table th { text-align: left; font-weight: 600; padding: 6px; border-bottom: 2px solid #ccc; white-space: nowrap; }
.dsr-table td { padding: 5px 6px; border-bottom: 1px solid #eee; vertical-align: top; }
.dsr-section td { background: #f3f3f7; padding-top: 10px; font-size: 12px; color: #555; }
.dsr-section b { color: #222; font-size: 13px; }
.dsr-order { white-space: nowrap; width: 1%; }
.dsr-order button { border: none; background: none; cursor: pointer; font-size: 10px; color: #445; padding: 0 2px; }
.dsr-order button:disabled { color: #ccc; cursor: default; }
.dsr-name { font-weight: 600; }
.dsr-name .dsr-small { font-weight: normal; }
.dsr-kind { color: #555; white-space: nowrap; }
.dsr-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-samples { color: #555; max-width: 280px; }
.dsr-reason { font-style: italic; }
.dsr-use { color: #777; white-space: nowrap; font-size: 12px; }
.dsr-this { color: #221177; font-weight: 600; }
.dsr-changed td { background: #fff8e6; }
.dsr-cards label { font-size: 13px; }
.dsr-loading { display: flex; align-items: center; gap: 10px; margin: 30px 0; color: #555; }
.dsr-spinner { width: 22px; height: 22px; border: 3px solid #ccd; border-top-color: #221177; border-radius: 50%; animation: dsr-spin 1s linear infinite; }
@keyframes dsr-spin { to { transform: rotate(360deg); } }
.dsr-error { margin: 20px 0; padding: 12px; background: #fff0f0; border: 1px solid #e99; border-radius: 6px; color: #900; }
.dsr-links { margin-top: 30px; display: flex; gap: 16px; font-size: 13px; }
`;

export default OpenPage;

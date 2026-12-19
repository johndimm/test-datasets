# Development Diary

Notes on how FilterPanel, Breakdown, and this catalog evolved: what was decided, why, and what is still open. Newest entries first.

Related documents:
- [user-guide.html](user-guide.html): every rule and threshold the apps use.
- [guide.html](guide.html): the short introduction.
- [dataset-notes.md](dataset-notes.md): per-dataset review notes.

---

## 2026-12-18: data.world is gone; Source links corrected

- **Why.** data.world retired its open data community on 2026-07-13 and says it is deleting the data. Its pages now redirect to a goodbye page.
- **Movies** loads from `csv/IMDBdata_MainData_poster_refresh.csv` here, byte-identical to the data.world file. The original page has no working copy, the Internet Archive included, so there is no Source link.
- **Olympics** is `olympics-kaggle/olympics_1896_2014.csv`: the Guardian's `summer.csv` and `winter.csv` from Kaggle (CC BY-SA 4.0), concatenated, with a Season column. Same medals as the old file, but countries are codes only.
- **A Source link points at the data we serve**, not just its topic. Fixed for Video Game Sales, MovieLens, Firearm Deaths, Sakila, Cocktails and Zara.
- **FilterPanel** moves to `/` when a file is opened over a URL dataset, so the address doesn't name the old dataset and the file doesn't inherit its `imageBaseUrl`.
- **Workflow.** Commits go straight to `main` (`master` in the app repos). No branches or PRs, since there is one developer.
- **Open issues closed.**
  - Breakdown also moves to `/` for a file or server table opened over a URL dataset.
  - Breakdown no longer closes the Open page when a load finishes. That was the "ignored early click": it happens only during loading.
  - Breakdown's Open page fits narrow windows. Phones were never affected: their viewport is 1200px.
  - FilterPanel keeps its filters through Open → Explore.
  - Catalog stats fixed. Amazon is 551,585 rows in 112 categories of 9 columns; its browse page counted the combined file too, and linked to it though it isn't in the repository. Firearms is renamed, as it is national only.
- **Cards and images.**
  - FilterPanel cards take their height from the image, so there is no gray band under landscape or square ones, whose titles now sit below the image. A card with neither image nor description is just its title. When short cards don't fill the window, more load.
  - A FilterPanel card no longer inherits "broken image" from the item that held its position before a filter.
  - Amazon answers 400 to image URLs with a `/W/IMAGERENDERING…/` segment (183,479 of 551,585). The reader drops the segment and leaves the CSVs as they are. This explains the 2026-12-16 note blaming hotlink protection.
  - The reader decodes escapes in Python-style lists, so Bob Ross's `Midnight Black\r\n` counts as Midnight Black (317 paintings).
  - Breakdown applies `imageBaseUrl` when it draws an image, as FilterPanel does, so Horror posters show (196 of 196 in the detail view that had none). It isn't applied to stored values, because search looks in image columns.
- **Titles, Chinook, posters.**
  - FilterPanel links from the catalog, the Amazon page and Examples pass `title`, so the header shows a name, not the URL.
  - `chinook.csv` has all 2,240 invoice lines: `chinook.db` joined, ordered by `InvoiceLineId`. The first 1,000 rows are byte-identical to the old file.
  - Movies: 717 of the 730 dead or missing posters are replaced, so the file is no longer byte-identical to data.world's. 17 are the same IMDb image on its new host, 700 are TMDB posters matched by IMDb ID. 13 have no replacement.
  - Cocktails: Rum Screwdriver has TheCocktailDB's current image.
- **Grain of a fact view.**
  - A number can be a measure only if each row of its table appears at most once in the view. The test is repeats, not row counts: Sakila's 16,044 rentals join 16,049 payments and none repeats.
  - The reader checks each join when it flattens SQLite and passes `repeated` to `analyzeDataset`. Such numbers become dimensions (ranges in Breakdown, sliders in FilterPanel), and the Open page can switch them back.
  - A flat CSV has lost its table boundaries, and guessing them flagged real measures in four datasets, so there is no guess. The SELECT that writes the CSV must get the grain right.
  - `chinook.csv` has `Sales` (price × quantity) in place of `Total` and the two prices.
- **Detail in Breakdown.** Clicking a count no longer widens the report's columns. The detail has its own box, as wide as the view, that scrolls both ways under a sticky header.
- **Still open.**
  - The detail box is tested in Chromium and WebKit, not Firefox.
  - The catalog's and Amazon page's app links, and the apps' link back to the catalog, point at production when run locally. Meanwhile, the Open page of a local app lists the catalog and stays local.
  - `chinook.csv` averages `Milliseconds` and `Bytes` over invoice lines, since a CSV can't carry its grain. `chinook.db` gets this right.
  - Server databases (one table or view) don't get the grain check.
  - Nothing credits TMDB for the 700 Movies posters and the Horror posters, as TMDB asks.
  - 13 movies have no poster. Only a sample of the shortened Amazon image URLs has been loaded.
  - The Postgres end-to-end check wasn't rerun after the last releases.
  - The Datasette plugin's bundle hasn't been rebuilt with these changes.

---

## 2026-12-18: One Open link, with the way back to the catalog

- **One link.** FilterPanel had two Open links. The one in the left panel reloaded `/` and lost the dataset and schema. It is now the only one and opens the Open page in place, like Breakdown's.
- **Back to the catalog.** The link is at the top of the Open page, so the explore views don't need a second link. It replaces "About these datasets" and uses the same tab. This reverses the earlier "No link back to the catalog" decision. The Datasette plugin hides the sources, and this link with them.
- **Same dataset again.** Picking the dataset already loaded in FilterPanel reloads it. Before, it stayed on the Open page.
- **Still open.** FilterPanel clears filters on Open → Explore. Breakdown ignores an Open click made just after a dataset appears. Breakdown's Open page is 1049px wide on a 390px screen. The catalog link and app buttons point at production when run locally.

---

## 2026-12-17: Summary tables and server-side SQL

Repos: `test-datasets` and `breakdown`, branch `summary-tables`. `filterpanel-csv`, branch `fix-stale-build-cache`.

### Goal

When the fact table is large, a summary table (GROUP BY all dimensions, all measures) drives Breakdown, and the fact table is used only for detail. It is only for large tables, and it is built with SQL alone. For MySQL and Postgres nothing is copied into SQLite, and the user gets the SQL to run the build. This returns to the design of `db/stored_procedures.sql`.

### Decisions

- **All dimensions rarely compress.** Babynames: 1,924,665 rows make 1,924,644 groups. Without `name`, at most 3,536. So dimensions are left out to fit 50,000 rows.
- **Which to leave out.** Rank order alone dropped 21 of 30 Hotels dimensions. Fewest values first dropped `carrier` and `dest` from Flights. The rule is the top three, then fewest values first.
- **Store SUM and COUNT, not AVG.** The row count is `SUM(__rows)`. The old procedures ran `count(*)` on the summary, which undercounts whenever rows collapse.
- **SQLite search** summarizes the matching fact rows once per search, because it covers columns that are not in the summary. Server search covers only dimensions, to avoid scanning the fact table.
- **Rounding.** Aggregates from a SQLite summary keep 15 significant digits. Adding partial sums otherwise changes rounding and breaks ties.
- **Local runs only.** `/api/sql` connects to any host it is given, so it is off unless started by `npm run dev`, which listens on 127.0.0.1 only. `/api/mysql-query`, which it replaces, was open on the public site.
- **The user runs the build.** Breakdown's queries run in read-only transactions. These block writes to tables but not functions like `lo_export` called as a superuser, so a SELECT-only user is recommended.

### Fixed along the way

- **FilterPanel production: "loadOverrides is not a function".** Webpack's cache, which Vercel restores, trusts `node_modules` by package version, and `dataset-reader` is always 1.0.0. A reader change was built against the old module. Both apps' build scripts now clear `.next/cache/webpack`.
- **Layout.** `8fb13f3` accidentally deleted the `@media (max-width: 700px)` line, putting dimensions on top at every width. That is now the intended default, with a left-panel setting on the Open page.
- **Catalog.** Each app has one button, with its grade in it.

### Still open

- Server suggestions come from the first 100,000 rows, which misleads on sorted tables.
- No TLS option for database connections, which many hosted databases require.
- A column named `g` breaks blanks-last sorting in SQLite, because it collides with the query's alias.
- Building the SQLite summary adds 5 to 8 seconds to loading the large test files.

---

## 2026-12-17: One Open page for both apps

### Goal

FilterPanel and Breakdown each had their own open dialog, and only Breakdown had a Schema page. The data loading and analysis underneath were already shared, so the page in front of them should be too. The page should show the analysis and the schema, and let you edit the schema.

Repos: `test-datasets`, `breakdown`, `filterpanel-csv`. Branch `unified-open-page` in all three.

### One schema for two apps

The question was how to edit one schema when the apps use columns differently. The answer is that they already share one: every column has a role from the shared analysis. FilterPanel's "filters" (the left panel) are the dimensions (checkboxes) plus the measures (range sliders). Breakdown groups by the dimensions and totals or averages the measures. So the Open page edits roles. Two read-only columns show what each role means in each app, and the column for the current app is highlighted. The "dimension + measure" role (small integer scales) was already in the analysis as `alsoMeasure`. It is now a role you can choose.

### What was built

- **`analyzeDataset(rows, { overrides })`** in `reader/analyze.js`. Overrides are `{ columns: { name: { role, agg } }, order: [dimensions], card: { image, title, description } }`. They are applied after all the automatic passes and win over them. When a column becomes a measure, its values are parsed as numbers and it gets bins. When it becomes a dimension, its values become text. Changed columns keep the automatic choice in `c.auto`, and a "Changed by you" note is added to the transforms.
- **`reader/open-page.js`**: the `OpenPage` React component. It is written with `React.createElement` (no JSX) so FilterPanel's Next 12 can import it from `node_modules` without a transpile step. React is a peer dependency. Its styles are injected and prefixed `dsr-`.
  - Sources: the catalog (fetched at run time from `datasets.json` on GitHub, so it stays current without reinstalling the package), a URL, and a local file. Apps can add more sources (Breakdown's MySQL form) and settings (Breakdown's bar measure, CSV download of a joined SQLite view).
  - Analysis: row and column counts, source URL, the SQL for a flattened SQLite database, and the transform list.
  - Schema: the role and aggregate selects, dimension order arrows, card fields, Apply and explore, Undo changes, and Reset to automatic.
- **`readFile(file)`, `loadOverrides(key)`, `saveOverrides(key, overrides)`** in `reader/index.js`. Overrides are saved in localStorage per dataset URL (or `file:<name>`).
- **FilterPanel.** `/` is now the Open page. The material that used to be on the front page (examples, sample records, the ecommerce essay, GitHub links, data hosting tips) moved to `/guide`, which is linked from the Open page and the About page. The explore view has an Open link and shows the dataset name. Local SQLite files now work in FilterPanel too.
- **Breakdown.** The import screen and `SchemaReview` are replaced by the Open page. The Schema link is gone. The bar-measure setting is on the Open page. The dimension order from the Open page is respected, with range dimensions last. Dead code was removed: `saveSettings`, `getSampleValues`, `convertToMeasure`, and others, plus the unused CSS. In the Datasette embed (`hideImport`), the Open link still appears but shows only the schema.

### Still open

- Overrides live in each app's localStorage, because the apps run on different sites. Sharing them between the apps was considered and dropped: it is not needed.

### Deployment

- Both apps' lock files point at test-datasets `73cee77`, the merge of this work. All three PRs are merged and deployed on Vercel.
- FilterPanel's Next 12 does not start on Node 25, which removed `buffer.SlowBuffer`. `scripts/node-compat.cjs` restores it as an alias, and the `dev`, `build`, and `start` scripts load it. On Node 22 (Vercel, `engines`) it does nothing. Moving to Next 13 or later would remove the need for it, but that also means moving to React 18.

---

## 2026-12-16: Shared column analysis

### Goal

Make every dataset in the catalog explorable in both apps, so that every sequence of clicks shows an interesting slice of data. Most of the work went into the analysis that decides whether each column is a dimension, a measure, or neither. Some went into how data is loaded and how the apps choose which dimensions to show.

Repos: `test-datasets`, `breakdown`, `filterpanel-csv`. Branch `shared-column-analysis` in all three, with PR #1 in each.

### Open issues at the start

This list was shown at the top of the catalog page. It moved here when the page was cleaned up.

**User Control**
> Breakdown has the Schema page that shows how the original fields were processed and lets the user change the decisions (guesses) made by the app. We need that for FilterPanel as well.

Status: **still open.** FilterPanel has no Schema page yet. The shared analysis now returns a `transforms` list and a `reason` for every hidden column, so a FilterPanel Schema page could reuse them.

**Comma-Separated Lists**
> Fields like `genre: 'horror, crime, drama'` get split so the first value becomes the dimension and the rest go to an overflow field (e.g. `genre_etc`). The main field works well as a dimension, but the overflow does not — until the user selects a value in the main field, at which point `genre_etc` should appear as a secondary breakdown option. Same pattern applies to language and country in Movies.
>
> To fully represent the data, the original field should be a vector, but that is tricky in SQLite. A second problem is names: we should not split `'Smith, John'`. Distinguishing lists from commas in names may require splitting all fields by comma and checking the cardinality of each part.

Status: **done**, with a change of approach. Lists now behave like vectors: a row matches every item in its list. In Breakdown this uses side tables in SQLite. `_etc` appears after a selection in both apps. Names like `HAJOS, Alfred` are not split. See [Lists](#lists-first-item-split--membership) below.

**Numbers**
> Fields where every value is numeric can function as measures. As a measure, the average often makes more sense than the sum. In FilterPanel these could show up as range sliders for selection. Showing each numeric value with a count rarely makes sense since the cardinality is typically close to the full dataset size.

Status: **done.** Numbers with units and currency are parsed. AVG is the default and SUM is used for amounts. FilterPanel has range sliders, and Breakdown has `_range` dimensions.

**Images**
> The code looks for a column of image URLs and uses that to display cards rather than a grid. Movies is the best example — posters show the title and other info. For other datasets like Cocktails, the image alone is not enough; we need text below the image (e.g. the title). There should be a button to switch between card view and grid view.

Status: **partly done.** Cards show the title under the image. The **card/grid toggle button is still open.**

### Starting point

- **Two separate analyses.** FilterPanel (`filterpanel-csv/src/components/Analyze.js`) scanned values in memory. Breakdown (`breakdown/lib/database.ts`) guessed types from the *first non-empty row* and split lists into `col` (first item) and `col_etc` (the rest).
- **The checkbox UI** lived in the separate `filterpanel` npm package, which had no sliders.
- **Problems found in the catalog:**
  - Olympics is tab-separated, and its `Athlete` column ("HAJOS, Alfred") was split as a list.
  - Zara is semicolon-separated.
  - Many dates contain commas ("August 14, 2020") and looked like lists.
  - Sakila is a 16-table SQLite file. FilterPanel read only the alphabetically first table (`actor`), and Breakdown tried to parse the binary file as CSV.
  - The Breakdown link for Video Game Sales pointed to a 404 (`video_game_sales` vs `video_games_sales`).
  - Spotify's "empty columns after danceability" came from FilterPanel's `Rows.js`, which rendered 12 cells per row under a header of up to 50 columns.
  - Breakdown opened Movies grouped by `production` (891 values), the dimension with the most values.
  - `N/A` showed up as a value. Missing metascores averaged in as 0. Runtime ("142 min") was text. imdbvotes ("1,825,626") and boxoffice ("$533,316,061") never became measures.
  - Breakdown's Totals row averaged the group averages instead of the rows.

### What was built

**Shared reader (`test-datasets/reader`)**, used by both apps through the `dataset-reader` package:
- **`analyze.js` (new).** Classifies each column with a role (dimension / measure / detail / hidden) and a kind (category, list, boolean, year, ordinal, number, date, text, image, link, id). It cleans values, derives new columns, removes duplicates, detects rollups, and ranks dimensions. The full rules are in the user guide.
- **`index.js`.** `flattenSQLite()` turns a normalized database into one fact table using foreign keys. It also fixes the sql.js default import.

**Breakdown**
- `BreakdownDatabase.loadRows()` loads analyzed rows into SQLite, replacing `loadCSV` and `loadSqliteFile`.
- **Lists:** each list column gets a side table `list__<col>(rid, v)`. Selections become `rowid IN (SELECT rid ...)`, and grouping joins on the side table. `_etc` is a virtual dimension that excludes the values already selected.
- **Ranges:** the first 6 measures with at least 15 distinct values get a `<col>_range` text column plus a `__sort` bin-index column for ordering.
- **Queries:** WHERE clauses are built in one place (`where()`), which also applies the rollup rule. The components pass `filters` objects instead of SQL strings.
- **Navigation:**
  - Visibility: dimensions with one value, or more than 500, are hidden unless selected.
  - groupBy moves to the next best-ranked dimension (or the list's `_etc`) after you select a value of the grouped dimension.
  - Ordinal dimensions sort by value; blanks sort last.
  - The Totals row comes from SQL, and AVG skips missing values.
- **Loading:** `.db` URLs are fetched as binary, and the `/api/fetch-csv` proxy now passes bytes through.

**FilterPanel**
- **Vendored package.** The `filterpanel` package source is copied into `src/filterpanel/`, so all changes live in this repo with no npm republish.
- **Range sliders (`RangeFilter.js`):**
  - Slider positions are percentiles of the values, so skewed columns like box office are usable.
  - The list updates on release, not during the drag.
  - Values sit under the rail so the handles can't cover them.
- **List facets:** OR within the facet. A conditional `<list> etc` facet appears after a selection and narrows with AND. Large lists show their top 11 values.
- **Facets** with a single value are hidden.
- **Results:** cards have title captions. The table shows the title, the top dimensions, and the measures. The detail popup lists all non-hidden fields.
- **sql.js wasm.** `sql-wasm.wasm` is served from `public/`. The reader's default CDN wasm was 1.11, but npm installed sql.js 1.17, and the mismatch broke SQLite loading ("oa is not a function").
- **Header link.** "home" is renamed "Open". The 🏠 button stays as the site-wide link.

**Catalog**
- Fixed the Video Game Sales Breakdown link. Horror Movies' Breakdown link now passes `imageBaseUrl`. Sakila's description and row count are updated.
- Added `user-guide.html` and this diary. The Open Issues section was removed from `index.html`.

### Design decisions and why

#### Lists: first-item split → membership
The old split counted a movie under its *first* genre only. IMDB lists genres alphabetically, so Drama was undercounted whenever Action, Comedy, or Crime came first. With membership, selecting Drama matches every movie containing it (2,738), and `genre_etc` shows co-occurring genres (Comedy 707) and narrows with AND. A list becomes a set of tags, which is the "vector" the issue asked for. The SQLite difficulty is solved with one side table per list.

A column only counts as a list if its items recur across rows, its cells don't nearly always split into exactly two parts, and its items are short. This keeps "SURNAME, Given", "August 14, 2020", "Korea, South", addresses, and prose from being split.

#### AVG by default
Most numeric columns in the catalog are ratings, scores, prices, durations, or audio features, where a sum is meaningless. A name list picks out the amounts that should be summed (sales, revenue, deaths, votes, amount, ...). Averaging an extensive amount is still readable, but summing an intensive one is nonsense, so AVG is the safer default.

#### Rollup values
US Firearm Deaths is a full cube with `All` members on intent, sex, age group, and race, so summing every row counts each death several times. For each rollup dimension, Breakdown uses the `All` row unless the dimension is selected (use that value) or grouped (exclude `All`). FilterPanel shows raw rows and does not apply this rule.

#### Ranking dimensions
Ranking uses cardinality, with a sweet spot of 5–60 values. Lists get a bonus. Yes/no columns, ordered numbers, derived months, ranges, and id-like names are penalized. The score is weighted by fill rate, with a small bonus for earlier columns. This fixed openings like Movies starting on `production` and Northwind starting on `employee_id`.

#### Normalized databases
The fact table is the one that reaches the most other tables via foreign keys; for Sakila that is `payment`, with 16,049 rows. Joins go breadth-first up to 4 hops. Each path gets its own column names (`city` vs `staff_city`). Bridge tables become list columns (`actor`, `category`). Tables the fact table references directly are not joined again further out. This generalizes Breakdown's earlier `_buildAutoJoin` and moves it into the shared reader, so FilterPanel gets the same table.

#### Vendoring filterpanel
Sliders and the `etc` facet both needed changes inside the package's mask logic. Vendoring keeps the changes in one repo and avoids publishing a new npm version. The original package and `filterpanel-example` are untouched. The `filterpanel` dependency is still listed in `filterpanel-csv/package.json` but is no longer imported.

#### Hidden until narrowed
Breakdown hides dimensions with more than 500 values. FilterPanel hides facets with more than 150 values unless the facet is a list or has at most 1,000 values; those show their top 11. Large dimensions such as director, actors, and Athlete appear naturally as you drill in.

### Testing approach

- **Downloads.** All datasets were downloaded locally and profiled with a script that prints the analysis of every column.
- **Playwright scripts** drove each app through a click sequence: initial state, select the first value, select again, then the second value. They printed the dimension panel, report headers, and rows as text, so all 19 datasets could be reviewed without reading screenshots. Screenshots were used for visual checks such as cards and sliders.
- **Local setup:**
  - Breakdown runs with `npx next dev -p 3000` on the system Node.
  - FilterPanel's Next 12 crashes on Node 25, so it runs on Node 22 (`npm i node@22` in a scratch folder) with `NODE_OPTIONS=--openssl-legacy-provider`, on port 3001.
  - During development, `reader/*.js` was copied into each app's `node_modules/dataset-reader/reader/`. The dev servers then had to be restarted with `.next` deleted, because Next caches `node_modules`.
  - A local catalog server on port 8766 served this repo and rewrote links as it sent each page: production app URLs became `localhost:3000/3001`, and `raw.githubusercontent.com/johndimm/test-datasets/main/` became the local repo.
- **Builds:** both apps pass production builds, and Breakdown passes `tsc --noEmit`.

### Results by dataset

See the table in [dataset-notes.md](dataset-notes.md). Summary:
- **Good:** Olympics, Movies, Spotify, Horror, Video Game Sales, Netflix, DC Comics, FIFA, Northwind, Cocktails, Bob Ross, Sakila.
- **OK:** Chinook, Coffee (cluttered), Scooby Doo (cluttered), Zara (small), MovieLens (thin).
- **FilterPanel only:** Amazon. Each category file has no categorical columns, and the combined 188 MB file is too big for a browser.
- **Needs human review:** Firearms totals (rollup handling) and Sakila (payment fact table vs a 1,000-film catalog).

### Feedback during review

- **Sliders were sluggish** because they filtered on every drag event. They now filter on release. The handles sometimes covered the min/max labels; the labels now sit under the rail ends, and the slider has a highlighted selected segment.
- **FilterPanel's "home" link** went to FilterPanel's own start page, but "home" suggests the catalog. It's renamed "Open". No link back to the catalog, since the apps open in their own tab.
- **The guide** didn't describe how normalized databases are flattened. That's now covered in `guide.html` and in the user guide.

### Deployment

- **Branches.** Each repo has a `shared-column-analysis` branch with PR #1.
- **Lockfile pins.** The apps install `dataset-reader` from `github:johndimm/test-datasets`. Each app's lockfile pins the test-datasets branch commit (`0ddb2c8`), so the Vercel previews run the new reader before anything is merged.
- **Merge order:** merge test-datasets first, preferably with a merge commit so the pinned commit stays on `main`, then the two app PRs. If test-datasets is squash-merged, run `npm update dataset-reader` in both apps afterwards and commit the lockfiles.
- **Previews:**
  - FilterPanel: https://filterpanel-csv-git-shared-column-analysis-john-dimms-projects.vercel.app (public)
  - Breakdown: https://breakdown-git-shared-column-analysis-john-dimms-projects.vercel.app (needs Vercel login)
  - Catalog: https://test-datasets-git-shared-column-analysis-john-dimms-projects.vercel.app (needs Vercel login)
- **Future reader changes.** After pushing a reader change to test-datasets, update `dataset-reader` in both apps; the lockfiles pin a commit.

### Still open / ideas

- **Schema page for FilterPanel**, to override column roles. This was an original open issue.
- **Card/grid toggle** in FilterPanel. This was an original open issue.
- **Firearms in FilterPanel.** FilterPanel doesn't apply the rollup rule, so `All` rows appear among the results. Rows that are rollups could be hidden by default.
- **Clutter.** Coffee and Scooby Doo have many dimensions. Low-ranked dimensions could be collapsed under a "more" heading in both apps.
- **Range dimensions** in Breakdown are noise for some datasets, such as Firearms population ranges. They could be limited further or computed on demand.
- **Netflix `duration`** mixes minutes and seasons. It could be split by unit.
- **Chinook `Total`** is repeated on every invoice line, so its sum overcounts. A dataset-specific issue.
- **Sakila.** A film-centric view could be offered as an alternative fact table.
- **Amazon images** didn't load in headless Chrome, probably because of hotlink protection. Check in a real browser.

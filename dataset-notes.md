# Dataset Notes

## Olympics
Olympic medals from 1896 to 2014 by sport, country, athlete, and event
File: ./olympics-kaggle/olympics_1896_2014.csv
Source: https://www.kaggle.com/datasets/the-guardian/olympic-games/data (CC BY-SA 4.0; summer.csv and winter.csv combined, with a Season column)
FilterPanel: https://filterpanel-csv.vercel.app/FetchCSV?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjohndimm%2Ftest-datasets%2Fmain%2Folympics-kaggle%2Folympics_1896_2014.csv&title=Olympics
Breakdown: https://breakdown.johndimm.org/?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjohndimm%2Ftest-datasets%2Fmain%2Folympics-kaggle%2Folympics_1896_2014.csv&title=Olympics

**FilterPanel Notes:**
Athlete names are split

**Breakdown Notes:**
Athlete names are split

**Status (2026-12-16):** Fixed in both apps. "SURNAME, Given" is no longer treated as a list. Athlete appears once a selection narrows it below 500 names. Country_code is hidden as a duplicate of Country. Event commas ("Team, Free System") are no longer split.

## Movies
IMDB top 250 and 5000+ movies with ratings, genres, directors, awards, and box office data
File: ./csv/IMDBdata_MainData_poster_refresh.csv
FilterPanel: https://filterpanel-csv.vercel.app/FetchCSV?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjohndimm%2Ftest-datasets%2Fmain%2Fcsv%2FIMDBdata_MainData_poster_refresh.csv&title=Movies
Breakdown: https://breakdown.johndimm.org/?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjohndimm%2Ftest-datasets%2Fmain%2Fcsv%2FIMDBdata_MainData_poster_refresh.csv&title=Movies

**FilterPanel Notes:**
genre is split but genre_etc does not appear after a genre selection.  Same for language and actors and country.

runtime is a number and should be a range slider.  Same with metascore and boxoffice and imdbvotes.

dvd date is too granular, maybe truncate to year.  Same with released.

Award could be split to show awards and nominations, oscar and other.

title and plot are too granular, should be removed.


**Breakdown Notes:**
released and dvd are too granular, truncate to year

boxoffice and runtime should be bucketted into ranges.

**Status (2026-12-16):** All items addressed.
- genre, language, country, writer, actors are lists. Selecting a value matches every movie containing it, and a `genre etc` facet/dimension appears after a selection (Drama → Comedy → language English, etc.).
- runtime ("142 min"), metascore, imdbvotes ("1,825,626"), boxoffice ("$533,316,061") are numbers: range sliders in FilterPanel, measures plus `_range` dimensions in Breakdown. Missing metascores no longer average in as 0.
- released and dvd become released_year and dvd_year. Awards are parsed into Oscar_wins / Oscar_noms / Other_wins / Other_noms.
- title, plot, imdbid, website, tomatourl are detail only. ratings_value is hidden as a duplicate of imdbrating.
- Breakdown opens on genre instead of production.
- Many poster links are dead (dataset issue). Cards fall back to the plot text and show the title.

## Amazon Products
Amazon product listings across 113 categories — name, category, image, ratings, and prices

**FilterPanel Notes:**
watches shows only rating on load.  

no_of_ratings, actual price, and discount price are all numbers so should be handked with sliders.

Images need titles.

**Breakdown Notes:**
starts with no_of_ratings, not interesting

these files may not be appropriate for these tools.

**Status (2026-12-16):** Tested with Watches.csv. ratings, no_of_ratings, and both prices are now numbers, with junk values like "Get" or "FREE Delivery" ignored. In FilterPanel they are sliders, and cards show the product name. Each category file has no categorical columns (main/sub category are constant), so Breakdown can only offer range buckets (ratings range, price range). **Verdict:** fine for FilterPanel, weak for Breakdown. The combined Amazon-Products.csv (188 MB) would give Breakdown real dimensions but is too large to load in a browser. Images did not load in headless Chrome, probably hotlink protection, which needs a check in a real browser.

## Spotify Songs
~32,000 Spotify tracks with genre, subgenre, artist, and audio features
FilterPanel: https://filterpanel-csv.vercel.app/FetchCSV?url=https%3A%2F%2Fraw.githubusercontent.com%2Frfordatascience%2Ftidytuesday%2Fmaster%2Fdata%2F2020%2F2020-01-21%2Fspotify_songs.csv
Breakdown: https://breakdown.johndimm.org/?url=https%3A%2F%2Fraw.githubusercontent.com%2Frfordatascience%2Ftidytuesday%2Fmaster%2Fdata%2F2020%2F2020-01-21%2Fspotify_songs.csv&title=Spotify%20Songs

**FilterPanel Notes:**
all columns after danceability are empty in filterpanel, but not in google sheets.  what is wrong?

Many problems with numbers, as usual.

**Breakdown Notes:**
looks like most of the measures should be averaged.  

**Status (2026-12-16):** Fixed. The empty columns were a FilterPanel table bug: rows rendered 12 cells under a 50-column header. The table is now built from the analysis. All audio features are averaged (AVG is the default unless the name says sales/revenue/votes/etc.) and are sliders in FilterPanel. track_id, album_id, and playlist_id are hidden as identifiers or duplicates. Breakdown opens on playlist_genre → subgenre → key.

## Review of all datasets (2026-12-16)

Both apps now share one column analysis (`reader/analyze.js`). Each dataset was loaded in both apps locally and clicked through: first value, first value of the next dimension, second value.

| Dataset | Verdict | Notes |
|---|---|---|
| Olympics | Good | City → Sport → Year → Discipline. Medals are counted (no measures). |
| Movies | Good | See above. |
| Amazon Products | FilterPanel only | See above. |
| Spotify Songs | Good | See above. Breakdown has many measure columns, so the table is wide. |
| Horror Movies | Good | genre_names list, language, year. Posters need `imageBaseUrl`, now also passed to Breakdown in datasets.json. |
| Video Game Sales | Good | Platform → Genre → Year with summed regional sales. Breakdown link fixed: it pointed to a 404 (`video_game_sales` → `video_games_sales`). |
| MovieLens | Good, thin | Only genres (`a|b|c` list) and a year extracted from "Toy Story (1995)". |
| US Firearm Deaths | Good, needs review | Pre-aggregated cube with "All" rows. Breakdown now uses the All row for every dimension not selected or grouped, so totals are not double counted. FilterPanel shows the raw rows (All rows included). Population summed across years is not meaningful. **Human check:** do the totals look right to you? |
| Netflix Titles | Good | listed_in, country, and cast are lists; date_added → year. duration mixes "93 min" and "4 Seasons", so it stays a category. |
| DC Comics Characters | Good | HAIR, EYE, SEX, ALIGN, ALIVE; APPEARANCES summed. Blank values (unknown hair) sort last. |
| Chinook (CSV) | OK | Invoice lines. Customer and billing columns that duplicate each other are hidden. Sales is unit price × quantity, at the line grain, and sums to the invoices' $2,328.60. The invoice total is left out: it would repeat on each line. |
| Coffee Ratings | OK, cluttered | Good top dimensions (country, processing, variety); many medium-cardinality text columns (owner, mill, farm) at the bottom. Breakdown is capped at 6 range dimensions. |
| FIFA World Cup | Good | tournament → stage → group; ids and codes hidden as duplicates of names. |
| Sakila (.db) | Good, needs review | Was broken: FilterPanel read only the `actor` table, and Breakdown parsed the .db file as CSV. Now flattened from the `payment` fact table via foreign keys (16,049 rows) with film rating, category, actor list, special features, customer country, and payment month. **Human check:** do you prefer a film-centric table (1,000 films) instead? |
| Northwind | Good | ship_country → ship_name; order_month. customer_id is hidden as a duplicate of ship_name. |
| Scooby Doo | OK, cluttered | 75 columns. monster_type is a list. Many 0/1/2 counters (jinkies, zoinks) are listed as ordinal dimensions and averaged as measures. |
| Cocktails | Good | ingredients list with `ingredients etc` (Vodka → Orange juice). FilterPanel shows the top ingredients even though there are 333. |
| Bob Ross | Good | colors list; the 18 TRUE/FALSE color columns and color_hex are hidden as copies of it. |
| Zara Products | OK, small | 252 rows, semicolon-delimited (auto-detected). terms, position, price range. |

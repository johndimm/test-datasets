# Dataset Notes

## Olympics
Olympic medals from 1896 to 2014 by sport, country, athlete, and event
File: ./csv/olympic_medals_fact.csv
FilterPanel: https://filterpanel-csv.vercel.app/FetchCSV?url=https%3A%2F%2Fquery.data.world%2Fs%2F45jwacgkggx55n2p3yox4qyiug7n6l
Breakdown: https://breakdown.johndimm.org/?url=https%3A%2F%2Fquery.data.world%2Fs%2F45jwacgkggx55n2p3yox4qyiug7n6l&title=Olympics

**FilterPanel Notes:**
Athlete names are split

**Breakdown Notes:**
Athlete names are split

## Movies
IMDB top 250 and 5000+ movies with ratings, genres, directors, awards, and box office data
File: ./csv/IMDBdata_MainData_poster_refresh.csv
FilterPanel: https://filterpanel-csv.vercel.app/FetchCSV?url=https%3A%2F%2Fquery.data.world%2Fs%2Flt76nsufm5v76w2au4mmkksoh6wu6a
Breakdown: https://breakdown.johndimm.org/?url=https%3A%2F%2Fquery.data.world%2Fs%2Flt76nsufm5v76w2au4mmkksoh6wu6a&title=Movies

**FilterPanel Notes:**
genre is split but genre_etc does not appear after a genre selection.  Same for language and actors and country.

runtime is a number and should be a range slider.  Same with metascore and boxoffice and imdbvotes.

dvd date is too granular, maybe truncate to year.  Same with released.

Award could be split to show awards and nominations, oscar and other.

title and plot are too granular, should be removed.


**Breakdown Notes:**
released and dvd are too granular, truncate to year

boxoffice and runtime should be bucketted into ranges.

## Amazon Products
Amazon product listings across 113 categories — name, category, image, ratings, and prices

**FilterPanel Notes:**
watches shows only rating on load.  

no_of_ratings, actual price, and discount price are all numbers so should be handked with sliders.

Images need titles.

**Breakdown Notes:**
starts with no_of_ratings, not interesting

these files may not be appropriate for these tools.

## Spotify Songs
~32,000 Spotify tracks with genre, subgenre, artist, and audio features
FilterPanel: https://filterpanel-csv.vercel.app/FetchCSV?url=https%3A%2F%2Fraw.githubusercontent.com%2Frfordatascience%2Ftidytuesday%2Fmaster%2Fdata%2F2020%2F2020-01-21%2Fspotify_songs.csv
Breakdown: https://breakdown.johndimm.org/?url=https%3A%2F%2Fraw.githubusercontent.com%2Frfordatascience%2Ftidytuesday%2Fmaster%2Fdata%2F2020%2F2020-01-21%2Fspotify_songs.csv&title=Spotify%20Songs

**FilterPanel Notes:**
all columns after danceability are empty in filterpanel, but not in google sheets.  what is wrong?

Many problems with numbers, as usual.

**Breakdown Notes:**
looks like most of the measures should be averaged.  

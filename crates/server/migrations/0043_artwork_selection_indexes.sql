CREATE INDEX artwork_selections_item ON artwork_selections(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX artwork_selections_movie ON artwork_selections(movie_id) WHERE movie_id IS NOT NULL;
CREATE INDEX artwork_selections_series ON artwork_selections(series_id) WHERE series_id IS NOT NULL;
CREATE INDEX artwork_selections_release ON artwork_selections(release_id) WHERE release_id IS NOT NULL;
CREATE INDEX artwork_selections_artist ON artwork_selections(artist_id) WHERE artist_id IS NOT NULL;

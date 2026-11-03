ALTER TABLE collection_entries ADD COLUMN movie_id uuid;
ALTER TABLE collection_entries DROP CONSTRAINT collection_entries_check;
ALTER TABLE collection_entries ADD CONSTRAINT collection_entry_target CHECK(num_nonnulls(item_id,series_id,release_id,movie_id)=1);
ALTER TABLE collection_entries ADD CONSTRAINT collection_entry_movie_library FOREIGN KEY(movie_id,library_id) REFERENCES movie_works(id,library_id) ON DELETE CASCADE;
CREATE UNIQUE INDEX collection_entry_movie ON collection_entries(collection_id,movie_id) WHERE movie_id IS NOT NULL;
CREATE INDEX collection_entry_movie_reference ON collection_entries(movie_id) WHERE movie_id IS NOT NULL;

ALTER TABLE watchlist ADD COLUMN movie_id uuid;
ALTER TABLE watchlist DROP CONSTRAINT watchlist_check;
ALTER TABLE watchlist ADD CONSTRAINT watchlist_target CHECK(num_nonnulls(item_id,series_id,movie_id)=1);
ALTER TABLE watchlist ADD CONSTRAINT watchlist_movie_library FOREIGN KEY(movie_id,library_id) REFERENCES movie_works(id,library_id) ON DELETE CASCADE;
CREATE UNIQUE INDEX watchlist_profile_movie ON watchlist(profile_id,movie_id) WHERE movie_id IS NOT NULL;
CREATE INDEX watchlist_movie_reference ON watchlist(movie_id) WHERE movie_id IS NOT NULL;

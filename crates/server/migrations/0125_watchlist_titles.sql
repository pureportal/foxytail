DELETE FROM watchlist WHERE item_id IS NOT NULL;
ALTER TABLE watchlist DROP CONSTRAINT watchlist_target;
ALTER TABLE watchlist DROP COLUMN item_id;
ALTER TABLE watchlist ADD CONSTRAINT watchlist_target CHECK(num_nonnulls(series_id,movie_id)=1);

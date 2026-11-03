# SQLx PostgreSQL driver

Source: the published `sqlx-postgres` 0.9.0 crate, dual-licensed under MIT or Apache-2.0.
Original crate SHA-256: `87a2bdd6e83f6b3ea525ca9fee568030508b58355a43d0b2c1674d5f79dcd65e`.

The package manifest retains Cargo's published, normalized dependency declarations. The source is unchanged except for `src/transaction.rs`.

Transaction start records its depth before waiting for PostgreSQL. The existing SQLx core transaction guard owns cancellation rollback; the duplicate PostgreSQL guard is removed. This prevents cancelled BEGIN from leaking a transaction into the pool and cancelled SAVEPOINT from rolling back outer work.

The upstream BEGIN fix is [f1e94ec](https://github.com/transact-rs/sqlx/commit/f1e94ec34dd5f11ad6488a3a8ac7988439a3f757). Keeping both guards in that revision fails the retained nested-cancellation regression. Foxytail uses this single patched driver through the workspace Cargo patch.

`crates/server/tests/connection_cancellation.rs` exercises real server-observed cancellation, external visibility of autocommit writes, and preservation of outer transaction work. The Linux regression image runs it too.

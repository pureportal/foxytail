import pg from "pg";

export async function removeTestLibraries(libraries: string[]) {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid schema");
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await db.connect();
  try {
    for (const library of libraries) {
      await db.query(`DELETE FROM "${schema}".jobs WHERE payload->>'library_id'=$1`, [library]);
      await db.query(
        `DELETE FROM "${schema}".playback_sessions WHERE file_id IN (SELECT f.id FROM "${schema}".media_files f JOIN "${schema}".items i ON i.id=f.item_id WHERE i.library_id=$1)`,
        [library],
      );
      await db.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library]);
    }
  } finally {
    await db.end();
  }
}

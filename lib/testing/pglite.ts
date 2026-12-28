// A Postgres in memory (PGlite) with the app's migrations applied, for tests
// of the SQL the app runs. Neon Auth owns neon_auth."user", so a stand-in
// table takes its place; PGlite can't compress with lz4, so that one step is
// left out (it only changes how values are stored).
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const MIGRATIONS = path.join(import.meta.dirname, "../../drizzle");
const BREAKPOINT = "--> statement-breakpoint";
const UNSUPPORTED = /SET COMPRESSION lz4/u;

// Stop just before a migration to test it against populated tables.
export const migratedDatabase = async (before?: string): Promise<PGlite> => {
  const db = new PGlite();
  await db.exec(
    `CREATE SCHEMA neon_auth; CREATE TABLE neon_auth."user" (id uuid PRIMARY KEY, name text, email text, "emailVerified" boolean NOT NULL DEFAULT false, image text, role text, banned boolean);`
  );
  const names = await readdir(MIGRATIONS);
  const files = names
    .filter((file) => file.endsWith(".sql") && (!before || file < before))
    .toSorted();
  const texts = await Promise.all(
    files.map((file) => readFile(path.join(MIGRATIONS, file), "utf-8"))
  );
  // In order, as one script
  const script = texts
    .flatMap((text) => text.split(BREAKPOINT))
    .filter((statement) => statement.trim() && !UNSUPPORTED.test(statement))
    .join("\n");
  await db.exec(script);
  return db;
};

const dialect = new PgDialect();

// Runs a drizzle `sql` statement and returns its rows
export const runSql = async <T>(db: PGlite, statement: SQL): Promise<T[]> => {
  const query = dialect.sqlToQuery(statement);
  const result = await db.query<T>(query.sql, query.params);
  return result.rows;
};

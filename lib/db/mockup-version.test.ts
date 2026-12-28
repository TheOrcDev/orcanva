// Retained deployments can still send version 3 SQL to the same database.
// Exercise those writes directly, without the current save/copy version logic.
import { readFile } from "node:fs/promises";

import { expect, it } from "vitest";

import journal from "@/drizzle/meta/_journal.json";
import { migratedDatabase } from "@/lib/testing/pglite";

const SOURCE = "11111111-1111-4111-8111-111111111111";
const COPY = "22222222-2222-4222-8222-222222222222";
const TIGHT = '{"type":"mockup","tightBox":true}';
const PADDED = '{"type":"mockup"}';
const MIGRATION = "0019_tight_mockup_version.sql";
const seed = `
  INSERT INTO designs (id, name, width, height, version)
    VALUES ('${SOURCE}', 'Source', 800, 800, 3);
  INSERT INTO design_pages (design_id, id, position, background)
    VALUES ('${SOURCE}', 'page', 'a0', '{}');
  INSERT INTO design_elements (design_id, page_id, id, position, data)
    VALUES ('${SOURCE}', 'page', 'phone', 'a0', '${PADDED}');
`;

// The test database replays filenames. Drizzle upgrades an existing database
// only when the journal timestamp exceeds the last one it recorded.
it("runs the mockup migration on databases already at design templates", () => {
  const deployedAt = 1_798_395_590_613;
  const [templates, mockups] = journal.entries.slice(18);
  expect(templates).toMatchObject({
    idx: 18,
    tag: "0018_design_templates",
    when: deployedAt,
  });
  expect(mockups?.idx).toBe(19);
  expect(`${mockups?.tag}.sql`).toBe(MIGRATION);
  expect(mockups?.when).toBeGreaterThan(deployedAt);
});

it("repairs mislabeled designs and snapshots, leaving padded history intact", async () => {
  const db = await migratedDatabase(MIGRATION);
  try {
    await db.exec(`
      ${seed}
      UPDATE design_elements SET data = '${TIGHT}';
      INSERT INTO designs (id, name, width, height, version)
        VALUES ('${COPY}', 'History only', 800, 800, 3);
      INSERT INTO design_versions (
        design_id, kind, content_at, created_by_name, width, height, background,
        doc_version, elements, element_count, size_bytes
      ) VALUES
        ('${COPY}', 'auto', now(), 'Owner', 800, 800, '{}', 3, '[{"data":${TIGHT}}]', 1, 100),
        ('${SOURCE}', 'auto', now(), 'Owner', 800, 800, '{}', 3, '[{"data":${PADDED}}]', 1, 100);
    `);
    const migration = await readFile(
      new URL(`../../drizzle/${MIGRATION}`, import.meta.url),
      "utf-8"
    );
    await db.exec(migration);
    const result = await db.query(`
      SELECT version, doc_version FROM designs
      JOIN design_versions ON designs.id = design_id ORDER BY design_id
    `);
    expect(result.rows).toEqual([
      { doc_version: 3, version: 4 },
      { doc_version: 4, version: 4 },
    ]);
  } finally {
    await db.close();
  }
}, 30_000);

it("promotes a tight update even when the save handler only stamps version 3", async () => {
  const db = await migratedDatabase();
  try {
    await db.exec(seed);
    const version = async () => {
      const result = await db.query<{ version: number }>(
        "SELECT version FROM designs"
      );
      return result.rows[0]?.version;
    };
    expect(await version()).toBe(3);
    // The old handler updates the design and its elements in one statement.
    await db.exec(`
      WITH design AS (
        UPDATE designs SET version = GREATEST(version, 3)
        WHERE id = '${SOURCE}' RETURNING id
      )
      UPDATE design_elements SET data = '${TIGHT}'
      FROM design WHERE design_id = design.id;
    `);
    expect(await version()).toBe(4);
    await db.exec(`
      UPDATE designs SET version = 5;
      UPDATE design_elements SET data = '${TIGHT}';
    `);
    expect(await version()).toBe(5);
  } finally {
    await db.close();
  }
}, 30_000);

it("protects a copy when the source changes after the old handler reads its version", async () => {
  const db = await migratedDatabase();
  try {
    await db.exec(`
      ${seed}
      CREATE TEMP TABLE stale AS SELECT version FROM designs WHERE id = '${SOURCE}';
      UPDATE designs SET version = 4 WHERE id = '${SOURCE}';
      UPDATE design_elements SET data = '${TIGHT}' WHERE design_id = '${SOURCE}';

      BEGIN;
      INSERT INTO designs (id, name, width, height, version)
        SELECT '${COPY}', 'Copy', 800, 800, version FROM stale;
      INSERT INTO design_pages (design_id, id, position, background)
        VALUES ('${COPY}', 'page', 'a0', '{}');
      INSERT INTO design_elements (design_id, page_id, id, position, data)
        SELECT '${COPY}', page_id, id, position, data FROM design_elements
        WHERE design_id = '${SOURCE}';
      UPDATE designs SET version = GREATEST(version, 3) WHERE id = '${COPY}';
      COMMIT;
    `);
    const copy = await db.query("SELECT version FROM designs WHERE id = $1", [
      COPY,
    ]);
    expect(copy.rows).toEqual([{ version: 4 }]);
  } finally {
    await db.close();
  }
}, 30_000);

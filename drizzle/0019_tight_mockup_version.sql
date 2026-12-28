-- Install before serving v4 editors. A retained v3 save handler preserves
-- tightBox but only stamps v3. A v3 copy can also read the source version
-- before a concurrent edit and copy the newer rows. Guard both writes at
-- the shared database, including when the application is rolled back.
CREATE FUNCTION "require_tight_mockup_version"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "public"."designs" SET "version" = 4
  WHERE "id" = NEW."design_id" AND "version" < 4;
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- AFTER sees the design update made by the save statement. Current writers
-- already set the version, so the function normally changes no rows.
CREATE TRIGGER "require_tight_mockup_version"
AFTER INSERT OR UPDATE OF "data", "design_id" ON "design_elements"
FOR EACH ROW WHEN (NEW."data" @> '{"type":"mockup","tightBox":true}'::jsonb)
EXECUTE FUNCTION "require_tight_mockup_version"();--> statement-breakpoint
-- Repair labels left by any mixed deployment before the guard was installed.
-- Snapshots store the element under data. Restore requires the design to
-- support its snapshots, even if the tight mockup was later deleted.
WITH repaired_versions AS (
  UPDATE "design_versions" SET "doc_version" = 4
  WHERE "doc_version" < 4
    AND "elements" @> '[{"data":{"type":"mockup","tightBox":true}}]'::jsonb
  RETURNING "design_id"
)
UPDATE "designs" SET "version" = 4
WHERE "version" < 4 AND "id" IN (
  SELECT "design_id" FROM repaired_versions
  UNION ALL
  SELECT "design_id" FROM "design_elements"
  WHERE "data" @> '{"type":"mockup","tightBox":true}'::jsonb
);

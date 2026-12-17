UPDATE "proposal"
SET "payload" = jsonb_set(
  "payload",
  '{items}',
  (
    SELECT jsonb_agg(
      CASE WHEN "item" ? 'pinned' THEN "item" ELSE "item" || '{"pinned": false}'::jsonb END
      ORDER BY "position"
    )
    FROM jsonb_array_elements("payload" -> 'items') WITH ORDINALITY AS "items" ("item", "position")
  )
)
WHERE EXISTS (
  SELECT 1
  FROM jsonb_array_elements("payload" -> 'items') AS "items" ("item")
  WHERE NOT ("item" ? 'pinned')
);

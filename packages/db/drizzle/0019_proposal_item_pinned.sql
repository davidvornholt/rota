-- Proposal items now say whether the wearer kept the garment before asking.
-- Earlier proposals didn't record it, so their items count as Rota's choices.
UPDATE "proposal"
SET "payload" = jsonb_set(
  "payload",
  '{items}',
  (
    SELECT coalesce(jsonb_agg(item || '{"pinned": false}'::jsonb ORDER BY position), '[]'::jsonb)
    FROM jsonb_array_elements("payload" -> 'items') WITH ORDINALITY AS items(item, position)
  )
);

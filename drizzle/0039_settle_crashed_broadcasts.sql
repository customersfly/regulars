-- The drain now finishes and cancels a broadcast in one statement each, so it no
-- longer repairs the half-done states the old two-step writes could leave. Settle
-- any such rows once, before the new code runs.

-- Finished runs whose campaign still says `sending`: without this, a new run would
-- send the whole list again.
UPDATE "campaign" c
SET "status" = 'sent',
    "sent_at" = coalesce(
      (SELECT max(r."finished_at") FROM "campaign_run" r WHERE r."campaign_id" = c."id" AND r."status" = 'done'),
      now()
    )
WHERE c."type" = 'broadcast'
  AND c."status" = 'sending'
  AND EXISTS (SELECT 1 FROM "campaign_run" r WHERE r."campaign_id" = c."id" AND r."status" = 'done')
  AND NOT EXISTS (SELECT 1 FROM "campaign_run" r WHERE r."campaign_id" = c."id" AND r."status" = 'running');
--> statement-breakpoint

-- Runs left `running` under a stopped campaign.
UPDATE "campaign_run"
SET "status" = 'cancelled',
    "finished_at" = now()
WHERE "status" = 'running'
  AND "campaign_id" IN (SELECT "id" FROM "campaign" WHERE "type" = 'broadcast' AND "status" = 'cancelled');

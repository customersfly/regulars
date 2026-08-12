-- Hand-edited after generation to carry the old column's value over before the
-- DROP (0022's header explains why editing a not-yet-applied migration is safe
-- here: generate never rewrites a committed file, and the recorded sha is never
-- read back).
--
-- `sequence_channels` governed the reminder and the review-request stages
-- together; 0023 gave each stage its own column. The old value moves to the
-- reminder half so an explicit "text the follow-ups" opt-in survives the split
-- on the one row whose column an owner could actually have flipped — untouched
-- rows hold the default 'email', which is the new reminder default anyway.
-- Review texts start ON everywhere via 0023's 'both' default: the review stage
-- is welcome-only by the type filters in sequence.ts, so the value is inert on
-- birthday and broadcast rows. Pre-launch backfill, same licence as 0019.
UPDATE "campaign" SET "reminder_channels" = "sequence_channels" WHERE "type" = 'welcome';--> statement-breakpoint
ALTER TABLE "campaign" DROP COLUMN "sequence_channels";

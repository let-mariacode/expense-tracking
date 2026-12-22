ALTER TABLE "users" ALTER COLUMN "ai_suggestions" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ai_consent_at" timestamp with time zone;--> statement-breakpoint
-- Suggestions are opt-in now: switched off for existing accounts too, until the owner agrees.
UPDATE "users" SET "ai_suggestions" = false;

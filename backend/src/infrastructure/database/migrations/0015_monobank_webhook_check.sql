ALTER TABLE "monobank_integrations" ADD COLUMN "webhook_checked_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "monobank_integrations" ADD COLUMN "webhook_state" text;--> statement-breakpoint
ALTER TABLE "monobank_integrations" ADD CONSTRAINT "monobank_integrations_webhook_state_valid" CHECK ("monobank_integrations"."webhook_state" IN ('ok', 'repaired', 'repair_failed'));
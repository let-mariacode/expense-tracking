ALTER TABLE "transactions" ADD COLUMN "original_mcc" char(4);--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "counterparty_name" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "counterparty_tax_id" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "bank_comment" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "cashback_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "commission_amount" numeric(14, 2);
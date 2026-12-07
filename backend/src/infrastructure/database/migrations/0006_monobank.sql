CREATE TABLE "monobank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"provider_account_id" text NOT NULL,
	"account_type" text NOT NULL,
	"masked_pan" text,
	"bank_balance" numeric(14, 2) NOT NULL,
	"credit_limit" numeric(14, 2) NOT NULL,
	"bank_balance_at" timestamp (3) with time zone NOT NULL,
	"connected_at" timestamp (3) with time zone NOT NULL,
	"history_from" timestamp (3) with time zone NOT NULL,
	"synced_to" timestamp (3) with time zone NOT NULL,
	"forward_window_to" timestamp (3) with time zone,
	"forward_page_to" timestamp (3) with time zone,
	"backfill_target" timestamp (3) with time zone,
	"backfill_page_to" timestamp (3) with time zone,
	"backfill_empty_windows" integer DEFAULT 0 NOT NULL,
	"sync_requested_at" timestamp (3) with time zone,
	"last_synced_at" timestamp (3) with time zone,
	"last_error_code" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monobank_integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_ciphertext" text NOT NULL,
	"token_nonce" text NOT NULL,
	"token_auth_tag" text NOT NULL,
	"token_key_version" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"webhook_secret_hash" char(64),
	"webhook_registered_at" timestamp (3) with time zone,
	"next_statement_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monobank_integrations_status_valid" CHECK ("monobank_integrations"."status" IN ('active', 'invalid_token'))
);
--> statement-breakpoint
CREATE TABLE "monobank_raw_items" (
	"wallet_id" uuid NOT NULL,
	"provider_transaction_id" text NOT NULL,
	"raw" jsonb,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monobank_raw_items_pk" PRIMARY KEY("wallet_id","provider_transaction_id")
);
--> statement-breakpoint
ALTER TABLE "monobank_accounts" ADD CONSTRAINT "monobank_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monobank_accounts" ADD CONSTRAINT "monobank_accounts_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monobank_integrations" ADD CONSTRAINT "monobank_integrations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monobank_raw_items" ADD CONSTRAINT "monobank_raw_items_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monobank_accounts_user_account_unique" ON "monobank_accounts" USING btree ("user_id","provider_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "monobank_accounts_wallet_unique" ON "monobank_accounts" USING btree ("wallet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "monobank_integrations_user_unique" ON "monobank_integrations" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "monobank_integrations_webhook_unique" ON "monobank_integrations" USING btree ("webhook_secret_hash");--> statement-breakpoint
CREATE INDEX "monobank_raw_items_retention_idx" ON "monobank_raw_items" USING btree ("updated_at") WHERE "monobank_raw_items"."raw" IS NOT NULL;
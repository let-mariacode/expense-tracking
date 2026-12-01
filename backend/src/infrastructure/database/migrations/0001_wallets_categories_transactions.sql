CREATE TABLE "wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"currency" char(3) NOT NULL,
	"initial_balance" numeric(14, 2) DEFAULT '0' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallets_id_user_currency_unique" UNIQUE("id","user_id","currency"),
	CONSTRAINT "wallets_type_valid" CHECK ("wallets"."type" IN ('bank_card', 'cash', 'ewallet')),
	CONSTRAINT "wallets_source_valid" CHECK ("wallets"."source" IN ('manual', 'monobank')),
	CONSTRAINT "wallets_currency_format" CHECK ("wallets"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"slug" text,
	"name" text,
	"normalized_name" text,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_kind_valid" CHECK ("categories"."kind" IN ('income', 'expense')),
	CONSTRAINT "categories_system_or_user" CHECK (("categories"."user_id" IS NULL AND "categories"."slug" IS NOT NULL AND "categories"."name" IS NULL AND "categories"."normalized_name" IS NULL)
        OR ("categories"."user_id" IS NOT NULL AND "categories"."slug" IS NULL AND "categories"."name" IS NOT NULL AND "categories"."normalized_name" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "transaction_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"action" text NOT NULL,
	"changes" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transaction_audit_log_action_valid" CHECK ("transaction_audit_log"."action" IN ('create', 'update', 'delete'))
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"occurred_at" timestamp (3) with time zone NOT NULL,
	"source" text NOT NULL,
	"batch_id" uuid,
	"amount" numeric(14, 2) NOT NULL,
	"currency" char(3) NOT NULL,
	"settlement_amount" numeric(14, 2) NOT NULL,
	"settlement_currency" char(3) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"normalized_description" text DEFAULT '' NOT NULL,
	"merchant_name" text,
	"mcc" char(4),
	"provider_transaction_id" text,
	"dedup_fingerprint" char(64),
	"category_id" uuid,
	"category_source" text,
	"category_overridden" boolean DEFAULT false NOT NULL,
	"transfer_transaction_id" uuid,
	"deleted_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_source_valid" CHECK ("transactions"."source" IN ('manual', 'import', 'monobank')),
	CONSTRAINT "transactions_category_source_valid" CHECK ("transactions"."category_source" IN ('manual', 'mcc', 'merchant_rule', 'llm')),
	CONSTRAINT "transactions_currency_format" CHECK ("transactions"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "transactions_amount_signs_match" CHECK (sign("transactions"."amount") = sign("transactions"."settlement_amount")),
	CONSTRAINT "transactions_same_currency_same_amount" CHECK ("transactions"."currency" <> "transactions"."settlement_currency" OR "transactions"."amount" = "transactions"."settlement_amount")
);
--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction_audit_log" ADD CONSTRAINT "transaction_audit_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_wallet_owner_currency_fk" FOREIGN KEY ("wallet_id","user_id","settlement_currency") REFERENCES "public"."wallets"("id","user_id","currency") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_transfer_fk" FOREIGN KEY ("transfer_transaction_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wallets_user_id_idx" ON "wallets" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "categories_slug_unique" ON "categories" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "categories_user_kind_name_unique" ON "categories" USING btree ("user_id","kind","normalized_name");--> statement-breakpoint
CREATE INDEX "categories_user_id_idx" ON "categories" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transaction_audit_log_transaction_idx" ON "transaction_audit_log" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "transaction_audit_log_user_idx" ON "transaction_audit_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transactions_user_occurred_idx" ON "transactions" USING btree ("user_id","occurred_at","id") WHERE "transactions"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "transactions_wallet_occurred_idx" ON "transactions" USING btree ("wallet_id","occurred_at");--> statement-breakpoint
CREATE INDEX "transactions_category_id_idx" ON "transactions" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_wallet_provider_id_unique" ON "transactions" USING btree ("wallet_id","provider_transaction_id") WHERE "transactions"."provider_transaction_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_wallet_fingerprint_unique" ON "transactions" USING btree ("wallet_id","dedup_fingerprint") WHERE "transactions"."dedup_fingerprint" IS NOT NULL;
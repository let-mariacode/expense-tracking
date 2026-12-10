CREATE TABLE "transaction_splits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"category_id" uuid,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transaction_splits_amount_not_zero" CHECK ("transaction_splits"."amount" <> 0),
	CONSTRAINT "transaction_splits_position_valid" CHECK ("transaction_splits"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "merchant_flag" text;--> statement-breakpoint
ALTER TABLE "transaction_splits" ADD CONSTRAINT "transaction_splits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction_splits" ADD CONSTRAINT "transaction_splits_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction_splits" ADD CONSTRAINT "transaction_splits_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "transaction_splits_transaction_position_unique" ON "transaction_splits" USING btree ("transaction_id","position");--> statement-breakpoint
CREATE INDEX "transaction_splits_user_idx" ON "transaction_splits" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transaction_splits_category_idx" ON "transaction_splits" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "transactions_user_flagged_idx" ON "transactions" USING btree ("user_id","occurred_at") WHERE "transactions"."merchant_flag" IN ('online_store', 'unclear');--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_merchant_flag_valid" CHECK ("transactions"."merchant_flag" IN ('online_store', 'unclear', 'none'));
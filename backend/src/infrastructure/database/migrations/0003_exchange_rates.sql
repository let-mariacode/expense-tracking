CREATE TABLE "exchange_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"rate_date" date NOT NULL,
	"effective_date" date NOT NULL,
	"currency" char(3) NOT NULL,
	"rate" numeric(24, 12) NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exchange_rates_provider_date_currency_unique" UNIQUE("provider","rate_date","currency"),
	CONSTRAINT "exchange_rates_provider_valid" CHECK ("exchange_rates"."provider" IN ('nbu')),
	CONSTRAINT "exchange_rates_currency_format" CHECK ("exchange_rates"."currency" ~ '^[A-Z]{3}$' AND "exchange_rates"."currency" <> 'UAH'),
	CONSTRAINT "exchange_rates_rate_positive" CHECK ("exchange_rates"."rate" > 0)
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "rate_id" uuid;--> statement-breakpoint
CREATE INDEX "exchange_rates_date_idx" ON "exchange_rates" USING btree ("rate_date");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_rate_id_exchange_rates_id_fk" FOREIGN KEY ("rate_id") REFERENCES "public"."exchange_rates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_rate_unresolved_idx" ON "transactions" USING btree ("occurred_at") WHERE "transactions"."rate_id" IS NULL;
CREATE TABLE "import_rows" (
	"import_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"status" text NOT NULL,
	"error_code" text,
	"error_message" text,
	"raw" jsonb,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_rows_pk" PRIMARY KEY("import_id","row_number"),
	CONSTRAINT "import_rows_status_valid" CHECK ("import_rows"."status" IN ('imported', 'duplicate', 'skipped', 'error')),
	CONSTRAINT "import_rows_row_number_positive" CHECK ("import_rows"."row_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"format" text NOT NULL,
	"file_kind" text NOT NULL,
	"original_filename" text NOT NULL,
	"file_size" integer NOT NULL,
	"mapping" jsonb,
	"file_content" "bytea",
	"status" text DEFAULT 'pending' NOT NULL,
	"error_code" text,
	"error_message" text,
	"total_rows" integer DEFAULT 0 NOT NULL,
	"imported_count" integer DEFAULT 0 NOT NULL,
	"duplicates_skipped" integer DEFAULT 0 NOT NULL,
	"skipped_count" integer DEFAULT 0 NOT NULL,
	"error_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp (3) with time zone,
	"finished_at" timestamp (3) with time zone,
	CONSTRAINT "imports_format_valid" CHECK ("imports"."format" IN ('privatbank', 'revolut', 'generic')),
	CONSTRAINT "imports_file_kind_valid" CHECK ("imports"."file_kind" IN ('csv', 'xlsx')),
	CONSTRAINT "imports_status_valid" CHECK ("imports"."status" IN ('pending', 'processing', 'completed', 'failed')),
	CONSTRAINT "imports_counts_valid" CHECK ("imports"."total_rows" >= 0 AND "imports"."imported_count" >= 0 AND "imports"."duplicates_skipped" >= 0 AND "imports"."skipped_count" >= 0 AND "imports"."error_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_rows_raw_retention_idx" ON "import_rows" USING btree ("created_at") WHERE "import_rows"."raw" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "imports_user_created_idx" ON "imports" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "imports_wallet_idx" ON "imports" USING btree ("wallet_id");
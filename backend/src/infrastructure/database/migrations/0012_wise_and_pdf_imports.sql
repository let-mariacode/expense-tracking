ALTER TABLE "imports" DROP CONSTRAINT "imports_format_valid";--> statement-breakpoint
ALTER TABLE "imports" DROP CONSTRAINT "imports_file_kind_valid";--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_format_valid" CHECK ("imports"."format" IN ('privatbank', 'revolut', 'wise', 'generic'));--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_file_kind_valid" CHECK ("imports"."file_kind" IN ('csv', 'xlsx', 'pdf'));
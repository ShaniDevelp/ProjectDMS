ALTER TABLE "invoice_lines" ADD COLUMN "batch_id" integer;--> statement-breakpoint
ALTER TABLE "so_lines" ADD COLUMN "batch_id" integer;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "so_lines" ADD CONSTRAINT "so_lines_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE no action ON UPDATE no action;
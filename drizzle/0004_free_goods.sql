ALTER TABLE "grn_lines" ADD COLUMN "free_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "po_lines" ADD COLUMN "free_qty" integer DEFAULT 0 NOT NULL;
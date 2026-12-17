ALTER TABLE "bill_lines" ADD COLUMN "disc_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "grn_lines" ADD COLUMN "disc_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "po_lines" ADD COLUMN "disc_pct" numeric(5, 2) DEFAULT '0' NOT NULL;
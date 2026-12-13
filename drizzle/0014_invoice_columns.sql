ALTER TABLE "customers" ADD COLUMN "license_no" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "cnic" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "awh_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "distributors" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "distributors" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "distributors" ADD COLUMN "license_no" text;--> statement-breakpoint
ALTER TABLE "distributors" ADD COLUMN "ntn" text;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "tp" numeric(14, 4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "disc_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "tax_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "awh_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "bonus_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "sales_tax_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "so_lines" ADD COLUMN "tp" numeric(14, 4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "so_lines" ADD COLUMN "disc_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "so_lines" ADD COLUMN "tax_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "so_lines" ADD COLUMN "awh_pct" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "so_lines" ADD COLUMN "bonus_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Existing lines had no discount or tax, so their trade price is the rate they were sold at.
UPDATE "so_lines" SET "tp" = "rate";--> statement-breakpoint
UPDATE "invoice_lines" SET "tp" = "rate";
ALTER TABLE "sales_invoices" ADD COLUMN "paid_now" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD COLUMN "paid_method" text;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD COLUMN "paid_reference" text;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD COLUMN "paid_receipt_id" integer;
ALTER TABLE "customers" ADD COLUMN "lat" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "lng" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "loc_type" text;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "lat" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "lng" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "loc_accuracy_m" integer;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "loc_captured_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "loc_text" text;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD COLUMN "loc_flag" text;
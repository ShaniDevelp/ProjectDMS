CREATE TABLE "user_notifications" (
	"distributor_id" integer DEFAULT nullif(current_setting('app.distributor_id', true), '')::int NOT NULL,
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"href" text,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "deliveries" ALTER COLUMN "so_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_lines" ALTER COLUMN "so_line_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "kind" text DEFAULT 'order' NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD COLUMN "invoice_line_id" integer;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_distributor_id_distributors_id_fk" FOREIGN KEY ("distributor_id") REFERENCES "public"."distributors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_notifications_user_idx" ON "user_notifications" USING btree ("user_id","at");--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_invoice_line_id_invoice_lines_id_fk" FOREIGN KEY ("invoice_line_id") REFERENCES "public"."invoice_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_active_invoice_uq" ON "deliveries" USING btree ("invoice_id") WHERE status IN ('assigned', 'out');
--> statement-breakpoint
-- Invoices that exist today were delivered the old way (by hand): do not flag them as waiting for delivery.
UPDATE "sales_invoices" SET "delivered_at" = coalesce("submitted_at", "created_at", now()) WHERE "delivered_at" IS NULL;--> statement-breakpoint
ALTER TABLE "user_notifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_notifications" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "user_notifications" USING (distributor_id = nullif(current_setting('app.distributor_id', true), '')::int) WITH CHECK (distributor_id = nullif(current_setting('app.distributor_id', true), '')::int);

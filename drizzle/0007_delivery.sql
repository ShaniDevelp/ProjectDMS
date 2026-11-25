CREATE TABLE "deliveries" (
	"distributor_id" integer DEFAULT nullif(current_setting('app.distributor_id', true), '')::int NOT NULL,
	"id" serial PRIMARY KEY NOT NULL,
	"so_id" integer NOT NULL,
	"customer_id" integer NOT NULL,
	"warehouse_id" integer NOT NULL,
	"assigned_to" integer NOT NULL,
	"assigned_by" integer,
	"status" text DEFAULT 'assigned' NOT NULL,
	"invoice_id" integer,
	"collected" numeric(14, 2) DEFAULT '0' NOT NULL,
	"pay_method" text,
	"note" text,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"finishing_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "delivery_lines" (
	"distributor_id" integer DEFAULT nullif(current_setting('app.distributor_id', true), '')::int NOT NULL,
	"id" serial PRIMARY KEY NOT NULL,
	"delivery_id" integer NOT NULL,
	"so_line_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"qty_planned" integer NOT NULL,
	"qty_delivered" integer DEFAULT 0 NOT NULL,
	"reason" text
);
--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_distributor_id_distributors_id_fk" FOREIGN KEY ("distributor_id") REFERENCES "public"."distributors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_so_id_sales_orders_id_fk" FOREIGN KEY ("so_id") REFERENCES "public"."sales_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_invoice_id_sales_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."sales_invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_distributor_id_distributors_id_fk" FOREIGN KEY ("distributor_id") REFERENCES "public"."distributors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_so_line_id_so_lines_id_fk" FOREIGN KEY ("so_line_id") REFERENCES "public"."so_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deliveries_man_idx" ON "deliveries" USING btree ("assigned_to","status");--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_active_so_uq" ON "deliveries" USING btree ("so_id") WHERE status IN ('assigned', 'out');
--> statement-breakpoint
DO $mig$
DECLARE
  t text;
  tenant_expr constant text := $e$nullif(current_setting('app.distributor_id', true), '')::int$e$;
BEGIN
  FOREACH t IN ARRAY ARRAY['deliveries', 'delivery_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (distributor_id = %s) WITH CHECK (distributor_id = %s)', t, tenant_expr, tenant_expr);
  END LOOP;
END
$mig$;

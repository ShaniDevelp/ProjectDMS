CREATE TABLE "distributors" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"kind" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"distributor_id" integer NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"password_hash" text,
	"salesperson_id" integer,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_distributor_id_distributors_id_fk" FOREIGN KEY ("distributor_id") REFERENCES "public"."distributors"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_salesperson_id_salespersons_id_fk" FOREIGN KEY ("salesperson_id") REFERENCES "public"."salespersons"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_uq" ON "sessions" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "user_tokens_hash_uq" ON "user_tokens" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX "user_tokens_user_idx" ON "user_tokens" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree ("email");
--> statement-breakpoint
CREATE INDEX "users_distributor_idx" ON "users" USING btree ("distributor_id");
--> statement-breakpoint

-- Existing data (single-tenant era) becomes the first distributor.
INSERT INTO "distributors" ("name") VALUES ('Default Distributor');
--> statement-breakpoint
DO $mig$
DECLARE
  t text;
  tenant_expr constant text := $e$nullif(current_setting('app.distributor_id', true), '')::int$e$;
BEGIN
  FOREACH t IN ARRAY ARRAY['activity_log', 'adjustment_lines', 'attachments', 'batch_balances', 'batches', 'bill_lines', 'customers', 'doc_counters', 'grn_lines', 'grns', 'invoice_line_allocations', 'invoice_lines', 'items', 'party_ledger', 'po_lines', 'purchase_bills', 'purchase_orders', 'receipt_allocations', 'receipts', 'return_lines', 'sales_invoices', 'sales_orders', 'sales_returns', 'salespersons', 'so_lines', 'stock_adjustments', 'stock_balances', 'stock_ledger', 'stock_transfers', 'supplier_payment_allocations', 'supplier_payments', 'suppliers', 'territories', 'transfer_lines', 'warehouses'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN distributor_id integer', t);
    EXECUTE format('UPDATE %I SET distributor_id = (SELECT min(id) FROM distributors)', t);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN distributor_id SET NOT NULL', t);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN distributor_id SET DEFAULT %s', t, tenant_expr);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (distributor_id) REFERENCES distributors(id)', t, t || '_distributor_id_distributors_id_fk');
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (distributor_id = %s) WITH CHECK (distributor_id = %s)', t, tenant_expr, tenant_expr);
  END LOOP;
END
$mig$;
--> statement-breakpoint
ALTER TABLE "customers" DROP CONSTRAINT "customers_name_unique";
--> statement-breakpoint
ALTER TABLE "grns" DROP CONSTRAINT "grns_no_unique";
--> statement-breakpoint
ALTER TABLE "items" DROP CONSTRAINT "items_code_unique";
--> statement-breakpoint
ALTER TABLE "purchase_bills" DROP CONSTRAINT "purchase_bills_no_unique";
--> statement-breakpoint
ALTER TABLE "purchase_orders" DROP CONSTRAINT "purchase_orders_no_unique";
--> statement-breakpoint
ALTER TABLE "receipts" DROP CONSTRAINT "receipts_no_unique";
--> statement-breakpoint
ALTER TABLE "sales_invoices" DROP CONSTRAINT "sales_invoices_no_unique";
--> statement-breakpoint
ALTER TABLE "sales_orders" DROP CONSTRAINT "sales_orders_no_unique";
--> statement-breakpoint
ALTER TABLE "sales_returns" DROP CONSTRAINT "sales_returns_no_unique";
--> statement-breakpoint
ALTER TABLE "salespersons" DROP CONSTRAINT "salespersons_name_unique";
--> statement-breakpoint
ALTER TABLE "stock_adjustments" DROP CONSTRAINT "stock_adjustments_no_unique";
--> statement-breakpoint
ALTER TABLE "stock_transfers" DROP CONSTRAINT "stock_transfers_no_unique";
--> statement-breakpoint
ALTER TABLE "supplier_payments" DROP CONSTRAINT "supplier_payments_no_unique";
--> statement-breakpoint
ALTER TABLE "suppliers" DROP CONSTRAINT "suppliers_name_unique";
--> statement-breakpoint
ALTER TABLE "territories" DROP CONSTRAINT "territories_name_unique";
--> statement-breakpoint
ALTER TABLE "warehouses" DROP CONSTRAINT "warehouses_name_unique";
--> statement-breakpoint
ALTER TABLE "doc_counters" DROP CONSTRAINT "doc_counters_series_year_pk";
--> statement-breakpoint
ALTER TABLE "doc_counters" ADD CONSTRAINT "doc_counters_distributor_id_series_year_pk" PRIMARY KEY ("distributor_id","series","year");
--> statement-breakpoint
CREATE UNIQUE INDEX "customers_dist_name_uq" ON "customers" USING btree ("distributor_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX "grns_dist_no_uq" ON "grns" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "items_dist_code_uq" ON "items" USING btree ("distributor_id","code");
--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_bills_dist_no_uq" ON "purchase_bills" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_orders_dist_no_uq" ON "purchase_orders" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "receipts_dist_no_uq" ON "receipts" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_invoices_dist_no_uq" ON "sales_invoices" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_orders_dist_no_uq" ON "sales_orders" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_returns_dist_no_uq" ON "sales_returns" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "salespersons_dist_name_uq" ON "salespersons" USING btree ("distributor_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX "stock_adjustments_dist_no_uq" ON "stock_adjustments" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "stock_transfers_dist_no_uq" ON "stock_transfers" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payments_dist_no_uq" ON "supplier_payments" USING btree ("distributor_id","no");
--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_dist_name_uq" ON "suppliers" USING btree ("distributor_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX "territories_dist_name_uq" ON "territories" USING btree ("distributor_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX "warehouses_dist_name_uq" ON "warehouses" USING btree ("distributor_id","name");

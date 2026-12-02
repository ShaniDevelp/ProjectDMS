CREATE TABLE "salesperson_territories" (
	"distributor_id" integer DEFAULT nullif(current_setting('app.distributor_id', true), '')::int NOT NULL,
	"salesperson_id" integer NOT NULL,
	"territory_id" integer NOT NULL,
	CONSTRAINT "salesperson_territories_salesperson_id_territory_id_pk" PRIMARY KEY("salesperson_id","territory_id")
);
--> statement-breakpoint
ALTER TABLE "salespersons" ADD COLUMN "role" text DEFAULT 'salesperson' NOT NULL;--> statement-breakpoint
ALTER TABLE "salesperson_territories" ADD CONSTRAINT "salesperson_territories_distributor_id_distributors_id_fk" FOREIGN KEY ("distributor_id") REFERENCES "public"."distributors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salesperson_territories" ADD CONSTRAINT "salesperson_territories_salesperson_id_salespersons_id_fk" FOREIGN KEY ("salesperson_id") REFERENCES "public"."salespersons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salesperson_territories" ADD CONSTRAINT "salesperson_territories_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "salesperson_territories_territory_idx" ON "salesperson_territories" USING btree ("territory_id");--> statement-breakpoint
DO $mig$
DECLARE
  tenant_expr constant text := $e$nullif(current_setting('app.distributor_id', true), '')::int$e$;
BEGIN
  ALTER TABLE salesperson_territories ENABLE ROW LEVEL SECURITY;
  ALTER TABLE salesperson_territories FORCE ROW LEVEL SECURITY;
  EXECUTE format('CREATE POLICY tenant_isolation ON salesperson_territories USING (distributor_id = %s) WITH CHECK (distributor_id = %s)', tenant_expr, tenant_expr);
END
$mig$;
--> statement-breakpoint
-- Data moves, one business at a time (tables use forced row-level security, so the tenant setting must be set).
DO $mig$
DECLARE
  d int;
  u record;
  nm text;
  sid int;
BEGIN
  FOR d IN SELECT id FROM distributors LOOP
    PERFORM set_config('app.distributor_id', d::text, true);

    -- 1. Vans are gone: they become ordinary warehouses (their stock stays where it is).
    UPDATE warehouses SET kind = 'godown' WHERE kind <> 'godown';

    -- 2. Areas are two levels (City → Sub-area): anything deeper moves up under its city.
    WITH RECURSIVE up AS (
      SELECT id, parent_id AS anc, 1 AS depth FROM territories WHERE parent_id IS NOT NULL
      UNION ALL
      SELECT up.id, t.parent_id, up.depth + 1 FROM up JOIN territories t ON t.id = up.anc
      WHERE t.parent_id IS NOT NULL AND up.depth < 20
    ), root AS (SELECT DISTINCT ON (id) id, anc FROM up ORDER BY id, depth DESC)
    UPDATE territories t SET parent_id = root.anc FROM root WHERE t.id = root.id AND t.parent_id IS DISTINCT FROM root.anc;

    -- 3. Employees have a role. Linked salesperson logins keep their employee; every other login gets one.
    UPDATE salespersons s SET role = x.role FROM users x WHERE x.salesperson_id = s.id AND x.distributor_id = d;
    FOR u IN SELECT id, name, role, status FROM users WHERE distributor_id = d AND salesperson_id IS NULL ORDER BY id LOOP
      sid := NULL;
      -- A salesperson login whose name matches a free salesperson employee is that person.
      IF u.role = 'salesperson' THEN
        SELECT s.id INTO sid FROM salespersons s
        WHERE lower(s.name) = lower(u.name) AND s.role = 'salesperson'
          AND NOT EXISTS (SELECT 1 FROM users x WHERE x.salesperson_id = s.id)
        ORDER BY s.id LIMIT 1;
      END IF;
      IF sid IS NULL THEN
        nm := u.name;
        IF EXISTS (SELECT 1 FROM salespersons WHERE name = nm) THEN
          nm := u.name || ' (' || CASE u.role WHEN 'admin' THEN 'Admin' WHEN 'delivery' THEN 'Delivery' ELSE 'Sales' END || ')';
        END IF;
        IF EXISTS (SELECT 1 FROM salespersons WHERE name = nm) THEN
          nm := nm || ' #' || u.id;
        END IF;
        INSERT INTO salespersons (name, role, active) VALUES (nm, u.role, u.status <> 'disabled') RETURNING id INTO sid;
      END IF;
      UPDATE users SET salesperson_id = sid WHERE id = u.id;
    END LOOP;

    -- 4. Salespeople now cover areas: start them on the areas of the shops they already had.
    INSERT INTO salesperson_territories (salesperson_id, territory_id)
    SELECT DISTINCT c.salesperson_id, c.territory_id FROM customers c
    WHERE c.salesperson_id IS NOT NULL AND c.territory_id IS NOT NULL
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.distributor_id', '', true);
END
$mig$;

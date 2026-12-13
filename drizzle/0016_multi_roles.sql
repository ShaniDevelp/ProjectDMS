ALTER TABLE "salespersons" ADD COLUMN "roles" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "role" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "roles" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION sync_roles() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF cardinality(NEW.roles) = 0 THEN
    NEW.roles := ARRAY[NEW.role];
  ELSIF NOT (NEW.role = ANY (NEW.roles)) THEN
    -- Whichever side was written wins: a new roles list moves the main role into it, a new main role replaces the list.
    IF TG_OP = 'UPDATE' AND NEW.roles IS NOT DISTINCT FROM OLD.roles THEN
      NEW.roles := ARRAY[NEW.role];
    ELSE
      NEW.role := NEW.roles[1];
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER users_sync_roles BEFORE INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION sync_roles();--> statement-breakpoint
CREATE TRIGGER salespersons_sync_roles BEFORE INSERT OR UPDATE ON salespersons FOR EACH ROW EXECUTE FUNCTION sync_roles();--> statement-breakpoint
UPDATE users SET roles = ARRAY[role];--> statement-breakpoint
UPDATE salespersons SET roles = ARRAY[role];

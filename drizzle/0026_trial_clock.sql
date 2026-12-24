ALTER TABLE "distributors" ADD COLUMN "trial_ends_at" timestamp with time zone DEFAULT now() + interval '30 days' NOT NULL;--> statement-breakpoint
-- Every business that exists today starts a fresh 30-day free trial from this migration. The "paid until" date the
-- previous migration handed out as a grace period is withdrawn: nobody has paid yet.
UPDATE "distributors" SET "plan" = 'trial', "paid_until" = NULL;--> statement-breakpoint
ALTER TABLE "distributors" ALTER COLUMN "plan" SET DEFAULT 'trial';--> statement-breakpoint
ALTER TABLE "distributors" ALTER COLUMN "plan" SET NOT NULL;

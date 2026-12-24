ALTER TABLE "distributors" ADD COLUMN "paid_until" date;--> statement-breakpoint
-- Businesses that already exist when billing starts get 30 days to subscribe instead of being locked out.
UPDATE "distributors" SET "paid_until" = current_date + 30;

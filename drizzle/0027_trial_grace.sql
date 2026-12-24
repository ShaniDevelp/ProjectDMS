-- A business that has not paid gets its real 30 days from sign-up, but never less than 7 days from now,
-- so businesses that already exist are not locked out without warning.
UPDATE "distributors" SET "trial_ends_at" = GREATEST("created_at" + interval '30 days', now() + interval '7 days') WHERE "paid_until" IS NULL;

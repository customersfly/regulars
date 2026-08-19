-- Signup asks guests for their full name, not just a first name, so the column
-- says what it holds. Nothing is rewritten: rows keep whatever was typed, and
-- greetings take the first word through `$lib/guest-name`.
ALTER TABLE "customer" RENAME COLUMN "first_name" TO "name";

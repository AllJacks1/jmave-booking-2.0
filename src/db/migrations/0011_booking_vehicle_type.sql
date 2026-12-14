ALTER TABLE "bookings" ADD COLUMN "body_type" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "vehicle_mismatch_reason" text;--> statement-breakpoint
-- Backfill: type and category from the quotation first, else from the assigned car.
UPDATE "bookings" b SET "body_type" = q."body_type", "category" = q."category"
  FROM "quotations" q WHERE b."quotation_id" = q."id" AND q."body_type" IS NOT NULL;--> statement-breakpoint
UPDATE "bookings" b SET "body_type" = v."body_type", "category" = v."category"
  FROM "vehicles" v WHERE b."vehicle_id" = v."id" AND b."body_type" IS NULL;

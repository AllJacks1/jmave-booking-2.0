-- Body types become text: a rate card can add body types (rate_cards.data.customVehicles).
ALTER TABLE "quotations" ALTER COLUMN "body_type" SET DATA TYPE text USING "body_type"::text;--> statement-breakpoint
ALTER TABLE "vehicles" ALTER COLUMN "body_type" SET DATA TYPE text USING "body_type"::text;--> statement-breakpoint
DROP TYPE "public"."body_type";

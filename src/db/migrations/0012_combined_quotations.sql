ALTER TABLE "bookings" DROP CONSTRAINT "bookings_quotation_id_unique";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "trip_no" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "quotations" ADD COLUMN "extra_trips" jsonb;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_quotation_trip_unique" UNIQUE("quotation_id","trip_no");
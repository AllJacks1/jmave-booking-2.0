ALTER TABLE "bookings" ADD COLUMN "vra_number" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "vra_issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "vra_issued_by" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_vra_issued_by_user_id_fk" FOREIGN KEY ("vra_issued_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_vra_number_unique" UNIQUE("vra_number");
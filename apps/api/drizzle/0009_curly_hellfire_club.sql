CREATE TABLE "appointments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"doctor_id" uuid NOT NULL,
	"centre_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"consultation_fee_paise" integer NOT NULL,
	"slot_duration_minutes" integer NOT NULL,
	"consultation_mode" varchar(20) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"reviewed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointments_status_valid" CHECK ("appointments"."status" in ('pending', 'confirmed', 'rejected', 'cancelled')),
	CONSTRAINT "appointments_time_order_valid" CHECK ("appointments"."starts_at" < "appointments"."ends_at"),
	CONSTRAINT "appointments_fee_nonnegative" CHECK ("appointments"."consultation_fee_paise" >= 0),
	CONSTRAINT "appointments_slot_duration_valid" CHECK ("appointments"."slot_duration_minutes" between 5 and 240),
	CONSTRAINT "appointments_consultation_mode_valid" CHECK ("appointments"."consultation_mode" in ('in_clinic', 'online'))
);
--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_doctor_id_doctors_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."doctors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_centre_id_diagnostic_centres_id_fk" FOREIGN KEY ("centre_id") REFERENCES "public"."diagnostic_centres"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointments_patient_created_idx" ON "appointments" USING btree ("patient_id","created_at");--> statement-breakpoint
CREATE INDEX "appointments_centre_schedule_idx" ON "appointments" USING btree ("centre_id","starts_at");--> statement-breakpoint
CREATE INDEX "appointments_doctor_schedule_idx" ON "appointments" USING btree ("doctor_id","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "appointments_doctor_start_active_unique" ON "appointments" USING btree ("doctor_id","starts_at") WHERE "appointments"."status" in ('pending', 'confirmed');
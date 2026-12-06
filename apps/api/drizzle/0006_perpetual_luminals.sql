ALTER TABLE "doctor_centres" ADD COLUMN "association_status" varchar(32) DEFAULT 'pending_partner_review' NOT NULL;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "initiated_by" varchar(10) DEFAULT 'partner' NOT NULL;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "available_days" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "start_time" varchar(5);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "end_time" varchar(5);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "slot_duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "consultation_mode" varchar(20);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "message" varchar(500);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "partner_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "doctor_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "rejection_reason" varchar(500);--> statement-breakpoint
UPDATE "doctor_centres"
SET
	"association_status" = CASE WHEN "is_active" THEN 'pending_doctor_approval' ELSE 'rejected' END,
	"initiated_by" = 'partner',
	"is_active" = false,
	"updated_at" = now();--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_association_status_valid" CHECK ("doctor_centres"."association_status" in ('pending_partner_review', 'pending_doctor_approval', 'active', 'rejected', 'cancelled'));--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_initiated_by_valid" CHECK ("doctor_centres"."initiated_by" in ('doctor', 'partner'));--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_slot_duration_valid" CHECK ("doctor_centres"."slot_duration_minutes" is null or "doctor_centres"."slot_duration_minutes" between 5 and 240);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_consultation_mode_valid" CHECK ("doctor_centres"."consultation_mode" is null or "doctor_centres"."consultation_mode" in ('in_clinic', 'online'));
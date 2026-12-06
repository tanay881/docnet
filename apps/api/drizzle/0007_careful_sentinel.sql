ALTER TABLE "doctor_centres" ADD COLUMN "proposal_status" varchar(32);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "proposed_fee_paise" integer;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "proposed_available_days" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "proposed_start_time" varchar(5);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "proposed_end_time" varchar(5);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "proposed_slot_duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "proposed_consultation_mode" varchar(20);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "proposed_message" varchar(500);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_proposal_status_valid" CHECK ("doctor_centres"."proposal_status" is null or "doctor_centres"."proposal_status" = 'pending_doctor_approval');--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_proposed_fee_nonnegative" CHECK ("doctor_centres"."proposed_fee_paise" is null or "doctor_centres"."proposed_fee_paise" >= 0);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_proposed_slot_duration_valid" CHECK ("doctor_centres"."proposed_slot_duration_minutes" is null or "doctor_centres"."proposed_slot_duration_minutes" between 5 and 240);--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_proposed_consultation_mode_valid" CHECK ("doctor_centres"."proposed_consultation_mode" is null or "doctor_centres"."proposed_consultation_mode" in ('in_clinic', 'online'));
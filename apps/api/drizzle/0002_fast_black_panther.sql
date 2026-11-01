ALTER TABLE "doctor_centres" ALTER COLUMN "consultation_fee_paise" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "doctors" ALTER COLUMN "qualification" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "doctors" ALTER COLUMN "experience_years" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "diagnostic_centres" ADD COLUMN "phone_numbers" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "diagnostic_centres" ADD COLUMN "source_note" text;--> statement-breakpoint
ALTER TABLE "doctor_centres" ADD COLUMN "timings" varchar(180);
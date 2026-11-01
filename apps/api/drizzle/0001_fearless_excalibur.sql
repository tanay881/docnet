CREATE TABLE "patient_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"email" varchar(254),
	"phone_e164" varchar(16),
	"password_hash" text,
	"email_verified_at" timestamp with time zone,
	"phone_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patients_have_login_identifier" CHECK ("patients"."email" is not null or "patients"."phone_e164" is not null),
	CONSTRAINT "patients_email_password_pair" CHECK ("patients"."password_hash" is null or "patients"."email" is not null)
);
--> statement-breakpoint
CREATE TABLE "phone_otp_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phone_e164" varchar(16) NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "phone_otp_challenges_attempts_nonnegative" CHECK ("phone_otp_challenges"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "patient_sessions" ADD CONSTRAINT "patient_sessions_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "patient_sessions_token_hash_unique" ON "patient_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "patient_sessions_patient_id_idx" ON "patient_sessions" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "patient_sessions_expires_at_idx" ON "patient_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "patients_email_unique" ON "patients" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "patients_phone_e164_unique" ON "patients" USING btree ("phone_e164");--> statement-breakpoint
CREATE INDEX "phone_otp_challenges_phone_created_idx" ON "phone_otp_challenges" USING btree ("phone_e164","created_at");--> statement-breakpoint
CREATE INDEX "phone_otp_challenges_expires_at_idx" ON "phone_otp_challenges" USING btree ("expires_at");
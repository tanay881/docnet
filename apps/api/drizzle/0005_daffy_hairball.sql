CREATE TABLE "doctor_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doctor_id" uuid,
	"full_name" varchar(120) NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" text NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "doctor_accounts_status_valid" CHECK ("doctor_accounts"."status" in ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "doctor_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doctor_account_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "doctor_accounts" ADD CONSTRAINT "doctor_accounts_doctor_id_doctors_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."doctors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doctor_sessions" ADD CONSTRAINT "doctor_sessions_doctor_account_id_doctor_accounts_id_fk" FOREIGN KEY ("doctor_account_id") REFERENCES "public"."doctor_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "doctor_accounts_doctor_id_unique" ON "doctor_accounts" USING btree ("doctor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "doctor_accounts_email_unique" ON "doctor_accounts" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "doctor_sessions_token_hash_unique" ON "doctor_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "doctor_sessions_account_id_idx" ON "doctor_sessions" USING btree ("doctor_account_id");--> statement-breakpoint
CREATE INDEX "doctor_sessions_expires_at_idx" ON "doctor_sessions" USING btree ("expires_at");
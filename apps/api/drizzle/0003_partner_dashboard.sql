CREATE TABLE "diagnostic_centre_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"centre_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" varchar(500),
	"price_paise" integer,
	"image_url" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diagnostic_centre_services_price_nonnegative" CHECK ("diagnostic_centre_services"."price_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "partner_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"centre_id" uuid NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" text NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_accounts_status_valid" CHECK ("partner_accounts"."status" in ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "partner_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_account_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "diagnostic_centres" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "doctors" ADD COLUMN "created_by_partner_account_id" uuid;--> statement-breakpoint
ALTER TABLE "diagnostic_centre_services" ADD CONSTRAINT "diagnostic_centre_services_centre_id_diagnostic_centres_id_fk" FOREIGN KEY ("centre_id") REFERENCES "public"."diagnostic_centres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_accounts" ADD CONSTRAINT "partner_accounts_centre_id_diagnostic_centres_id_fk" FOREIGN KEY ("centre_id") REFERENCES "public"."diagnostic_centres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_sessions" ADD CONSTRAINT "partner_sessions_partner_account_id_partner_accounts_id_fk" FOREIGN KEY ("partner_account_id") REFERENCES "public"."partner_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diagnostic_centre_services_centre_active_idx" ON "diagnostic_centre_services" USING btree ("centre_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_accounts_email_unique" ON "partner_accounts" USING btree ("email");--> statement-breakpoint
CREATE INDEX "partner_accounts_centre_status_idx" ON "partner_accounts" USING btree ("centre_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_sessions_token_hash_unique" ON "partner_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "partner_sessions_account_id_idx" ON "partner_sessions" USING btree ("partner_account_id");--> statement-breakpoint
CREATE INDEX "partner_sessions_expires_at_idx" ON "partner_sessions" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "doctors" ADD CONSTRAINT "doctors_created_by_partner_account_id_partner_accounts_id_fk" FOREIGN KEY ("created_by_partner_account_id") REFERENCES "public"."partner_accounts"("id") ON DELETE set null ON UPDATE no action;
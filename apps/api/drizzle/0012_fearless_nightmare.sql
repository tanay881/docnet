CREATE TABLE "chat_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" varchar(24) NOT NULL,
	"doctor_id" uuid,
	"patient_id" uuid,
	"centre_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_conversations_participants_valid" CHECK (("chat_conversations"."type" = 'doctor_patient' and "chat_conversations"."doctor_id" is not null and "chat_conversations"."patient_id" is not null and "chat_conversations"."centre_id" is null)
        or ("chat_conversations"."type" = 'doctor_centre' and "chat_conversations"."doctor_id" is not null and "chat_conversations"."centre_id" is not null and "chat_conversations"."patient_id" is null)
        or ("chat_conversations"."type" = 'centre_patient' and "chat_conversations"."centre_id" is not null and "chat_conversations"."patient_id" is not null and "chat_conversations"."doctor_id" is null))
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"sender_role" varchar(12) NOT NULL,
	"sender_patient_id" uuid,
	"sender_doctor_account_id" uuid,
	"sender_partner_account_id" uuid,
	"message" varchar(4000) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_messages_sender_valid" CHECK (("chat_messages"."sender_role" = 'patient' and "chat_messages"."sender_patient_id" is not null and "chat_messages"."sender_doctor_account_id" is null and "chat_messages"."sender_partner_account_id" is null)
        or ("chat_messages"."sender_role" = 'doctor' and "chat_messages"."sender_doctor_account_id" is not null and "chat_messages"."sender_patient_id" is null and "chat_messages"."sender_partner_account_id" is null)
        or ("chat_messages"."sender_role" = 'partner' and "chat_messages"."sender_partner_account_id" is not null and "chat_messages"."sender_patient_id" is null and "chat_messages"."sender_doctor_account_id" is null)),
	CONSTRAINT "chat_messages_text_not_empty" CHECK (length(trim("chat_messages"."message")) > 0)
);
--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_doctor_id_doctors_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."doctors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversations" ADD CONSTRAINT "chat_conversations_centre_id_diagnostic_centres_id_fk" FOREIGN KEY ("centre_id") REFERENCES "public"."diagnostic_centres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_conversation_id_chat_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_patient_id_patients_id_fk" FOREIGN KEY ("sender_patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_doctor_account_id_doctor_accounts_id_fk" FOREIGN KEY ("sender_doctor_account_id") REFERENCES "public"."doctor_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_partner_account_id_partner_accounts_id_fk" FOREIGN KEY ("sender_partner_account_id") REFERENCES "public"."partner_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversations_doctor_patient_unique" ON "chat_conversations" USING btree ("doctor_id","patient_id") WHERE "chat_conversations"."type" = 'doctor_patient';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversations_doctor_centre_unique" ON "chat_conversations" USING btree ("doctor_id","centre_id") WHERE "chat_conversations"."type" = 'doctor_centre';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversations_centre_patient_unique" ON "chat_conversations" USING btree ("centre_id","patient_id") WHERE "chat_conversations"."type" = 'centre_patient';--> statement-breakpoint
CREATE INDEX "chat_messages_conversation_created_idx" ON "chat_messages" USING btree ("conversation_id","created_at");
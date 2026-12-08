CREATE TABLE "chat_read_states" (
	"conversation_id" uuid NOT NULL,
	"participant_role" varchar(12) NOT NULL,
	"patient_id" uuid,
	"doctor_account_id" uuid,
	"partner_account_id" uuid,
	"last_read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_read_states_conversation_id_participant_role_pk" PRIMARY KEY("conversation_id","participant_role"),
	CONSTRAINT "chat_read_states_participant_valid" CHECK (("chat_read_states"."participant_role" = 'patient' and "chat_read_states"."patient_id" is not null and "chat_read_states"."doctor_account_id" is null and "chat_read_states"."partner_account_id" is null)
        or ("chat_read_states"."participant_role" = 'doctor' and "chat_read_states"."doctor_account_id" is not null and "chat_read_states"."patient_id" is null and "chat_read_states"."partner_account_id" is null)
        or ("chat_read_states"."participant_role" = 'partner' and "chat_read_states"."partner_account_id" is not null and "chat_read_states"."patient_id" is null and "chat_read_states"."doctor_account_id" is null))
);
--> statement-breakpoint
ALTER TABLE "chat_read_states" ADD CONSTRAINT "chat_read_states_conversation_id_chat_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_read_states" ADD CONSTRAINT "chat_read_states_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_read_states" ADD CONSTRAINT "chat_read_states_doctor_account_id_doctor_accounts_id_fk" FOREIGN KEY ("doctor_account_id") REFERENCES "public"."doctor_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_read_states" ADD CONSTRAINT "chat_read_states_partner_account_id_partner_accounts_id_fk" FOREIGN KEY ("partner_account_id") REFERENCES "public"."partner_accounts"("id") ON DELETE cascade ON UPDATE no action;
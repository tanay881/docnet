ALTER TABLE "doctor_centres" ADD CONSTRAINT "doctor_centres_active_terms_valid" CHECK ("doctor_centres"."association_status" <> 'active' or (
        "doctor_centres"."consultation_fee_paise" is not null
        and cardinality("doctor_centres"."available_days") > 0
        and "doctor_centres"."start_time" is not null
        and "doctor_centres"."end_time" is not null
        and "doctor_centres"."slot_duration_minutes" is not null
        and "doctor_centres"."consultation_mode" is not null
        and "doctor_centres"."doctor_approved_at" is not null
      ));
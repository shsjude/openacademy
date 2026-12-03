-- Additional definitions recovered by preparing static SQL from the existing routes.
ALTER TABLE school_period_templates ADD COLUMN created_at timestamptz DEFAULT now(), ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE message_thread_participants ADD COLUMN is_muted boolean NOT NULL DEFAULT false;
ALTER TABLE unit_plan_documents ADD COLUMN content_type text NOT NULL DEFAULT 'application/pdf', ADD COLUMN created_at timestamptz DEFAULT now();
-- Existing grading code explicitly writes score_scaled as text (numeric contribution text).
ALTER TABLE grades DROP CONSTRAINT grades_score_scaled_check;
ALTER TABLE grades ALTER COLUMN score_scaled TYPE text USING score_scaled::text;
ALTER TABLE section_term_gradebook ADD COLUMN term_gradebook_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 ADD COLUMN override_percent numeric CHECK(override_percent BETWEEN 0 AND 100),
 ADD COLUMN locked_by_user_id uuid, ADD COLUMN locked_at timestamptz,
 ADD FOREIGN KEY(tenant_id,locked_by_user_id) REFERENCES users(tenant_id,user_id);
ALTER TABLE student_academic_reports ADD COLUMN class_teacher_comment text, ADD COLUMN overall_comment text;
ALTER TABLE school_terms ADD COLUMN term_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE users ADD COLUMN oidc_sub text GENERATED ALWAYS AS (cognito_sub) STORED;

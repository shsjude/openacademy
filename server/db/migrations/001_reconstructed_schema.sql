-- Reconstructed from application SQL, not a verified copy of the former database.
CREATE TABLE tenants (
 tenant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 code text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE users (
 user_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 role text NOT NULL CHECK(role IN ('SUPERADMIN','SCHOOLADMIN','SCHOOL_ADMIN','TEACHER','STUDENT','GUARDIAN')),
 email text NOT NULL, first_name text, last_name text, full_name text NOT NULL,
 cognito_sub text UNIQUE, avatar_url text, is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,user_id), UNIQUE(tenant_id,email)
);
CREATE UNIQUE INDEX users_email_normalized ON users(lower(email));
CREATE TABLE students (
 student_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 user_id uuid NOT NULL UNIQUE, student_no text, year_level text, entry_year int, exit_year int,
 exit_reason text, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,student_id), UNIQUE(tenant_id,student_no),
 FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE guardians (
 guardian_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 user_id uuid NOT NULL UNIQUE, phone text, occupation text, address text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,guardian_id), FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE teachers (
 teacher_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 user_id uuid NOT NULL UNIQUE, FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE student_guardians (
 tenant_id uuid NOT NULL, student_id uuid NOT NULL, guardian_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,student_id,guardian_id),
 FOREIGN KEY(tenant_id,student_id) REFERENCES students(tenant_id,student_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,guardian_id) REFERENCES guardians(tenant_id,guardian_id) ON DELETE CASCADE
);
CREATE TABLE curriculums (
 curriculum_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL, version text, UNIQUE(tenant_id,curriculum_id), UNIQUE(tenant_id,name,version)
);
CREATE TABLE subjects (
 subject_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 curriculum_id uuid, code text NOT NULL, name text NOT NULL, UNIQUE(tenant_id,subject_id),
 UNIQUE(tenant_id,code), FOREIGN KEY(tenant_id,curriculum_id) REFERENCES curriculums(tenant_id,curriculum_id)
);
CREATE TABLE classes (
 class_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL, year_level text, subject_id uuid,
 UNIQUE(tenant_id,class_id), FOREIGN KEY(tenant_id,subject_id) REFERENCES subjects(tenant_id,subject_id)
);
CREATE TABLE sections (
 section_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 class_id uuid NOT NULL, teacher_user_id uuid NOT NULL, code text NOT NULL,
 academic_year text, is_archived boolean NOT NULL DEFAULT false, created_at timestamptz DEFAULT now(),
 UNIQUE(tenant_id,section_id), UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,class_id) REFERENCES classes(tenant_id,class_id),
 FOREIGN KEY(tenant_id,teacher_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE enrollments (
 enrollment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
 section_id uuid NOT NULL, student_id uuid NOT NULL, status text NOT NULL DEFAULT 'ACTIVE',
 enrolled_at timestamptz DEFAULT now(), UNIQUE(tenant_id,section_id,student_id),
 FOREIGN KEY(tenant_id,section_id) REFERENCES sections(tenant_id,section_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,student_id) REFERENCES students(tenant_id,student_id) ON DELETE CASCADE
);
CREATE TABLE school_terms (
 tenant_id uuid NOT NULL REFERENCES tenants, academic_year text NOT NULL, term_number int NOT NULL CHECK(term_number>0),
 name text NOT NULL, start_date date NOT NULL, end_date date NOT NULL CHECK(end_date>=start_date),
 is_current boolean NOT NULL DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 PRIMARY KEY(tenant_id,academic_year,term_number)
);
CREATE UNIQUE INDEX school_terms_one_current ON school_terms(tenant_id) WHERE is_current;
CREATE TABLE school_period_templates (
 period_template_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 academic_year text NOT NULL, name text NOT NULL, display_order int NOT NULL,
 start_time time NOT NULL, end_time time NOT NULL CHECK(end_time>start_time), is_break boolean DEFAULT false,
 UNIQUE(tenant_id,period_template_id), UNIQUE(tenant_id,academic_year,display_order)
);
CREATE TABLE section_timetables (
 timetable_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, section_id uuid NOT NULL,
 day_of_week smallint NOT NULL CHECK(day_of_week BETWEEN 1 AND 7), block_number smallint NOT NULL CHECK(block_number>0),
 UNIQUE(tenant_id,section_id,day_of_week,block_number),
 FOREIGN KEY(tenant_id,section_id) REFERENCES sections(tenant_id,section_id) ON DELETE CASCADE
);
CREATE TABLE section_timetable_slots (
 slot_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, section_id uuid NOT NULL,
 weekday smallint NOT NULL CHECK(weekday BETWEEN 1 AND 7), period_template_id uuid,
 created_at timestamptz DEFAULT now(), FOREIGN KEY(tenant_id,section_id) REFERENCES sections(tenant_id,section_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,period_template_id) REFERENCES school_period_templates(tenant_id,period_template_id)
);
CREATE TABLE attendance (
 att_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, section_id uuid NOT NULL,
 student_id uuid NOT NULL, date date NOT NULL, status text NOT NULL, remark text, entered_by uuid,
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 UNIQUE(tenant_id,section_id,student_id,date),
 FOREIGN KEY(tenant_id,section_id,student_id) REFERENCES enrollments(tenant_id,section_id,student_id),
 FOREIGN KEY(tenant_id,entered_by) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE standards (
 standard_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 subject_id uuid, code text NOT NULL, title text NOT NULL, description text,
 UNIQUE(tenant_id,standard_id), UNIQUE(tenant_id,subject_id,code),
 FOREIGN KEY(tenant_id,subject_id) REFERENCES subjects(tenant_id,subject_id)
);
CREATE TABLE strands (
 strand_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, standard_id uuid NOT NULL,
 code text NOT NULL, title text NOT NULL, description text, UNIQUE(tenant_id,strand_id),
 UNIQUE(tenant_id,standard_id,code), FOREIGN KEY(tenant_id,standard_id) REFERENCES standards(tenant_id,standard_id)
);
CREATE TABLE units (
 unit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, section_id uuid NOT NULL,
 title text NOT NULL, academic_year text NOT NULL, term_number int NOT NULL,
 start_date date, end_date date CHECK(end_date>=start_date), overview text,
 unit_objectives jsonb DEFAULT '[]', key_concepts jsonb DEFAULT '[]', related_concepts jsonb DEFAULT '[]',
 global_context text, statement_of_inquiry text, inquiry_questions jsonb DEFAULT '[]',
 learning_experiences jsonb DEFAULT '[]', resources jsonb DEFAULT '[]', differentiation text,
 planned_assessments jsonb DEFAULT '[]', reflections jsonb DEFAULT '{}', standards_json jsonb DEFAULT '[]',
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE(tenant_id,unit_id),
 FOREIGN KEY(tenant_id,section_id) REFERENCES sections(tenant_id,section_id),
 FOREIGN KEY(tenant_id,academic_year,term_number) REFERENCES school_terms
);
CREATE TABLE unit_standards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, unit_id uuid NOT NULL,
 standard_id uuid, strand_id uuid, standard_code text NOT NULL, strand_code text,
 UNIQUE(tenant_id,unit_id,standard_code,strand_code),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,unit_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,standard_id) REFERENCES standards(tenant_id,standard_id),
 FOREIGN KEY(tenant_id,strand_id) REFERENCES strands(tenant_id,strand_id)
);
CREATE TABLE tasks (
 task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, unit_id uuid NOT NULL,
 section_id uuid NOT NULL, standard_id uuid, strand_id uuid, title text NOT NULL, description text,
 type text NOT NULL, due_at timestamptz, weight numeric NOT NULL DEFAULT 1 CHECK(weight>=0),
 rubric_json jsonb, allow_dropbox_submission boolean NOT NULL DEFAULT true, created_at timestamptz DEFAULT now(),
 updated_at timestamptz DEFAULT now(), UNIQUE(tenant_id,task_id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,unit_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,section_id) REFERENCES sections(tenant_id,section_id),
 FOREIGN KEY(tenant_id,standard_id) REFERENCES standards(tenant_id,standard_id),
 FOREIGN KEY(tenant_id,strand_id) REFERENCES strands(tenant_id,strand_id)
);
CREATE TABLE grades (
 grade_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, task_id uuid NOT NULL, student_id uuid NOT NULL,
 score_raw numeric CHECK(score_raw>=0), score_scaled numeric CHECK(score_scaled>=0), feedback text, graded_at timestamptz DEFAULT now(),
 UNIQUE(tenant_id,grade_id), UNIQUE(tenant_id,task_id,student_id),
 FOREIGN KEY(tenant_id,task_id) REFERENCES tasks(tenant_id,task_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,student_id) REFERENCES students(tenant_id,student_id)
);
CREATE TABLE task_submissions (
 submission_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, task_id uuid NOT NULL, student_id uuid NOT NULL,
 file_key text NOT NULL, file_name text NOT NULL, file_size bigint CHECK(file_size>=0), content_type text,
 created_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz DEFAULT now(), is_locked boolean NOT NULL DEFAULT false,
 grade_id uuid, graded boolean DEFAULT false, UNIQUE(tenant_id,submission_id),
 FOREIGN KEY(tenant_id,task_id) REFERENCES tasks(tenant_id,task_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,student_id) REFERENCES students(tenant_id,student_id),
 FOREIGN KEY(tenant_id,grade_id) REFERENCES grades(tenant_id,grade_id)
);
CREATE INDEX task_submissions_latest ON task_submissions(tenant_id,task_id,student_id,created_at DESC);
CREATE TABLE section_term_gradebook (
 tenant_id uuid NOT NULL, section_id uuid NOT NULL, student_id uuid NOT NULL, academic_year text NOT NULL,
 term_number int NOT NULL, teacher_comment text, last_edited_by_user_id uuid, is_locked boolean DEFAULT false,
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 PRIMARY KEY(tenant_id,section_id,student_id,academic_year,term_number),
 FOREIGN KEY(tenant_id,section_id,student_id) REFERENCES enrollments(tenant_id,section_id,student_id),
 FOREIGN KEY(tenant_id,academic_year,term_number) REFERENCES school_terms,
 FOREIGN KEY(tenant_id,last_edited_by_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE unit_plan_documents (
 document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, unit_id uuid NOT NULL,
 s3_key text NOT NULL, version int NOT NULL DEFAULT 1, byte_size bigint, etag text, updated_at timestamptz DEFAULT now(),
 UNIQUE(tenant_id,unit_id), FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,unit_id) ON DELETE CASCADE
);
CREATE TABLE files (
 file_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 file_url text NOT NULL, type text NOT NULL, created_at timestamptz DEFAULT now()
);
CREATE TABLE message_threads (
 thread_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 thread_type text NOT NULL, dm_key text, created_by_user_id uuid, title text,
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), last_message_at timestamptz DEFAULT now(),
 UNIQUE(tenant_id,thread_id), UNIQUE(tenant_id,dm_key),
 FOREIGN KEY(tenant_id,created_by_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE message_thread_participants (
 participant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, thread_id uuid NOT NULL, user_id uuid NOT NULL,
 is_archived boolean DEFAULT false, last_read_at timestamptz, UNIQUE(tenant_id,thread_id,user_id),
 FOREIGN KEY(tenant_id,thread_id) REFERENCES message_threads(tenant_id,thread_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE messages (
 message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, thread_id uuid NOT NULL, sender_user_id uuid NOT NULL,
 body text NOT NULL, body_format text NOT NULL DEFAULT 'plain', created_at timestamptz DEFAULT now(), deleted_at timestamptz,
 FOREIGN KEY(tenant_id,thread_id) REFERENCES message_threads(tenant_id,thread_id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,sender_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE INDEX messages_thread ON messages(tenant_id,thread_id,created_at DESC);
CREATE TABLE student_academic_reports (
 report_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, student_id uuid NOT NULL,
 academic_year text NOT NULL, term text NOT NULL, data jsonb NOT NULL, generated_by_user_id uuid,
 generated_at timestamptz DEFAULT now(), overall_grade text, principal_comment text,
 UNIQUE(tenant_id,student_id,academic_year,term),
 FOREIGN KEY(tenant_id,student_id) REFERENCES students(tenant_id,student_id),
 FOREIGN KEY(tenant_id,generated_by_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE student_health_profiles (
 health_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, student_id uuid NOT NULL,
 blood_group text, genotype text, medical_conditions text, medications text, allergies text, notes text,
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE(tenant_id,student_id),
 FOREIGN KEY(tenant_id,student_id) REFERENCES students(tenant_id,student_id) ON DELETE CASCADE
);
CREATE TABLE student_incident_reports (
 incident_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, student_id uuid NOT NULL,
 recorded_by_user_id uuid, incident_date date NOT NULL, incident_type text NOT NULL, severity text,
 title text NOT NULL, description text, actions_taken text, follow_up text, location text, created_at timestamptz DEFAULT now(),
 FOREIGN KEY(tenant_id,student_id) REFERENCES students(tenant_id,student_id),
 FOREIGN KEY(tenant_id,recorded_by_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE school_calendar_events (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 title text NOT NULL, description text, location text, start_at timestamptz NOT NULL, end_at timestamptz NOT NULL CHECK(end_at>=start_at),
 audience_type text NOT NULL CHECK(audience_type IN ('ALL_SCHOOL','GUARDIANS_BY_YEAR','GUARDIANS_BY_YEAR_LEVEL')),
 created_by_user_id uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 UNIQUE(tenant_id,event_id), FOREIGN KEY(tenant_id,created_by_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE TABLE school_calendar_event_year_levels (
 event_id uuid NOT NULL, tenant_id uuid NOT NULL, year_level text NOT NULL, PRIMARY KEY(tenant_id,event_id,year_level),
 FOREIGN KEY(tenant_id,event_id) REFERENCES school_calendar_events(tenant_id,event_id) ON DELETE CASCADE
);
CREATE TABLE notifications (
 notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
 recipient_user_id uuid NOT NULL, recipient_role text, actor_user_id uuid, event_type text NOT NULL,
 entity_type text, entity_id uuid, student_id uuid, section_id uuid, unit_id uuid, task_id uuid, submission_id uuid,
 title text NOT NULL, body text, link_path text, is_read boolean NOT NULL DEFAULT false, read_at timestamptz,
 created_at timestamptz DEFAULT now(), payload_json jsonb NOT NULL DEFAULT '{}',
 FOREIGN KEY(tenant_id,recipient_user_id) REFERENCES users(tenant_id,user_id),
 FOREIGN KEY(tenant_id,actor_user_id) REFERENCES users(tenant_id,user_id)
);
CREATE INDEX notifications_recipient ON notifications(tenant_id,recipient_user_id,created_at DESC);
CREATE VIEW v_admin_catalog_standards_strands WITH (security_invoker=true) AS
 SELECT st.tenant_id,c.name curriculum_name,c.version curriculum_version,s.code subject_code,s.name subject_name,
 st.standard_id,st.code standard_code,st.title standard_title,st.description standard_description,
 sr.strand_id,sr.code strand_code,sr.title strand_title,sr.description strand_description
 FROM standards st JOIN subjects s ON s.tenant_id=st.tenant_id AND s.subject_id=st.subject_id
 LEFT JOIN curriculums c ON c.tenant_id=s.tenant_id AND c.curriculum_id=s.curriculum_id
 LEFT JOIN strands sr ON sr.tenant_id=st.tenant_id AND sr.standard_id=st.standard_id;

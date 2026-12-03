-- Public demonstration authentication state, separate from institutional role grants.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('SUPERADMIN','SCHOOLADMIN','SCHOOL_ADMIN','TEACHER','STUDENT','GUARDIAN','DEMO'));
CREATE TABLE demo_visitors (
 visitor_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
 issuer text NOT NULL, subject text NOT NULL,
 provider text NOT NULL CHECK(provider IN ('Google','TEST_FIXTURE')),
 created_at timestamptz NOT NULL DEFAULT now(), last_login_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(issuer,subject)
);
CREATE TABLE demo_sessions (
 session_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 visitor_id uuid NOT NULL REFERENCES demo_visitors(visitor_id) ON DELETE CASCADE,
 token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64),
 selected_role text NOT NULL CHECK(selected_role IN ('SUPERADMIN','SCHOOLADMIN','TEACHER','STUDENT','GUARDIAN')),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 CHECK(expires_at>created_at)
);
CREATE INDEX demo_sessions_visitor ON demo_sessions(visitor_id,expires_at);
-- Authentication tables deliberately bootstrap before tenant context exists.
-- HTTP access is bound to a verified issuer/subject and a hashed opaque session cookie.

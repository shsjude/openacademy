# Reconstructed PostgreSQL schema

Source: existing route SQL plus static statement preparation. This is **not a verified copy of the former database**. Six [migrations](../server/db/migrations/) define 35 domain tables plus two demonstration authentication tables, composite tenant foreign keys, uniqueness/check constraints, tenant-filtering policies, indexes, a security-invoker catalog view, timestamp maintenance, grade notifications and message-thread activity triggers.

The migration runner adds a separate `schema_migrations` metadata table. [Local table/seed counts](local-seed-counts.json) exclude that runner table. These are local fixture counts, not RDS measurements. [Live RDS counts](live-database-counts.json) are recorded separately. demo_visitors links a unique issuer/subject to one DEMO user; demo_sessions links expiring hashed cookie identifiers to a visitor and one predefined persona.

```mermaid
erDiagram
  tenants ||--o{ users : contains
  users ||--o| students : identifies
  users ||--o| guardians : identifies
  users ||--o| teachers : identifies
  students ||--o{ student_guardians : linked
  guardians ||--o{ student_guardians : cares_for
  tenants ||--o{ curriculums : owns
  curriculums ||--o{ subjects : defines
  subjects ||--o{ classes : teaches
  classes ||--o{ sections : divides
  users ||--o{ sections : teaches
  students ||--o{ enrollments : joins
  sections ||--o{ enrollments : includes
  sections ||--o{ attendance : records
  students ||--o{ attendance : attends
  sections ||--o{ section_timetables : schedules
  sections ||--o{ section_timetable_slots : schedules
  school_period_templates ||--o{ section_timetable_slots : defines
  sections ||--o{ units : plans
  school_terms ||--o{ units : contains
  subjects ||--o{ standards : defines
  standards ||--o{ strands : includes
  units ||--o{ unit_standards : targets
  units ||--o{ unit_plan_documents : documents
  units ||--o{ tasks : assigns
  tasks ||--o{ grades : assesses
  students ||--o{ grades : receives
  tasks ||--o{ task_submissions : receives
  students ||--o{ task_submissions : submits
  enrollments ||--o{ section_term_gradebook : summarizes
  students ||--o{ student_academic_reports : receives
  students ||--o| student_health_profiles : has
  students ||--o{ student_incident_reports : records
  users ||--o{ notifications : receives
  message_threads ||--o{ message_thread_participants : includes
  users ||--o{ message_thread_participants : participates
  message_threads ||--o{ messages : contains
  users ||--o{ messages : sends
  school_calendar_events ||--o{ school_calendar_event_year_levels : targets
  tenants ||--o{ files : owns
```

Tenant policies apply to domain tables. `users` and `tenants` bootstrap identity resolution before tenant context exists and therefore rely on explicit API authorization; this boundary requires deployed negative tests. Runtime database users must not own tables or have BYPASSRLS. Static statement preparation does not validate interpolated SQL, every data-dependent constraint, response shape or complete cross-portal behavior.

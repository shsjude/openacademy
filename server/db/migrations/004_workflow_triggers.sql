CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT table_name FROM information_schema.columns
 WHERE table_schema='public' AND column_name='updated_at'
 AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname='public') LOOP
  EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',t);
 END LOOP;
END $$;
CREATE FUNCTION notify_grade_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE recipient uuid;
BEGIN
 SELECT user_id INTO recipient FROM students WHERE tenant_id=NEW.tenant_id AND student_id=NEW.student_id;
 INSERT INTO notifications(tenant_id,recipient_user_id,recipient_role,event_type,entity_type,entity_id,student_id,task_id,title,body,link_path,payload_json)
 VALUES(NEW.tenant_id,recipient,'STUDENT','GRADE_UPDATED','GRADE',NEW.grade_id,NEW.student_id,NEW.task_id,
 'Assessment feedback available','Your assessment result or feedback has been updated.','/student',
 jsonb_build_object('synthetic',coalesce(current_setting('app.synthetic_fixture',true),'false')='true'));
 RETURN NEW;
END $$;
CREATE TRIGGER grade_notification AFTER INSERT OR UPDATE OF score_raw,feedback ON grades FOR EACH ROW EXECUTE FUNCTION notify_grade_change();
CREATE FUNCTION update_thread_activity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE message_threads SET last_message_at=NEW.created_at WHERE tenant_id=NEW.tenant_id AND thread_id=NEW.thread_id;
 RETURN NEW;
END $$;
CREATE TRIGGER message_activity AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION update_thread_activity();

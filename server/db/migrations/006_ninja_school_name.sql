-- Rename the existing synthetic institution in place; retain every primary key.
UPDATE tenants SET name='International School of Ninja',code='NINJA-DEMO' WHERE tenant_id='ed6d01d9-af42-0f9a-d8d9-3fada5fe265e';
SELECT set_config('app.current_tenant_id','ed6d01d9-af42-0f9a-d8d9-3fada5fe265e',true);
UPDATE curriculums SET name=replace(name,'Naiba','Ninja') WHERE name='Naiba Demonstration Curriculum';
SELECT set_config('app.current_tenant_id','2c46635b-e26a-e3f2-959f-1f6aa7ee8bc8',true);
UPDATE curriculums SET name=replace(name,'Naiba','Ninja') WHERE name='Naiba Demonstration Curriculum';
SELECT set_config('app.current_tenant_id','ed6d01d9-af42-0f9a-d8d9-3fada5fe265e',true);
UPDATE guardians SET address=replace(address,'Naiba','Ninja') WHERE tenant_id='ed6d01d9-af42-0f9a-d8d9-3fada5fe265e';
UPDATE student_academic_reports SET data=jsonb_set(data,'{school_name}','"International School of Ninja"'::jsonb) WHERE tenant_id='ed6d01d9-af42-0f9a-d8d9-3fada5fe265e' AND data ? 'school_name';
UPDATE tasks SET type=CASE WHEN title='Investigate and explain' THEN 'FORMATIVE' ELSE 'SUMMATIVE' END WHERE tenant_id='ed6d01d9-af42-0f9a-d8d9-3fada5fe265e' AND type='ASSIGNMENT';

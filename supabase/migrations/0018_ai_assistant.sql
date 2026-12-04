-- Phase A: AI Health Assistant (smart triage + pre-visit summary).
--
-- What this adds:
--   * specialties: Hindi/Odia names (name_hi, name_or) on the EXISTING table
--     (slug doubles as the AI's specialist "code", name stays as the English
--     name) + the specialties the triage needs that weren't seeded yet.
--   * ai_sessions / ai_messages: one chat per symptom check.
--   * consents: explicit, separate, withdrawable consent per purpose (DPDP).
--   * emergency_keywords: extra red-flag phrases an admin can add without a
--     backend deploy (the built-in list lives in apps/api/language-packs).
--   * ai_usage: token usage per LLM call, for cost tracking.
--   * appointments.ai_session_id + attach_ai_session() RPC.
--
-- Access model (matches the rest of the schema):
--   * patient: only their own rows.
--   * clinic staff: an AI session ONLY when it is attached to an appointment
--     at their clinic AND the patient agreed to share it (shared_at set).
--     (Doctors don't log in in V1 - clinic staff act for them.)
--   * super admin: everything (read).
--   * The backend (apps/api) uses the service-role key, which bypasses RLS;
--     all its writes are checked in code.
--
-- Safe to run more than once.

-- ------------------------------------------------------------
-- specialties: multilingual names + missing rows
-- ------------------------------------------------------------
alter table specialties add column if not exists name_hi text;
alter table specialties add column if not exists name_or text;

insert into specialties (name, slug, icon) values
  ('General Physician', 'general-physician', 'stethoscope'),
  ('Pediatrician', 'pediatrician', 'baby'),
  ('Gynecologist', 'gynecologist', 'female'),
  ('Cardiologist', 'cardiologist', 'heart'),
  ('Orthopedic', 'orthopedic', 'bone'),
  ('Dermatologist', 'dermatologist', 'skin'),
  ('ENT Specialist', 'ent-specialist', 'ear'),
  ('Ophthalmologist', 'ophthalmologist', 'eye'),
  ('Neurologist', 'neurologist', 'nerves'),
  ('Psychiatrist', 'psychiatrist', 'mind'),
  ('Gastroenterologist', 'gastroenterologist', 'stomach'),
  ('Pulmonologist', 'pulmonologist', 'lungs'),
  ('Urologist', 'urologist', 'urology'),
  ('Nephrologist', 'nephrologist', 'kidney'),
  ('Endocrinologist', 'endocrinologist', 'hormone'),
  ('Dentist', 'dentist', 'tooth')
on conflict (slug) do nothing;

update specialties s set name_hi = v.hi, name_or = v.ori
from (values
  ('general-physician', 'सामान्य चिकित्सक', 'ସାଧାରଣ ଚିକିତ୍ସକ'),
  ('pediatrician', 'बाल रोग विशेषज्ञ', 'ଶିଶୁ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('gynecologist', 'स्त्री रोग विशेषज्ञ', 'ସ୍ତ୍ରୀ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('cardiologist', 'हृदय रोग विशेषज्ञ', 'ହୃଦ୍‌ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('orthopedic', 'हड्डी रोग विशेषज्ञ', 'ହାଡ଼ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('dermatologist', 'त्वचा रोग विशेषज्ञ', 'ଚର୍ମ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('ent-specialist', 'नाक-कान-गला विशेषज्ञ', 'ନାକ-କାନ-ଗଳା ବିଶେଷଜ୍ଞ'),
  ('ophthalmologist', 'नेत्र रोग विशेषज्ञ', 'ଚକ୍ଷୁ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('neurologist', 'तंत्रिका रोग विशेषज्ञ', 'ସ୍ନାୟୁ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('psychiatrist', 'मनोरोग विशेषज्ञ', 'ମାନସିକ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('gastroenterologist', 'पेट रोग विशेषज्ञ', 'ପେଟ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('pulmonologist', 'फेफड़ा रोग विशेषज्ञ', 'ଫୁସଫୁସ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('urologist', 'मूत्र रोग विशेषज्ञ', 'ମୂତ୍ର ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('nephrologist', 'किडनी रोग विशेषज्ञ', 'କିଡ୍‌ନୀ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('endocrinologist', 'हार्मोन रोग विशेषज्ञ', 'ହରମୋନ ରୋଗ ବିଶେଷଜ୍ଞ'),
  ('dentist', 'दंत चिकित्सक', 'ଦନ୍ତ ଚିକିତ୍ସକ')
) as v(slug, hi, ori)
where s.slug = v.slug and (s.name_hi is null or s.name_or is null);

-- ------------------------------------------------------------
-- consents
-- ------------------------------------------------------------
create table if not exists consents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients (id) on delete cascade,
  purpose text not null check (purpose in ('ai_chat', 'record_share', 'abha')),
  policy_version text not null default 'v1',
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index if not exists consents_patient_purpose_idx on consents (patient_id, purpose);
-- At most one ACTIVE consent per purpose; withdrawing then re-granting adds a new row (history kept).
create unique index if not exists consents_one_active_idx on consents (patient_id, purpose) where withdrawn_at is null;

alter table consents enable row level security;

drop policy if exists consents_owner_select on consents;
create policy consents_owner_select on consents for select
  using (patient_id in (select id from patients where profile_id = auth.uid()) or is_super_admin());
drop policy if exists consents_owner_insert on consents;
create policy consents_owner_insert on consents for insert
  with check (patient_id in (select id from patients where profile_id = auth.uid()) and withdrawn_at is null);
-- Update is only used to withdraw (set withdrawn_at).
drop policy if exists consents_owner_update on consents;
create policy consents_owner_update on consents for update
  using (patient_id in (select id from patients where profile_id = auth.uid()))
  with check (patient_id in (select id from patients where profile_id = auth.uid()));

-- ------------------------------------------------------------
-- ai_sessions / ai_messages
-- ------------------------------------------------------------
create table if not exists ai_sessions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients (id) on delete cascade,
  family_member_id uuid references family_members (id) on delete set null,
  language text not null,
  status text not null default 'active' check (status in ('active', 'completed', 'emergency')),
  urgency text check (urgency in ('emergency', 'today', 'routine', 'unknown')),
  specialist text,                         -- specialties.slug
  specialist_reason text,
  red_flags jsonb not null default '[]',
  summary jsonb not null default '{}',
  turn_count integer not null default 0,
  prompt_version text not null default 'health_assistant_v1',
  shared_at timestamptz,                   -- patient agreed to share with the booked clinic
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists ai_sessions_patient_id_idx on ai_sessions (patient_id, created_at desc);
create index if not exists ai_sessions_created_at_idx on ai_sessions (created_at desc);

create table if not exists ai_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references ai_sessions (id) on delete cascade,
  role text not null check (role in ('patient', 'ai', 'system')),
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_session_id_idx on ai_messages (session_id, created_at);

alter table appointments add column if not exists ai_session_id uuid references ai_sessions (id) on delete set null;
create index if not exists appointments_ai_session_id_idx on appointments (ai_session_id);

-- Security-definer helper (same pattern as is_clinic_staff_of_patient in
-- 0006) so the ai_sessions policy can look at appointments without
-- re-entering appointments' RLS.
create or replace function can_clinic_staff_view_ai_session(target_session_id uuid)
returns boolean as $$
  select exists (
    select 1
    from ai_sessions s
    join appointments a on a.ai_session_id = s.id
    where s.id = target_session_id
      and s.shared_at is not null
      and is_clinic_staff(a.clinic_id)
  );
$$ language sql stable security definer set search_path = public;
revoke execute on function can_clinic_staff_view_ai_session(uuid) from public;
grant execute on function can_clinic_staff_view_ai_session(uuid) to authenticated;

create or replace function owns_ai_session(target_session_id uuid)
returns boolean as $$
  select exists (
    select 1 from ai_sessions s join patients p on p.id = s.patient_id
    where s.id = target_session_id and p.profile_id = auth.uid()
  );
$$ language sql stable security definer set search_path = public;
revoke execute on function owns_ai_session(uuid) from public;
grant execute on function owns_ai_session(uuid) to authenticated;

alter table ai_sessions enable row level security;
alter table ai_messages enable row level security;

-- Reads only. Sessions/messages are created and updated by the backend
-- (service role), never directly by an app.
drop policy if exists ai_sessions_select on ai_sessions;
create policy ai_sessions_select on ai_sessions for select
  using (owns_ai_session(id) or can_clinic_staff_view_ai_session(id) or is_super_admin());
-- Patient can delete their own AI data (DPDP right to erasure). Messages cascade.
drop policy if exists ai_sessions_owner_delete on ai_sessions;
create policy ai_sessions_owner_delete on ai_sessions for delete
  using (owns_ai_session(id));

drop policy if exists ai_messages_select on ai_messages;
create policy ai_messages_select on ai_messages for select
  using (owns_ai_session(session_id) or can_clinic_staff_view_ai_session(session_id) or is_super_admin());

-- ------------------------------------------------------------
-- emergency_keywords (admin-managed extras)
-- ------------------------------------------------------------
create table if not exists emergency_keywords (
  id uuid primary key default gen_random_uuid(),
  language text not null,                  -- 'or' | 'hi' | 'en' | 'hinglish' | 'any'
  phrase text not null,
  created_at timestamptz not null default now(),
  unique (language, phrase)
);
alter table emergency_keywords enable row level security;
drop policy if exists emergency_keywords_admin on emergency_keywords;
create policy emergency_keywords_admin on emergency_keywords for all
  using (is_super_admin()) with check (is_super_admin());

-- ------------------------------------------------------------
-- ai_usage (cost tracking)
-- ------------------------------------------------------------
create table if not exists ai_usage (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references ai_sessions (id) on delete set null,
  patient_id uuid references patients (id) on delete set null,
  provider text not null,
  model text not null,
  kind text not null,                      -- 'turn' | 'complete' | 'retry'
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_created_at_idx on ai_usage (created_at desc);
alter table ai_usage enable row level security;
drop policy if exists ai_usage_admin_select on ai_usage;
create policy ai_usage_admin_select on ai_usage for select using (is_super_admin());

-- ------------------------------------------------------------
-- attach_ai_session: link a finished AI session to the patient's new
-- appointment and record that the patient chose to share it.
-- ------------------------------------------------------------
create or replace function attach_ai_session(p_appointment_id uuid, p_session_id uuid, p_share boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_patient_id uuid;
begin
  select id into v_patient_id from patients where profile_id = auth.uid();
  if v_patient_id is null then
    raise exception 'Not a patient';
  end if;

  if not exists (select 1 from appointments where id = p_appointment_id and patient_id = v_patient_id) then
    raise exception 'Appointment not found';
  end if;
  if not exists (select 1 from ai_sessions where id = p_session_id and patient_id = v_patient_id) then
    raise exception 'AI session not found';
  end if;

  update appointments set ai_session_id = p_session_id where id = p_appointment_id;
  update ai_sessions
    set shared_at = case when p_share then coalesce(shared_at, now()) else null end
    where id = p_session_id;
end;
$$;
revoke execute on function attach_ai_session(uuid, uuid, boolean) from public;
grant execute on function attach_ai_session(uuid, uuid, boolean) to authenticated;

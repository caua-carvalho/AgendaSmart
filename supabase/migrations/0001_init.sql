-- ============================================================
-- AgendaSmart — Migration 0001: Schema Inicial + RLS
-- Sistema de Agendamento de Clínicas (MVP)
-- ============================================================

-- ------------------------------------------------------------------
-- Extensões e utilitários
-- ------------------------------------------------------------------
create extension if not exists "pgcrypto";   -- gen_random_uuid()
create extension if not exists "moddatetime"; -- updated_at automático

-- ------------------------------------------------------------------
-- ENUMS
-- ------------------------------------------------------------------
create type public.user_role as enum ('ADMIN', 'ATTENDANT');

create type public.appointment_status as enum (
  'PENDING',
  'CONFIRMED',
  'CANCELLED'
);

-- ------------------------------------------------------------------
-- TABELA: profiles
-- Vincula um usuário do Supabase Auth a um perfil de atendente/admin.
-- Nunca deve conter credenciais — apenas dados de identidade.
-- ------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 120),
  role        public.user_role not null default 'ATTENDANT',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.profiles is
  'Perfil de usuário do painel web (atendente/admin). Pacientes não possuem profile.';

-- ------------------------------------------------------------------
-- TABELA: professionals
-- Profissionais da clínica e sua grade de disponibilidade.
-- working_hours: JSONB no formato:
--   { "MON": [{"start":"08:00","end":"12:00"}], "TUE": [{"start":"08:00","end":"18:00"}] }
--   Chaves = 3 letras maiúsculas do dia (SUN, MON, TUE, WED, THU, FRI, SAT).
-- ------------------------------------------------------------------
create table public.professionals (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(trim(name)) between 1 and 160),
  specialty      text,
  working_hours  jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

comment on column public.professionals.working_hours is
  'Grade de trabalho semanal em JSONB. Ex: {"MON":[{"start":"08:00","end":"12:00"}]}';

-- ------------------------------------------------------------------
-- TABELA: services
-- Serviços oferecidos pela clínica. duration_minutes define o endTime.
-- ------------------------------------------------------------------
create table public.services (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(trim(name)) between 1 and 160),
  duration_minutes integer not null check (duration_minutes > 0 and duration_minutes <= 600),
  price            numeric(10, 2) not null default 0 check (price >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ------------------------------------------------------------------
-- TABELA: patients
-- Pacientes. Sem login — identificados pelo WhatsApp (phone).
-- ------------------------------------------------------------------
create table public.patients (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) between 1 and 160),
  phone       text not null unique,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ------------------------------------------------------------------
-- TABELA: appointments
-- Agendamentos. end_time = start_time + duração do serviço (garantido
-- por trigger). Regra de não-sobreposição também garantida por trigger.
-- ------------------------------------------------------------------
create table public.appointments (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients(id) on delete restrict,
  professional_id uuid not null references public.professionals(id) on delete restrict,
  service_id     uuid not null references public.services(id) on delete restrict,
  start_time     timestamptz not null,
  end_time       timestamptz not null,
  status         public.appointment_status not null default 'PENDING',
  reminder_sent  boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint appointments_end_after_start check (end_time > start_time)
);

comment on column public.appointments.end_time is
  'Calculado automaticamente: start_time + services.duration_minutes (trigger).';

-- Índices críticos para consultas de disponibilidade e lista do dia.
create index appointments_professional_start_idx
  on public.appointments (professional_id, start_time, end_time);

create index appointments_start_time_idx
  on public.appointments (start_time);

-- ------------------------------------------------------------------
-- TRIGGER: updated_at (moddatetime) em todas as tabelas
-- ------------------------------------------------------------------
create trigger handle_profiles_updated_at
  before update on public.profiles
  for each row execute procedure moddatetime(updated_at);

create trigger handle_professionals_updated_at
  before update on public.professionals
  for each row execute procedure moddatetime(updated_at);

create trigger handle_services_updated_at
  before update on public.services
  for each row execute procedure moddatetime(updated_at);

create trigger handle_patients_updated_at
  before update on public.patients
  for each row execute procedure moddatetime(updated_at);

create trigger handle_appointments_updated_at
  before update on public.appointments
  for each row execute procedure moddatetime(updated_at);

-- ------------------------------------------------------------------
-- FUNÇÃO: auto-cria o profile ao cadastrar usuário no Supabase Auth.
-- O primeiro usuário da instância vira ADMIN; os demais, ATTENDANT.
-- ------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (user_id, name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    case when (select count(*) from public.profiles) = 0
         then 'ADMIN'::public.user_role
         else 'ATTENDANT'::public.user_role
    end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ------------------------------------------------------------------
-- FUNÇÃO: calcula end_time e valida não-sobreposição (Regras 1 e 3).
-- Rodada como trigger BEFORE INSERT OR UPDATE.
-- ------------------------------------------------------------------
create or replace function public.validate_appointment()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_duration integer;
  v_conflict uuid;
begin
  -- Regra 3: end_time = start_time + duração do serviço
  select duration_minutes into v_duration
  from public.services
  where id = new.service_id;

  if v_duration is null then
    raise exception 'Serviço inexistente: %', new.service_id;
  end if;

  new.end_time := new.start_time + make_interval(mins => v_duration);

  -- Regra 1: sem sobreposição para o mesmo profissional
  -- Apenas agendamentos ativos (PENDING/CONFIRMED) bloqueiam a agenda.
  select a.id into v_conflict
  from public.appointments a
  where a.professional_id = new.professional_id
    and a.status in ('PENDING', 'CONFIRMED')
    and a.id <> coalesce(new.id, uuid_nil())
    and a.start_time < new.end_time
    and a.end_time   > new.start_time
  limit 1;

  if v_conflict is not null then
    raise exception 'Conflito de horário: o profissional já possui agendamento neste intervalo.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger validate_appointment_before_insert
  before insert on public.appointments
  for each row execute procedure public.validate_appointment();

create trigger validate_appointment_before_update
  before update on public.appointments
  for each row execute procedure public.validate_appointment();

-- ------------------------------------------------------------------
-- RLS (Row Level Security)
-- ============================================================
-- Princípio: o painel web só é acessível a usuários AUTENTICADOS.
-- Pacientes não possuem usuário e nunca passam por RLS (WhatsApp usa
-- a chave `service_role` no backend, que bypassa RLS por design).
-- ------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.professionals   enable row level security;
alter table public.services        enable row level security;
alter table public.patients        enable row level security;
alter table public.appointments    enable row level security;

-- profiles: cada usuário vê o próprio perfil; admins veem todos.
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.role = 'ADMIN'
    )
  );

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = user_id);

-- professionals: leitura p/ autenticados; escrita p/ ADMIN.
create policy "professionals_read_auth"
  on public.professionals for select
  using (auth.role() = 'authenticated');

create policy "professionals_admin_write"
  on public.professionals for insert
  with check (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role = 'ADMIN')
  );

create policy "professionals_admin_update"
  on public.professionals for update
  using (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role = 'ADMIN')
  );

create policy "professionals_admin_delete"
  on public.professionals for delete
  using (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role = 'ADMIN')
  );

-- services: leitura p/ autenticados; escrita p/ ADMIN.
create policy "services_read_auth"
  on public.services for select
  using (auth.role() = 'authenticated');

create policy "services_admin_write"
  on public.services for all
  using (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role = 'ADMIN')
  )
  with check (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role = 'ADMIN')
  );

-- patients: atendente/admin podem ler e criar; escrita de telefones
-- também pode vir do backend (service_role), fora do escopo RLS.
create policy "patients_staff_read"
  on public.patients for select
  using (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role in ('ADMIN', 'ATTENDANT'))
  );

create policy "patients_staff_insert"
  on public.patients for insert
  with check (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role in ('ADMIN', 'ATTENDANT'))
  );

create policy "patients_staff_update"
  on public.patients for update
  using (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role in ('ADMIN', 'ATTENDANT'))
  );

-- appointments: atendente/admin gerenciam (CRUD completo no MVP).
create policy "appointments_staff_all"
  on public.appointments for all
  using (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role in ('ADMIN', 'ATTENDANT'))
  )
  with check (
    exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.role in ('ADMIN', 'ATTENDANT'))
  );

-- ------------------------------------------------------------------
-- NOTA: grants
-- O backend (Next.js Server Actions + WhatsApp service_role) acessa
-- via service_role, que ignora RLS. Se o app usar apenas anon.key
-- + RLS, conceda SELECT/INSERT/UPDATE/DELETE a `authenticated`.
-- ------------------------------------------------------------------

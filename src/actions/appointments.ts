/**
 * Server Actions para Agendamentos.
 * Regras aplicadas:
 * 1. Sem conflito de horário (validado no banco via trigger + verificação prévia aqui)
 * 2. Respeita working_hours (checkAvailability)
 * 3. end_time calculado automaticamente (trigger no banco)
 * 4. Validação de entrada com Zod
 */
'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { generateAvailableSlots, validateSlot } from '@/lib/utils/working-hours';
import { z } from 'zod';
import { format, startOfDay, endOfDay, addDays } from 'date-fns';
import { AppointmentStatus, CreateAppointmentInput, UpdateAppointmentInput, AppointmentWithRelations, DailyAppointmentItem } from '@/types/database';

// --- Schemas Zod ---
const createAppointmentSchema = z.object({
  patient_name: z.string().min(1).max(160),
  patient_phone: z.string().min(8).max(20),
  professional_id: z.string().uuid(),
  service_id: z.string().uuid(),
  start_time: z.string().datetime({ offset: true }),
});

const updateAppointmentSchema = z.object({
  id: z.string().uuid(),
  professional_id: z.string().uuid().optional(),
  service_id: z.string().uuid().optional(),
  start_time: z.string().datetime({ offset: true }).optional(),
  status: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED']).optional(),
});

// --- Helpers ---

async function getOrCreatePatient(supabase: ReturnType<typeof createAdminClient>, name: string, phone: string) {
  // Normaliza telefone: apenas dígitos
  const normalizedPhone = phone.replace(/\D/g, '');

  const { data: existing } = await supabase
    .from('patients')
    .select('id')
    .eq('phone', normalizedPhone)
    .single();

  if (existing) return existing.id;

  const { data: created, error } = await supabase
    .from('patients')
    .insert({ name, phone: normalizedPhone })
    .select('id')
    .single();

  if (error) throw new Error(`Erro ao criar paciente: ${error.message}`);
  return created.id;
}

async function fetchProfessionalWithWH(supabase: ReturnType<typeof createAdminClient>, professionalId: string) {
  const { data, error } = await supabase
    .from('professionals')
    .select('id, name, working_hours')
    .eq('id', professionalId)
    .single();

  if (error || !data) throw new Error('Profissional não encontrado');
  return data;
}

async function fetchService(supabase: ReturnType<typeof createAdminClient>, serviceId: string) {
  const { data, error } = await supabase
    .from('services')
    .select('id, duration_minutes')
    .eq('id', serviceId)
    .single();

  if (error || !data) throw new Error('Serviço não encontrado');
  return data;
}

async function fetchExistingAppointments(supabase: ReturnType<typeof createAdminClient>, professionalId: string, date: Date) {
  const dayStart = startOfDay(date).toISOString();
  const dayEnd = endOfDay(date).toISOString();

  const { data, error } = await supabase
    .from('appointments')
    .select('start_time, end_time')
    .eq('professional_id', professionalId)
    .in('status', ['PENDING', 'CONFIRMED'])
    .gte('start_time', dayStart)
    .lt('start_time', dayEnd);

  if (error) throw new Error(`Erro ao buscar agendamentos: ${error.message}`);
  return data ?? [];
}

// --- Server Actions ---

/**
 * Cria um novo agendamento.
 * Usado pelo painel web (atendente) e pelo webhook do WhatsApp.
 */
export async function createAppointment(input: CreateAppointmentInput) {
  const validated = createAppointmentSchema.parse(input);

  const supabase = createAdminClient(); // Bypass RLS - operação de backend

  // Buscar profissional, serviço e agendamentos existentes
  const [professional, service, existingAppointments] = await Promise.all([
    fetchProfessionalWithWH(supabase, validated.professional_id),
    fetchService(supabase, validated.service_id),
    fetchExistingAppointments(supabase, validated.professional_id, new Date(validated.start_time)),
  ]);

  // Validar slot
  const startTime = new Date(validated.start_time);
  const validation = validateSlot(
    professional.working_hours,
    startTime,
    startTime,
    service.duration_minutes,
    existingAppointments
  );

  if (!validation.valid) {
    throw new Error(validation.reason);
  }

  // Criar/obter paciente
  const patientId = await getOrCreatePatient(supabase, validated.patient_name, validated.patient_phone);

  // Inserir agendamento (end_time calculado pelo trigger no banco)
  const { data, error } = await supabase
    .from('appointments')
    .insert({
      patient_id: patientId,
      professional_id: validated.professional_id,
      service_id: validated.service_id,
      start_time: validated.start_time,
      status: 'CONFIRMED', // Criação via painel/webhook já confirma
    })
    .select('*, patient:patients(*), professional:professionals(*), service:services(*)')
    .single();

  if (error) {
    // Tratar erro de conflito do trigger (P0001)
    if (error.code === 'P0001' || error.message.includes('Conflito de horário')) {
      throw new Error('Conflito de horário: o profissional já possui agendamento neste intervalo.');
    }
    throw new Error(`Erro ao criar agendamento: ${error.message}`);
  }

  return data as AppointmentWithRelations;
}

/**
 * Atualiza um agendamento existente.
 * Se mudar professional_id, service_id ou start_time, revalida disponibilidade.
 */
export async function updateAppointment(input: UpdateAppointmentInput) {
  const validated = updateAppointmentSchema.parse(input);

  const supabase = createAdminClient();

  // Buscar agendamento atual
  const { data: current, error: fetchError } = await supabase
    .from('appointments')
    .select('*')
    .eq('id', validated.id)
    .single();

  if (fetchError || !current) throw new Error('Agendamento não encontrado');

  // Determinar novos valores
  const newProfessionalId = validated.professional_id ?? current.professional_id;
  const newServiceId = validated.service_id ?? current.service_id;
  const newStartTime = validated.start_time ? new Date(validated.start_time) : new Date(current.start_time);

  // Buscar profissional, serviço e agendamentos existentes (excluindo o próprio)
  const [professional, service, existingAppointments] = await Promise.all([
    fetchProfessionalWithWH(supabase, newProfessionalId),
    fetchService(supabase, newServiceId),
    fetchExistingAppointments(supabase, newProfessionalId, newStartTime),
  ]);

  // Filtrar o próprio agendamento dos existentes
  const otherAppointments = existingAppointments.filter(a => a.start_time !== current.start_time);

  // Validar slot se houver mudança de profissional, serviço ou horário
  if (validated.professional_id || validated.service_id || validated.start_time) {
    const validation = validateSlot(
      professional.working_hours,
      newStartTime,
      newStartTime,
      service.duration_minutes,
      otherAppointments
    );

    if (!validation.valid) {
      throw new Error(validation.reason);
    }
  }

  // Atualizar
  const { data, error } = await supabase
    .from('appointments')
    .update({
      professional_id: newProfessionalId,
      service_id: newServiceId,
      start_time: validated.start_time ?? current.start_time,
      status: validated.status ?? current.status,
    })
    .eq('id', validated.id)
    .select('*, patient:patients(*), professional:professionals(*), service:services(*)')
    .single();

  if (error) {
    if (error.code === 'P0001' || error.message.includes('Conflito de horário')) {
      throw new Error('Conflito de horário: o profissional já possui agendamento neste intervalo.');
    }
    throw new Error(`Erro ao atualizar agendamento: ${error.message}`);
  }

  return data as AppointmentWithRelations;
}

/**
 * Cancela um agendamento (muda status para CANCELLED).
 */
export async function cancelAppointment(appointmentId: string) {
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from('appointments')
    .update({ status: 'CANCELLED' })
    .eq('id', appointmentId)
    .select('*, patient:patients(*), professional:professionals(*), service:services(*)')
    .single();

  if (error) throw new Error(`Erro ao cancelar agendamento: ${error.message}`);
  return data as AppointmentWithRelations;
}

/**
 * Busca agendamentos do dia para o Dashboard.
 * Retorna dados já unidos (patient, professional, service).
 */
export async function getDailyAppointments(date?: string): Promise<DailyAppointmentItem[]> {
  const targetDate = date ? new Date(date) : new Date();
  const dayStart = startOfDay(targetDate).toISOString();
  const dayEnd = endOfDay(targetDate).toISOString();

  const supabase = await createClient(); // Usa cookies da sessão - respeita RLS

  const { data, error } = await supabase
    .from('appointments')
    .select(`
      id,
      start_time,
      end_time,
      status,
      reminder_sent,
      patient:patients(id, name, phone),
      professional:professionals(id, name, specialty),
      service:services(id, name, duration_minutes, price)
    `)
    .gte('start_time', dayStart)
    .lt('start_time', dayEnd)
    .order('start_time', { ascending: true });

  if (error) throw new Error(`Erro ao buscar agendamentos do dia: ${error.message}`);

  return (data ?? []).map((a) => ({
    id: a.id,
    patient_name: a.patient[0]?.name ?? '',
    patient_phone: a.patient[0]?.phone ?? '',
    professional_id: a.professional[0]?.id ?? '',
    professional_name: a.professional[0]?.name ?? '',
    professional_specialty: a.professional[0]?.specialty ?? '',
    service_id: a.service[0]?.id ?? '',
    service_name: a.service[0]?.name ?? '',
    service_duration: a.service[0]?.duration_minutes ?? 0,
    service_price: a.service[0]?.price ?? 0,
    start_time: a.start_time,
    end_time: a.end_time,
    status: a.status,
    reminder_sent: a.reminder_sent,
  }));
}

/**
 * Verifica disponibilidade para um profissional em uma data.
 * Usado pela API /api/availability e pelo fluxo de IA do WhatsApp.
 */
export async function checkAvailability(
  professionalId: string,
  date: string, // YYYY-MM-DD
  serviceId: string
) {
  const supabase = createAdminClient();

  const [professional, service] = await Promise.all([
    fetchProfessionalWithWH(supabase, professionalId),
    fetchService(supabase, serviceId),
  ]);

  const targetDate = new Date(date + 'T00:00:00');
  const existingAppointments = await fetchExistingAppointments(supabase, professionalId, targetDate);

  const slots = generateAvailableSlots(
    professional.working_hours,
    targetDate,
    service.duration_minutes,
    existingAppointments
  );

  return {
    date,
    slots: slots.map((s) => ({
      start: s.toISOString(),
      end: new Date(s.getTime() + service.duration_minutes * 60000).toISOString(),
      professional_id: professional.id,
      professional_name: professional.name,
    })),
  };
}

/**
 * Busca agendamentos dos próximos N dias para o lembrete 24h.
 * Filtra: status CONFIRMED, reminder_sent = false, start_time entre 24h e 25h à frente.
 */
export async function getAppointmentsForReminder(): Promise<AppointmentWithRelations[]> {
  const now = new Date();
  const windowStart = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24h
  const windowEnd = new Date(now.getTime() + 25 * 60 * 60 * 1000);   // 25h

  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from('appointments')
    .select('*, patient:patients(*), professional:professionals(*), service:services(*)')
    .eq('status', 'CONFIRMED')
    .eq('reminder_sent', false)
    .gte('start_time', windowStart.toISOString())
    .lt('start_time', windowEnd.toISOString())
    .order('start_time', { ascending: true });

  if (error) throw new Error(`Erro ao buscar agendamentos para lembrete: ${error.message}`);
  return (data ?? []) as AppointmentWithRelations[];
}

/**
 * Marca agendamentos como reminder_sent = true.
 */
export async function markRemindersSent(appointmentIds: string[]) {
  if (appointmentIds.length === 0) return;

  const supabase = createAdminClient();

  const { error } = await supabase
    .from('appointments')
    .update({ reminder_sent: true })
    .in('id', appointmentIds);

  if (error) throw new Error(`Erro ao marcar lembretes: ${error.message}`);
}
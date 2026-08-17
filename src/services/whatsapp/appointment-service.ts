/**
 * Serviço de agendamento para uso pelo WhatsApp (server-side, service_role).
 * Chama as mesmas Server Actions mas via chamada direta (não HTTP).
 * Usa admin client para bypass RLS — apenas backend confiável.
 */
import { createAdminClient } from '@/lib/supabase/admin';
import { generateAvailableSlots, validateSlot } from '@/lib/utils/working-hours';
import { format, startOfDay, endOfDay, addMinutes } from 'date-fns';
import { DailyAppointmentItem, AppointmentWithRelations } from '@/types/database';

interface AvailabilityResult {
  date: string;
  slots: {
    start: string;
    end: string;
    professional_id: string;
    professional_name: string;
  }[];
}

/**
 * Consulta disponibilidade (mesma lógica da API /api/availability).
 */
export async function getAvailability(
  professionalId: string | null,
  date: string, // YYYY-MM-DD
  serviceId: string
): Promise<AvailabilityResult | null> {
  const supabase = createAdminClient();

  try {
    // Se não informou profissional, buscar qualquer um com disponibilidade
    let professionalQuery = supabase.from('professionals').select('id, name, working_hours');
    if (professionalId) {
      professionalQuery = professionalQuery.eq('id', professionalId);
    }

    const { data: professionals, error: profError } = await professionalQuery;

    if (profError || !professionals?.length) {
      console.error('[getAvailability] Profissional não encontrado', profError);
      return null;
    }

    const { data: service, error: svcError } = await supabase
      .from('services')
      .select('id, duration_minutes')
      .eq('id', serviceId)
      .single();

    if (svcError || !service) {
      console.error('[getAvailability] Serviço não encontrado', svcError);
      return null;
    }

    const targetDate = new Date(date + 'T00:00:00');
    const dayStart = startOfDay(targetDate).toISOString();
    const dayEnd = endOfDay(targetDate).toISOString();

    // Buscar agendamentos existentes de todos os profissionais consultados
    const profIds = professionals.map((p) => p.id);

    const { data: existingAppointments, error: aptError } = await supabase
      .from('appointments')
      .select('start_time, end_time, professional_id')
      .in('professional_id', profIds)
      .in('status', ['PENDING', 'CONFIRMED'])
      .gte('start_time', dayStart)
      .lt('start_time', dayEnd);

    if (aptError) {
      console.error('[getAvailability] Erro ao buscar agendamentos', aptError);
      return null;
    }

    // Para cada profissional, gerar slots
    const allSlots: AvailabilityResult['slots'] = [];

    for (const prof of professionals) {
      const profAppointments = (existingAppointments || []).filter((a) => a.professional_id === prof.id);
      const slots = generateAvailableSlots(
        prof.working_hours,
        targetDate,
        service.duration_minutes,
        profAppointments
      );

      for (const s of slots) {
        allSlots.push({
          start: s.toISOString(),
          end: addMinutes(s, service.duration_minutes).toISOString(),
          professional_id: prof.id,
          professional_name: prof.name,
        });
      }
    }

    // Ordenar por horário
    allSlots.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

    return { date, slots: allSlots };
  } catch (error) {
    console.error('[getAvailability] Erro inesperado', error);
    return null;
  }
}

/**
 * Cria agendamento a partir do fluxo IA/WhatsApp.
 */
export async function createAppointmentFromIA(input: {
  patient_name: string;
  patient_phone: string;
  professional_id: string;
  service_id: string;
  start_time: string;
}): Promise<{ success: boolean; error?: string; appointment?: AppointmentWithRelations }> {
  const supabase = createAdminClient();

  try {
    // 1. Buscar profissional e serviço
    const [{ data: professional, error: profError }, { data: service, error: svcError }] = await Promise.all([
      supabase.from('professionals').select('id, name, working_hours').eq('id', input.professional_id).single(),
      supabase.from('services').select('id, duration_minutes').eq('id', input.service_id).single(),
    ]);

    if (profError || !professional) return { success: false, error: 'Profissional não encontrado' };
    if (svcError || !service) return { success: false, error: 'Serviço não encontrado' };

    // 2. Buscar agendamentos existentes do dia
    const targetDate = new Date(input.start_time);
    const dayStart = startOfDay(targetDate).toISOString();
    const dayEnd = endOfDay(targetDate).toISOString();

    const { data: existingAppointments } = await supabase
      .from('appointments')
      .select('start_time, end_time')
      .eq('professional_id', input.professional_id)
      .in('status', ['PENDING', 'CONFIRMED'])
      .gte('start_time', dayStart)
      .lt('start_time', dayEnd);

    // 3. Validar slot
    const startTime = new Date(input.start_time);
    const validation = validateSlot(
      professional.working_hours,
      startTime,
      startTime,
      service.duration_minutes,
      existingAppointments || []
    );

    if (!validation.valid) {
      return { success: false, error: validation.reason || 'Horário inválido' };
    }

    // 4. Criar/obter paciente (normalizar telefone)
    const normalizedPhone = input.patient_phone.replace(/\D/g, '');
    let patientId: string;

    const { data: existingPatient } = await supabase
      .from('patients')
      .select('id')
      .eq('phone', normalizedPhone)
      .single();

    if (existingPatient) {
      patientId = existingPatient.id;
    } else {
      const { data: newPatient, error: patError } = await supabase
        .from('patients')
        .insert({ name: input.patient_name, phone: normalizedPhone })
        .select('id')
        .single();

      if (patError || !newPatient) return { success: false, error: 'Erro ao criar paciente' };
      patientId = newPatient.id;
    }

    // 5. Inserir agendamento (end_time calculado pelo trigger)
    const { data: appointment, error: aptError } = await supabase
      .from('appointments')
      .insert({
        patient_id: patientId,
        professional_id: input.professional_id,
        service_id: input.service_id,
        start_time: input.start_time,
        status: 'CONFIRMED',
      })
      .select('*, patient:patients(*), professional:professionals(*), service:services(*)')
      .single();

    if (aptError) {
      if (aptError.code === 'P0001' || aptError.message.includes('Conflito de horário')) {
        return { success: false, error: 'Conflito de horário: o profissional já possui agendamento neste intervalo.' };
      }
      console.error('[createAppointmentFromIA]', aptError);
      return { success: false, error: `Erro ao criar agendamento: ${aptError.message}` };
    }

    return { success: true, appointment: appointment as AppointmentWithRelations };
  } catch (error) {
    console.error('[createAppointmentFromIA] Erro inesperado', error);
    return { success: false, error: 'Erro interno do servidor' };
  }
}

/**
 * Busca agendamentos de um paciente pelo telefone.
 */
export async function getPatientAppointments(
  phone: string,
  date?: string
): Promise<DailyAppointmentItem[]> {
  const supabase = createAdminClient();
  const normalizedPhone = phone.replace(/\D/g, '');

  // Buscar patient_id
  const { data: patient } = await supabase
    .from('patients')
    .select('id')
    .eq('phone', normalizedPhone)
    .single();

  if (!patient) return [];

  let query = supabase
    .from('appointments')
    .select(`
      id, start_time, end_time, status, reminder_sent,
      patient:patients(id, name, phone),
      professional:professionals(id, name, specialty),
      service:services(id, name, duration_minutes, price)
    `)
    .eq('patient_id', patient.id)
    .in('status', ['PENDING', 'CONFIRMED'])
    .order('start_time', { ascending: true });

  if (date) {
    const dayStart = startOfDay(new Date(date + 'T00:00:00')).toISOString();
    const dayEnd = endOfDay(new Date(date + 'T00:00:00')).toISOString();
    query = query.gte('start_time', dayStart).lt('start_time', dayEnd);
  }

  const { data, error } = await query;

  if (error) {
    console.error('[getPatientAppointments]', error);
    return [];
  }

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
 * Cancela agendamento pelo ID.
 */
export async function cancelAppointmentById(
  appointmentId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createAdminClient();

  const { error } = await supabase
    .from('appointments')
    .update({ status: 'CANCELLED' })
    .eq('id', appointmentId);

  if (error) {
    console.error('[cancelAppointmentById]', error);
    return { success: false, error: error.message };
  }

  return { success: true };
}
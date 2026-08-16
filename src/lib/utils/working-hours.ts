/**
 * Utilitários para manipulação de working_hours (JSONB) e cálculo de slots.
 * Não depende de Supabase — funções puras para testabilidade.
 */
import { WorkingHours } from '@/types/database';
import { startOfDay, endOfDay, addMinutes, format, getDay } from 'date-fns';

const DAY_MAP: Record<number, keyof WorkingHours> = {
  0: 'SUN', 1: 'MON', 2: 'TUE', 3: 'WED', 4: 'THU', 5: 'FRI', 6: 'SAT',
};

/**
 * Converte "HH:mm" para minutos desde meia-noite.
 */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Converte minutos desde meia-noite para "HH:mm".
 */
export function minutesToTime(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

/**
 * Retorna a chave do dia da semana (SUN..SAT) para uma data.
 */
export function getDayKey(date: Date): keyof WorkingHours {
  return DAY_MAP[getDay(date)];
}

/**
 * Verifica se um intervalo [start, end) está contido em qualquer faixa do working_hours do dia.
 */
export function isWithinWorkingHours(
  wh: WorkingHours,
  date: Date,
  start: Date,
  end: Date
): boolean {
  const dayKey = getDayKey(date);
  const ranges = wh[dayKey];
  if (!ranges || ranges.length === 0) return false;

  const startMins = timeToMinutes(format(start, 'HH:mm'));
  const endMins = timeToMinutes(format(end, 'HH:mm'));

  return ranges.some((r) => {
    const rStart = timeToMinutes(r.start);
    const rEnd = timeToMinutes(r.end);
    return startMins >= rStart && endMins <= rEnd;
  });
}

/**
 * Gera todos os slots possíveis (início de consulta) para um profissional
 * em uma data, respeitando working_hours e duração do serviço.
 * Slot = horário de início. O fim é start + duration.
 */
export function generateAvailableSlots(
  wh: WorkingHours,
  date: Date,
  durationMinutes: number,
  existingAppointments: { start_time: string; end_time: string }[]
): Date[] {
  const dayKey = getDayKey(date);
  const ranges = wh[dayKey];
  if (!ranges || ranges.length === 0) return [];

  const slots: Date[] = [];
  const dayStart = startOfDay(date);
  const dayEnd = endOfDay(date);

  // Converter agendamentos existentes para intervalos de minutos do dia
  const busyIntervals = existingAppointments.map((a) => ({
    start: timeToMinutes(format(new Date(a.start_time), 'HH:mm')),
    end: timeToMinutes(format(new Date(a.end_time), 'HH:mm')),
  }));

  for (const range of ranges) {
    const rangeStartMins = timeToMinutes(range.start);
    const rangeEndMins = timeToMinutes(range.end);

    // Iterar de 15 em 15 minutos (granularidade padrão de agendamento)
    for (let m = rangeStartMins; m + durationMinutes <= rangeEndMins; m += 15) {
      const slotStart = addMinutes(dayStart, m);
      const slotEnd = addMinutes(slotStart, durationMinutes);

      // Verificar conflito com agendamentos existentes
      const hasConflict = busyIntervals.some(
        (b) => m < b.end && m + durationMinutes > b.start
      );

      if (!hasConflict && slotEnd <= dayEnd) {
        slots.push(slotStart);
      }
    }
  }

  return slots;
}

/**
 * Valida se um horário específico (startTime) é válido para agendamento:
 * - Está dentro do working_hours
 * - Não conflita com agendamentos existentes
 * - O professional existe (verificado pelo caller)
 */
export function validateSlot(
  wh: WorkingHours,
  date: Date,
  startTime: Date,
  durationMinutes: number,
  existingAppointments: { start_time: string; end_time: string }[]
): { valid: boolean; reason?: string } {
  const endTime = addMinutes(startTime, durationMinutes);

  if (!isWithinWorkingHours(wh, date, startTime, endTime)) {
    return { valid: false, reason: 'Fora do horário de trabalho do profissional' };
  }

  const startMins = timeToMinutes(format(startTime, 'HH:mm'));
  const endMins = timeToMinutes(format(endTime, 'HH:mm'));

  const conflict = existingAppointments.some((a) => {
    const aStart = timeToMinutes(format(new Date(a.start_time), 'HH:mm'));
    const aEnd = timeToMinutes(format(new Date(a.end_time), 'HH:mm'));
    return startMins < aEnd && endMins > aStart;
  });

  if (conflict) {
    return { valid: false, reason: 'Conflito com agendamento existente' };
  }

  return { valid: true };
}
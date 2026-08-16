/**
 * Cron Job: Envio de lembrete 24h antes da consulta.
 * Deve ser executado periodicamente (ex: a cada 15 min via Vercel Cron,
 * node-cron, ou scheduler externo).
 *
 * Regra de negócio: buscar agendamentos CONFIRMED com reminder_sent=false
 * e start_time entre (now + 24h) e (now + 25h).
 */
import { createAdminClient } from '@/lib/supabase/admin';
import { sendTextMessage } from './baileys';
import { logger } from './logger';
import { format, addMinutes } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface ReminderAppointment {
  id: string;
  start_time: string;
  patient: { name: string; phone: string };
  professional: { name: string };
  service: { name: string };
}

/**
 * Executa o job de lembrete.
 * Retorna quantidade de lembretes enviados.
 */
export async function runReminderJob(): Promise<number> {
  const supabase = createAdminClient();

  const now = new Date();
  const windowStart = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24h
  const windowEnd = new Date(now.getTime() + 25 * 60 * 60 * 1000);   // 25h (janela de 1h)

  logger.info({ windowStart: windowStart.toISOString(), windowEnd: windowEnd.toISOString() },
    'Iniciando job de lembrete 24h');

  // 1. Buscar agendamentos na janela
  const { data: appointments, error } = await supabase
    .from('appointments')
    .select(`
      id,
      start_time,
      patient:patients(id, name, phone),
      professional:professionals(id, name),
      service:services(id, name)
    `)
    .eq('status', 'CONFIRMED')
    .eq('reminder_sent', false)
    .gte('start_time', windowStart.toISOString())
    .lt('start_time', windowEnd.toISOString());

  if (error) {
    logger.error({ error }, 'Erro ao buscar agendamentos para lembrete');
    return 0;
  }

  if (!appointments || appointments.length === 0) {
    logger.info('Nenhum lembrete para enviar');
    return 0;
  }

  logger.info({ count: appointments.length }, 'Agendamentos para lembrete');

  // 2. Enviar lembrete para cada um
  let sent = 0;
  const toMark: string[] = [];

  for (const apt of appointments as ReminderAppointment[]) {
    const remoteJid = `${apt.patient.phone}@s.whatsapp.net`;
    const dateStr = format(new Date(apt.start_time), "dd 'de' MMMM 'de' yyyy", { locale: ptBR });
    const timeStr = format(new Date(apt.start_time), 'HH:mm', { locale: ptBR });

    const message =
      `🔔 *Lembrete de Consulta*\n\n` +
      `Olá, ${apt.patient.name}!\n\n` +
      `Você tem uma consulta agendada para *amanhã*:\n\n` +
      `📅 *Data:* ${dateStr}\n` +
      `⏰ *Horário:* ${timeStr}\n` +
      `👨‍⚕️ *Profissional:* ${apt.professional.name}\n` +
      `🏥 *Serviço:* ${apt.service.name}\n\n` +
      `Por favor, chegue com 15 minutos de antecedência.\n` +
      `Se precisar cancelar ou reagendar, responda esta mensagem.`;

    const success = await sendTextMessage(remoteJid, message);

    if (success) {
      toMark.push(apt.id);
      sent++;
      logger.info({ appointmentId: apt.id, phone: apt.patient.phone }, 'Lembrete enviado');
    } else {
      logger.warn({ appointmentId: apt.id, phone: apt.patient.phone }, 'Falha ao enviar lembrete');
    }

    // Rate limiting: pequeno delay entre envios
    await new Promise((r) => setTimeout(r, 200));
  }

  // 3. Marcar como enviados (bulk update)
  if (toMark.length > 0) {
    const { error: updateError } = await supabase
      .from('appointments')
      .update({ reminder_sent: true })
      .in('id', toMark);

    if (updateError) {
      logger.error({ error: updateError }, 'Erro ao marcar lembretes como enviados');
    } else {
      logger.info({ marked: toMark.length }, 'Lembretes marcados como enviados');
    }
  }

  return sent;
}

/**
 * Handler para Vercel Cron (GET /api/cron/reminders).
 * Protegido por CRON_SECRET.
 */
export async function reminderCronHandler(request: Request): Promise<Response> {
  // Verificar segredo do cron (Vercel envia no header Authorization)
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return new Response('Não autorizado', { status: 401 });
  }

  try {
    const sent = await runReminderJob();
    return Response.json({ success: true, remindersSent: sent });
  } catch (error) {
    logger.error({ error }, 'Erro no cron de lembrete');
    return Response.json({ success: false, error: 'Erro interno' }, { status: 500 });
  }
}
/**
 * Handler de mensagens do WhatsApp.
 * Recebe mensagem, classifica intenção (via IA), consulta disponibilidade
 * e cria agendamento. A IA NÃO inventa horários — usa /api/availability.
 */
import { WASocket, proto } from '@whiskeysockets/baileys';
import { classifyIntent, extractEntities } from './intent-parser';
import { getAvailability, createAppointmentFromIA } from './appointment-service';
import { sendTextMessage } from './baileys';
import { logger } from './logger';

/**
 * Processa uma mensagem recebida.
 */
export async function handleIncomingMessage(
  sock: WASocket,
  msg: proto.IWebMessageInfo
): Promise<void> {
  const remoteJid = msg.key.remoteJid!;
  const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text || '';

  if (!text.trim()) return; // Ignorar mensagens vazias (mídia, etc.)

  logger.info({ remoteJid, text }, 'Mensagem recebida');

  // 1. Classificar intenção
  const intent = await classifyIntent(text);

  // 2. Extrair entidades (data, serviço, nome, etc.)
  const entities = await extractEntities(text, remoteJid);

  switch (intent.type) {
    case 'AGENDAR':
      await handleSchedulingIntent(sock, remoteJid, text, entities);
      break;

    case 'CANCELAR':
      await handleCancelIntent(sock, remoteJid, entities);
      break;

    case 'CONSULTAR':
      await handleQueryIntent(sock, remoteJid, entities);
      break;

    case 'SAUDACAO':
      await sendTextMessage(remoteJid,
        'Olá! Sou o assistente virtual da clínica. 🏥\n\n' +
        'Posso ajudar você a agendar uma consulta. Me diga:\n' +
        '• Qual serviço você precisa?\n' +
        '• Qual dia e horário prefere?\n\n' +
        'Exemplo: "Quero agendar uma consulta de cardiologia para amanhã às 14h"'
      );
      break;

    default:
      await sendTextMessage(remoteJid,
        'Desculpe, não entendi. Posso ajudar com:\n' +
        '📅 Agendar consulta\n' +
        '❌ Cancelar agendamento\n' +
        '🔍 Consultar horários disponíveis'
      );
  }
}

/**
 * Trata intenção de agendamento.
 */
async function handleSchedulingIntent(
  sock: WASocket,
  remoteJid: string,
  text: string,
  entities: any
): Promise<void> {
  // Validar dados mínimos
  if (!entities.service_id) {
    await sendTextMessage(remoteJid,
      'Para agendar, preciso saber qual serviço você deseja. ' +
      'Posso verificar nossa lista de serviços disponíveis se quiser. 📋'
    );
    return;
  }

  if (!entities.date) {
    await sendTextMessage(remoteJid,
      'Qual dia você prefere para a consulta? (ex: amanhã, sexta-feira, 20/08)'
    );
    return;
  }

  // 3. Consultar disponibilidade via API (IA nunca inventa horários)
  const availability = await getAvailability(entities.professional_id, entities.date, entities.service_id);

  if (!availability || availability.slots.length === 0) {
    // 4. Sugerir outras datas (Regra 4: IA não inventa)
    const alternativeDates = await getAlternativeDates(entities);
    const suggestionText = alternativeDates.length > 0
      ? `\n\nOutras datas disponíveis:\n${alternativeDates.map(d => `• ${formatDateBR(d)}`).join('\n')}`
      : '';

    await sendTextMessage(remoteJid,
      `Não há horários disponíveis para ${formatDateBR(entities.date)} neste serviço.` +
      suggestionText
    );
    return;
  }

  // 5. Se horário específico foi pedido, validar se está disponível
  if (entities.time_preference) {
    const exactSlot = availability.slots.find((s) =>
      formatTimeBR(s.start) === entities.time_preference
    );

    if (!exactSlot) {
      // Sugerir slots próximos
      const nearby = availability.slots.slice(0, 5)
        .map((s) => formatTimeBR(s.start))
        .join(', ');
      await sendTextMessage(remoteJid,
        `O horário ${entities.time_preference} não está disponível. ` +
        `Horários livres mais próximos: ${nearby}`
      );
      return;
    }

    // 6. Criar agendamento
    const result = await createAppointmentFromIA({
      patient_name: entities.patient_name || 'Paciente WhatsApp', // Fallback — não inventar
      patient_phone: remoteJid.replace('@s.whatsapp.net', ''),
      professional_id: entities.professional_id || availability.slots[0].professional_id,
      service_id: entities.service_id,
      start_time: exactSlot.start,
    });

    if (result.success) {
      await sendTextMessage(remoteJid,
        `✅ Agendamento confirmado!\n\n` +
        `📅 Data: ${formatDateBR(exactSlot.start)}\n` +
        `⏰ Horário: ${formatTimeBR(exactSlot.start)} - ${formatTimeBR(exactSlot.end)}\n` +
        `👨‍⚕️ Profissional: ${exactSlot.professional_name}\n\n` +
        `Lembraremos você 24h antes. Qualquer dúvida, é só chamar!`
      );
    } else {
      await sendTextMessage(remoteJid,
        `❌ Não foi possível confirmar o agendamento: ${result.error}. ` +
        `Tente outro horário ou entre em contato com a clínica.`
      );
    }
  } else {
    // Sem horário específico — enviar opções
    const slotsText = availability.slots.slice(0, 8)
      .map((s, i) => `${i + 1}. ${formatTimeBR(s.start)}`)
      .join('\n');

    await sendTextMessage(remoteJid,
      `Encontrei estes horários disponíveis para ${formatDateBR(entities.date)}:\n\n` +
      `${slotsText}\n\n` +
      `Responda com o número ou horário desejado.`
    );
  }
}

/**
 * Trata intenção de cancelamento.
 */
async function handleCancelIntent(sock: WASocket, remoteJid: string, entities: any): Promise<void> {
  const phone = remoteJid.replace('@s.whatsapp.net', '');

  // Buscar agendamentos do paciente (via service_role)
  const appointments = await getPatientAppointments(phone, entities.date);

  if (appointments.length === 0) {
    await sendTextMessage(remoteJid,
      'Não encontrei agendamentos para cancelar. Verifique se o telefone está correto ou entre em contato com a clínica.'
    );
    return;
  }

  if (appointments.length === 1) {
    // Cancelar direto
    const result = await cancelAppointmentById(appointments[0].id);
    if (result.success) {
      await sendTextMessage(remoteJid,
        `✅ Agendamento de ${formatDateBR(appointments[0].start_time)} cancelado com sucesso.`
      );
    } else {
      await sendTextMessage(remoteJid, '❌ Erro ao cancelar. Tente novamente ou ligue para a clínica.');
    }
  } else {
    // Listar opções
    const listText = appointments.map((a, i) =>
      `${i + 1}. ${formatDateBR(a.start_time)} às ${formatTimeBR(a.start_time)} - ${a.service_name}`
    ).join('\n');

    await sendTextMessage(remoteJid,
      'Você tem estes agendamentos:\n\n' +
      `${listText}\n\n` +
      'Responda com o número do que deseja cancelar.'
    );
    // Em produção: armazenar estado da conversa para próxima mensagem
  }
}

/**
 * Trata intenção de consulta (horários disponíveis).
 */
async function handleQueryIntent(sock: WASocket, remoteJid: string, entities: any): Promise<void> {
  if (!entities.service_id || !entities.date) {
    await sendTextMessage(remoteJid,
      'Para consultar horários, me diga o serviço e a data desejada.'
    );
    return;
  }

  const availability = await getAvailability(entities.professional_id, entities.date, entities.service_id);

  if (!availability || availability.slots.length === 0) {
    await sendTextMessage(remoteJid, `Sem horários para ${formatDateBR(entities.date)}.`);
    return;
  }

  const slotsText = availability.slots.slice(0, 10)
    .map((s) => `• ${formatTimeBR(s.start)} - ${formatTimeBR(s.end)}`)
    .join('\n');

  await sendTextMessage(remoteJid,
    `Horários disponíveis em ${formatDateBR(entities.date)}:\n\n${slotsText}`
  );
}

// --- Helpers (delegam para appointment-service) ---

async function getAlternativeDates(entities: any): Promise<string[]> {
  // Busca próximos 7 dias por disponibilidade
  const dates: string[] = [];
  const today = new Date();
  for (let i = 1; i <= 7; i++) {
    const d = new Date(today.getTime() + i * 86400000);
    const dateStr = d.toISOString().split('T')[0];
    const av = await getAvailability(entities.professional_id, dateStr, entities.service_id);
    if (av && av.slots.length > 0) dates.push(dateStr);
    if (dates.length >= 3) break;
  }
  return dates;
}

async function getPatientAppointments(phone: string, date?: string) {
  // Implementado em appointment-service (usa service_role)
  const { getPatientAppointments: impl } = await import('./appointment-service');
  return impl(phone, date);
}

async function cancelAppointmentById(id: string) {
  const { cancelAppointmentById: impl } = await import('./appointment-service');
  return impl(id);
}

function formatDateBR(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatTimeBR(dateStr: string): string {
  return new Date(dateStr).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
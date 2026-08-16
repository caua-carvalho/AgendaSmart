/**
 * API Route: GET /api/availability
 *
 * Consumida pelo serviço WhatsApp/IA para obter slots livres.
 * NÃO usa autenticação do usuário (painel web) — é chamada pelo backend do WhatsApp
 * com uma chave de API compartilhada (header x-api-key) ou via service_role no servidor.
 *
 * Query params:
 * - professional_id (uuid, obrigatório)
 * - date (YYYY-MM-DD, obrigatório)
 * - service_id (uuid, obrigatório)
 *
 * Resposta: { date, slots: [{ start, end, professional_id, professional_name }] }
 */
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { generateAvailableSlots } from '@/lib/utils/working-hours';
import { format, startOfDay, endOfDay } from 'date-fns';

// Chave de API simples para proteger o endpoint (defina em .env.local)
const API_KEY = process.env.WHATSAPP_API_KEY;

function verifyApiKey(request: NextRequest) {
  if (!API_KEY) return true; // Em dev, permite sem chave
  const key = request.headers.get('x-api-key');
  return key === API_KEY;
}

export async function GET(request: NextRequest) {
  if (!verifyApiKey(request)) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  const searchParams = request.nextUrl.searchParams;
  const professionalId = searchParams.get('professional_id');
  const date = searchParams.get('date');
  const serviceId = searchParams.get('service_id');

  if (!professionalId || !date || !serviceId) {
    return NextResponse.json(
      { error: 'Parâmetros obrigatórios: professional_id, date, service_id' },
      { status: 400 }
    );
  }

  // Validar formato da data
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { error: 'Formato de data inválido. Use YYYY-MM-DD' },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();

  try {
    // Buscar profissional e serviço em paralelo
    const [{ data: professional, error: profError }, { data: service, error: svcError }] = await Promise.all([
      supabase.from('professionals').select('id, name, working_hours').eq('id', professionalId).single(),
      supabase.from('services').select('id, duration_minutes').eq('id', serviceId).single(),
    ]);

    if (profError || !professional) {
      return NextResponse.json({ error: 'Profissional não encontrado' }, { status: 404 });
    }
    if (svcError || !service) {
      return NextResponse.json({ error: 'Serviço não encontrado' }, { status: 404 });
    }

    // Buscar agendamentos existentes do dia
    const dayStart = startOfDay(new Date(date + 'T00:00:00')).toISOString();
    const dayEnd = endOfDay(new Date(date + 'T00:00:00')).toISOString();

    const { data: existingAppointments, error: aptError } = await supabase
      .from('appointments')
      .select('start_time, end_time')
      .eq('professional_id', professionalId)
      .in('status', ['PENDING', 'CONFIRMED'])
      .gte('start_time', dayStart)
      .lt('start_time', dayEnd);

    if (aptError) {
      return NextResponse.json({ error: 'Erro ao buscar agendamentos' }, { status: 500 });
    }

    // Gerar slots livres
    const slots = generateAvailableSlots(
      professional.working_hours,
      new Date(date + 'T00:00:00'),
      service.duration_minutes,
      existingAppointments ?? []
    );

    return NextResponse.json({
      date,
      slots: slots.map((s) => ({
        start: s.toISOString(),
        end: new Date(s.getTime() + service.duration_minutes * 60000).toISOString(),
        professional_id: professional.id,
        professional_name: professional.name,
      })),
    });
  } catch (error) {
    console.error('[API/availability]', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
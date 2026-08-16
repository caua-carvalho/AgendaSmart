/**
 * Endpoint para Vercel Cron Job (ou outro scheduler) disparar lembretes 24h.
 * Configurar no vercel.json: crons com path /api/cron/reminders e schedule "star/15 * * * *"
 *
 * Protegido por CRON_SECRET (header Authorization: Bearer <secret>).
 */
import { reminderCronHandler } from '@/services/whatsapp/reminder-cron';

export async function GET(request: Request) {
  return reminderCronHandler(request);
}

// Tambem aceita POST para flexibilidade
export async function POST(request: Request) {
  return reminderCronHandler(request);
}
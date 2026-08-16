/**
 * Webhook para receber mensagens do WhatsApp (via Baileys ou provedores externos).
 * Em produção com Baileys: o socket já escuta eventos, então este endpoint
 * serve para health check, status de conexão e envio manual.
 *
 * Se usar Twilio/Meta Cloud API: este endpoint receberia o webhook POST.
 */
import { NextRequest, NextResponse } from 'next/server';
import { initWhatsApp, sendTextMessage, isWhatsAppConnected, getSocket } from '@/services/whatsapp/baileys';
import { logger } from '@/services/whatsapp/logger';

// POST: health check / init / send manual
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action, phone, message } = body;

    switch (action) {
      case 'init':
        await initWhatsApp();
        return NextResponse.json({ success: true, connected: isWhatsAppConnected() });

      case 'send':
        if (!phone || !message) {
          return NextResponse.json(
            { error: 'phone e message são obrigatórios' },
            { status: 400 }
          );
        }

        const remoteJid = phone.includes('@') ? phone : `${phone}@s.whatsapp.net`;
        const sent = await sendTextMessage(remoteJid, message);

        return NextResponse.json({ success: sent });

      case 'status':
        return NextResponse.json({
          connected: isWhatsAppConnected(),
          socket: getSocket() ? 'active' : 'null',
        });

      case 'qr':
        // Retornar QR code se disponível (em produção: WebSocket/polling)
        return NextResponse.json({
          message: 'QR code exibido no terminal do servidor. Use action: status para verificar conexão.',
        });

      default:
        return NextResponse.json({ error: 'Ação inválida' }, { status: 400 });
    }
  } catch (error) {
    logger.error('Erro no webhook WhatsApp', { error });
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

// GET: status simples
export async function GET() {
  return NextResponse.json({
    service: 'AgendaSmart WhatsApp',
    connected: isWhatsAppConnected(),
    timestamp: new Date().toISOString(),
  });
}
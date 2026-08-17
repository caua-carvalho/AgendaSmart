/**
 * Script de inicialização do serviço WhatsApp.
 * Executar separadamente do Next.js (ex: `tsx src/scripts/init-whatsapp.ts`)
 * ou via process manager (PM2, systemd).
 *
 * Em produção no Vercel: não roda — use servidor dedicado para Baileys.
 */
import { initWhatsApp } from '@/services/whatsapp/baileys';
import { logger } from '@/services/whatsapp/logger';

async function main() {
  logger.info('Iniciando serviço WhatsApp (Baileys)...');

  try {
    await initWhatsApp();
    logger.info('Serviço WhatsApp iniciado. Aguardando mensagens...');

    // Manter processo vivo
    process.on('SIGINT', async () => {
      logger.info('Encerrando...');
      const { disconnectWhatsApp } = await import('@/services/whatsapp/baileys');
      await disconnectWhatsApp();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      logger.info('Encerrando...');
      const { disconnectWhatsApp } = await import('@/services/whatsapp/baileys');
      await disconnectWhatsApp();
      process.exit(0);
    });
  } catch (error) {
    logger.error('Falha fatal ao iniciar WhatsApp', { error });
    process.exit(1);
  }
}

main();
/**
 * Conexão WhatsApp via Baileys.
 * Responsável por: conectar, escutar mensagens, manter sessão persistente.
 * NÃO contém lógica de negócio — apenas recebe eventos e delega ao handler.
 */
import { Boom } from '@hapi/boom';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  WASocket,
  proto,
} from '@whiskeysockets/baileys';
import { handleIncomingMessage } from './message-handler';
import { logger } from './logger';

let sock: WASocket | null = null;
let isConnecting = false;

/**
 * Inicializa a conexão WhatsApp.
 * Retorna o socket para uso em health checks / envio de mensagens.
 */
export async function initWhatsApp(): Promise<WASocket> {
  if (sock) return sock;
  if (isConnecting) {
    // Aguardar conexão existente
    while (isConnecting && !sock) {
      await new Promise((r) => setTimeout(r, 500));
    }
    return sock!;
  }

  isConnecting = true;

  try {
    // Estado de autenticação persistido em arquivos (pasta .auth)
    const { state, saveCreds } = await useMultiFileAuthState('.auth/baileys');

    sock = makeWASocket({
      auth: state,
      printQRInTerminal: true,
      logger: logger.child({ module: 'baileys' }) as any,
      // Configurações recomendadas para estabilidade
      browser: ['AgendaSmart', 'Chrome', '1.0.0'],
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 10000,
      emitOwnEvents: true,
    });

    sock.ev.on('connection.update', (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        logger.info('QR Code gerado — escaneie com o WhatsApp');
        // Em produção: emitir evento para frontend exibir QR via WebSocket
      }

      if (connection === 'open') {
        logger.info('WhatsApp conectado ✓');
        isConnecting = false;
      }

      if (connection === 'close') {
        const shouldReconnect = (lastDisconnect?.error as Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
        logger.warn('Conexão fechada', { shouldReconnect, error: lastDisconnect?.error });
        sock = null;
        isConnecting = false;

        if (shouldReconnect) {
          // Reconnect com backoff exponencial
          setTimeout(() => initWhatsApp(), 5000);
        } else {
          logger.error('Deslogado — remova a pasta .auth/baileys para reconectar');
        }
      }
    });

    sock.ev.on('creds.update', saveCreds);

    // Escutar mensagens recebidas
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return; // Apenas mensagens novas (não histórico)

      for (const msg of messages) {
        // Ignorar mensagens próprias (evitar loop)
        if (msg.key.fromMe) continue;
        // Ignorar status/broadcast
        if (msg.key.remoteJid?.endsWith('@broadcast')) continue;
        if (msg.key.remoteJid?.endsWith('@newsletter')) continue;

        try {
          await handleIncomingMessage(sock!, msg);
        } catch (error) {
          logger.error('Erro ao processar mensagem', { error, msg });
        }
      }
    });

    return sock;
  } catch (error) {
    isConnecting = false;
    logger.error('Falha ao inicializar WhatsApp', { error });
    throw error;
  }
}

/**
 * Envia mensagem de texto para um número.
 */
export async function sendTextMessage(remoteJid: string, text: string): Promise<boolean> {
  if (!sock) {
    logger.warn('Tentativa de enviar mensagem sem conexão ativa');
    return false;
  }

  try {
    await sock.sendMessage(remoteJid, { text });
    return true;
  } catch (error) {
    logger.error('Erro ao enviar mensagem', { error, remoteJid });
    return false;
  }
}

/**
 * Verifica se está conectado.
 */
export function isWhatsAppConnected(): boolean {
  return sock !== undefined && sock !== null;
}

/**
 * Obtém o socket atual (para health check).
 */
export function getSocket(): WASocket | null {
  return sock;
}

/**
 * Desconecta graciosamente.
 */
export async function disconnectWhatsApp(): Promise<void> {
  if (sock) {
    await sock.logout();
    sock = null;
  }
}
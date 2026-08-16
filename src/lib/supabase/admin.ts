/**
 * Cliente Supabase com service_role — bypassa RLS.
 * USE APENAS em:
 *   - Server Actions que operam como backend (WhatsApp, cron, webhooks)
 *   - Route Handlers que recebem requisições do serviço WhatsApp
 *
 * NUNCA exponha este cliente no navegador (Client Components).
 */
import { createClient } from '@supabase/supabase-js';

export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
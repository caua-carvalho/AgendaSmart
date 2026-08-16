# AgendaSmart

Sistema de agendamento para clínicas — recepcionista virtual com WhatsApp e painel web.

## Stack

- **Frontend/Backend:** Next.js 14 (App Router, Server Actions, TypeScript)
- **Banco/Auth:** Supabase (PostgreSQL + RLS + Auth)
- **UI:** shadcn/ui, Tailwind, Lucide
- **WhatsApp:** Baileys (Node.js)
- **IA:** Ollama local (opcional) ou fallback regex
- **Datas:** date-fns

## Estrutura

```
src/
├── actions/           # Server Actions (appointments, professionals, services)
├── app/
│   ├── api/
│   │   ├── availability/   # GET /api/availability (consumida pela IA)
│   │   ├── webhook/whatsapp/  # POST webhook status/init/send
│   │   └── cron/reminders/    # GET /api/cron/reminders (Vercel Cron 24h)
│   ├── login/          # Tela de login
│   ├── dashboard/      # Painel (lista do dia, CRUD)
│   ├── layout.tsx, globals.css, page.tsx
├── components/
│   ├── ui/             # shadcn/ui
│   ├── forms/          # Appointment/Professional/Service forms
│   └── providers.tsx
├── lib/
│   ├── supabase/       # server.ts, admin.ts, client.ts
│   └── utils/          # working-hours.ts, utils.ts
├── services/whatsapp/  # Baileys, message-handler, intent-parser, reminder-cron
├── types/              # database.ts
├── middleware.ts       # protege /dashboard
├── scripts/init-whatsapp.ts  # entrypoint do serviço WhatsApp
├── supabase/migrations/0001_init.sql  # schema + RLS
├── package.json, tsconfig.json, tailwind.config.ts, next.config.js
├── vercel.json         # cron config
```

## Setup

1. **Supabase**
   ```bash
   supabase db push  # aplica 0001_init.sql
   ```
   Configure `.env.local` com `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

2. **Instalar dependências**
   ```bash
   npm install
   ```

3. **Rodar em dev**
   ```bash
   npm run dev          # Next.js
   npm run whatsapp:init # serviço WhatsApp (Baileys no terminal)
   # ou
   npm run whatsapp:dev # ambos concorrentes
   ```

4. **Primeiro login (ADMIN)**
   Cadastre um usuário no Supabase Auth (SQL Editor ou dashboard). O primeiro user vira `ADMIN` automaticamente.

## Regras de Negócio (enforced)

1. **Sem conflito:** trigger `validate_appointment` recusa sobreposição (PENDING/CONFIRMED) por profissional.
2. **Respeita working_hours:** `checkAvailability` + `generateAvailableSlots` validam faixas JSONB.
3. **Duração:** `end_time` calculado por trigger = `start_time + duration_minutes`.
4. **IA não inventa:** `/api/availability` retorna apenas slots livres; fluxo IA sugere outras datas se vazio.
5. **Lembrete 24h:** cron varre janela 24h–25h à frente, envia via WhatsApp, marca `reminder_sent`.

## Segurança

- Painel web: RLS em todas as tabelas; apenas `authenticated` + `ADMIN` (escrita).
- WhatsApp/backend: `service_role` (bypass RLS) — server-side apenas.
- `/api/availability`: protegida por `x-api-key` (WHATSAPP_API_KEY).
- `/api/cron/*`: protegida por `CRON_SECRET`.

## Limitações do MVP

- Sem métricas avançadas, sem gestão detalhada de pacientes, sem bloqueio manual avançado, sem notificações realtime.

'use client';

import { SessionProvider } from '@supabase/auth-helpers-react';
import { ReactNode } from 'react';

export function Providers({ children, initialSession }: { children: ReactNode; initialSession: any }) {
  return <SessionProvider initialSession={initialSession}>{children}</SessionProvider>;
}
'use client';

import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          if (typeof document === 'undefined') return [];
          return document.cookie.split('; ').map((cookie) => {
            const [name, ...rest] = cookie.split('=');
            return { name, value: rest.join('=') };
          });
        },
        setAll(cookiesToSet: { name: string; value: string; options: any }[]) {
          if (typeof document === 'undefined') return;
          cookiesToSet.forEach(({ name, value, options }) => {
            let cookieString = `${name}=${value}; path=/; SameSite=Lax`;
            if (options?.maxAge) cookieString += `; max-age=${options.maxAge}`;
            if (options?.expires) cookieString += `; expires=${new Date(options.expires).toUTCString()}`;
            if (options?.domain) cookieString += `; domain=${options.domain}`;
            if (options?.secure) cookieString += '; Secure';
            document.cookie = cookieString;
          });
        },
      },
    }
  );
}
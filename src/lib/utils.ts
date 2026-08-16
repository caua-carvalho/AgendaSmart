/**
 * Utilitários compartilhados.
 */
import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Formata data/hora para exibição no Brasil.
 */
export function formatDateTimeBR(dateString: string): string {
  return new Date(dateString).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeBR(dateString: string): string {
  return new Date(dateString).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateBR(dateString: string): string {
  return new Date(dateString).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatCurrencyBR(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

/**
 * Status badge colors.
 */
export function getStatusConfig(status: string) {
  const configs: Record<string, { label: string; class: string }> = {
    PENDING: { label: 'Pendente', class: 'bg-yellow-100 text-yellow-800' },
    CONFIRMED: { label: 'Confirmado', class: 'bg-green-100 text-green-800' },
    CANCELLED: { label: 'Cancelado', class: 'bg-red-100 text-red-800' },
  };
  return configs[status] ?? { label: status, class: 'bg-gray-100 text-gray-800' };
}
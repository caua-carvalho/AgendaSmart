/**
 * Server Actions para Serviços.
 * Apenas ADMIN pode criar/editar/deletar (RLS enforce).
 * ATTENDANT/ADMIN podem ler (para selects no agendamento).
 */
'use server';

import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { CreateServiceInput, UpdateServiceInput, Service } from '@/types/database';

const createServiceSchema = z.object({
  name: z.string().min(1).max(160),
  duration_minutes: z.number().int().positive().max(600),
  price: z.number().nonnegative(),
});

const updateServiceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(160).optional(),
  duration_minutes: z.number().int().positive().max(600).optional(),
  price: z.number().nonnegative().optional(),
});

export async function createService(input: CreateServiceInput) {
  const validated = createServiceSchema.parse(input);

  const supabase = await createClient(); // Respeita RLS

  const { data, error } = await supabase
    .from('services')
    .insert({
      name: validated.name,
      duration_minutes: validated.duration_minutes,
      price: validated.price,
    })
    .select()
    .single();

  if (error) throw new Error(`Erro ao criar serviço: ${error.message}`);
  return data as Service;
}

export async function updateService(input: UpdateServiceInput) {
  const validated = updateServiceSchema.parse(input);

  const supabase = await createClient();

  const { data, error } = await supabase
    .from('services')
    .update({
      name: validated.name,
      duration_minutes: validated.duration_minutes,
      price: validated.price,
    })
    .eq('id', validated.id)
    .select()
    .single();

  if (error) throw new Error(`Erro ao atualizar serviço: ${error.message}`);
  return data as Service;
}

export async function deleteService(id: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('services')
    .delete()
    .eq('id', id);

  if (error) throw new Error(`Erro ao deletar serviço: ${error.message}`);
  return { success: true };
}

export async function getServices(): Promise<Service[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('services')
    .select('*')
    .order('name', { ascending: true });

  if (error) throw new Error(`Erro ao buscar serviços: ${error.message}`);
  return (data ?? []) as Service[];
}

export async function getServiceById(id: string): Promise<Service | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('services')
    .select('*')
    .eq('id', id)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null;
    throw new Error(`Erro ao buscar serviço: ${error.message}`);
  }
  return data as Service;
}

/**
 * Busca serviços simplificados para select no agendamento.
 */
export async function getServicesForSelect(): Promise<Service[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('services')
    .select('*')
    .order('name', { ascending: true });

  if (error) throw new Error(`Erro ao buscar serviços: ${error.message}`);
  return (data ?? []) as Service[];
}
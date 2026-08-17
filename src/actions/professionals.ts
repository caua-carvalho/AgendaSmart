/**
 * Server Actions para Profissionais.
 * Apenas ADMIN pode criar/editar/deletar (RLS enforce).
 * ATTENDANT/ADMIN podem ler (para selects no agendamento).
 */
'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';
import { CreateProfessionalInput, UpdateProfessionalInput, Professional, WorkingHours } from '@/types/database';

const workingHoursSchema = z.record(
  z.array(z.object({
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  }))
).optional();

const createProfessionalSchema = z.object({
  name: z.string().min(1).max(160),
  specialty: z.string().max(160).optional(),
  working_hours: workingHoursSchema,
});

const updateProfessionalSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(160).optional(),
  specialty: z.string().max(160).optional().nullable(),
  working_hours: workingHoursSchema,
});

export async function createProfessional(input: CreateProfessionalInput) {
  const validated = createProfessionalSchema.parse(input);

  const supabase = await createClient(); // Respeita RLS - apenas ADMIN passa

  const { data, error } = await supabase
    .from('professionals')
    .insert({
      name: validated.name,
      specialty: validated.specialty ?? null,
      working_hours: validated.working_hours ?? {},
    })
    .select()
    .single();

  if (error) throw new Error(`Erro ao criar profissional: ${error.message}`);
  return data as Professional;
}

export async function updateProfessional(input: UpdateProfessionalInput) {
  const validated = updateProfessionalSchema.parse(input);

  const supabase = await createClient();

  const { data, error } = await supabase
    .from('professionals')
    .update({
      name: validated.name,
      specialty: validated.specialty,
      working_hours: validated.working_hours,
    })
    .eq('id', validated.id)
    .select()
    .single();

  if (error) throw new Error(`Erro ao atualizar profissional: ${error.message}`);
  return data as Professional;
}

export async function deleteProfessional(id: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('professionals')
    .delete()
    .eq('id', id);

  if (error) throw new Error(`Erro ao deletar profissional: ${error.message}`);
  return { success: true };
}

export async function getProfessionals(): Promise<Professional[]> {
  const supabase = await createClient(); // Leitura autenticada

  const { data, error } = await supabase
    .from('professionals')
    .select('*')
    .order('name', { ascending: true });

  if (error) throw new Error(`Erro ao buscar profissionais: ${error.message}`);
  return (data ?? []) as Professional[];
}

export async function getProfessionalById(id: string): Promise<Professional | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('professionals')
    .select('*')
    .eq('id', id)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null; // Não encontrado
    throw new Error(`Erro ao buscar profissional: ${error.message}`);
  }
  return data as Professional;
}

/**
 * Busca profissionais com working_hours populado para uso no select do agendamento.
 * Retorna versão simplificada.
 */
export async function getProfessionalsForSelect(): Promise<Professional[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('professionals')
    .select('*')
    .order('name', { ascending: true });

  if (error) throw new Error(`Erro ao buscar profissionais: ${error.message}`);
  return (data ?? []) as Professional[];
}
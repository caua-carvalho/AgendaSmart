'use client';

import * as React from 'react';
import { useForm, useFieldArray, UseFieldArrayReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { createProfessional, updateProfessional, deleteProfessional } from '@/actions/professionals';
import { Professional, CreateProfessionalInput, UpdateProfessionalInput, WorkingHours, DayOfWeek } from '@/types/database';

const DAYS: { key: DayOfWeek; label: string }[] = [
  { key: 'MON', label: 'Segunda' },
  { key: 'TUE', label: 'Terça' },
  { key: 'WED', label: 'Quarta' },
  { key: 'THU', label: 'Quinta' },
  { key: 'FRI', label: 'Sexta' },
  { key: 'SAT', label: 'Sábado' },
  { key: 'SUN', label: 'Domingo' },
];

const timeRangeSchema = z.object({
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:mm'),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:mm'),
}).refine((data) => data.start < data.end, {
  message: 'Início deve ser antes do fim',
  path: ['end'],
});

const workingHoursSchema = z.record(z.array(timeRangeSchema)).optional();

const createProfessionalSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório').max(160),
  specialty: z.string().max(160).optional(),
  working_hours: workingHoursSchema,
});

const updateProfessionalSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(160).optional(),
  specialty: z.string().max(160).optional().nullable(),
  working_hours: workingHoursSchema,
});

type CreateFormData = z.infer<typeof createProfessionalSchema>;
type UpdateFormData = z.infer<typeof updateProfessionalSchema>;

interface ProfessionalFormProps {
  initialData?: Professional;
  onSuccess?: () => void;
  onClose: () => void;
}

function TimeRangeFields({
  dayKey,
  label,
  fieldArray,
  register,
  dayError,
}: {
  dayKey: DayOfWeek;
  label: string;
  fieldArray: UseFieldArrayReturn<any, `working_hours.${DayOfWeek}`, 'id'>;
  register: any;
  dayError?: string;
}) {
  const { fields, append, remove } = fieldArray;

  return (
    <div className="space-y-2 border rounded-lg p-4 bg-muted/30">
      <div className="flex items-center justify-between">
        <Label className="font-medium">{label}</Label>
        <Button type="button" variant="ghost" size="sm" onClick={() => append({ start: '08:00', end: '12:00' })}>
          + Faixa
        </Button>
      </div>
      {fields.length === 0 && (
        <p className="text-sm text-muted-foreground">Sem atendimento neste dia</p>
      )}
      {fields.map((field, index) => (
        <div key={field.id} className="flex items-center gap-2">
          <Input
            placeholder="Início (HH:mm)"
            {...register(`working_hours.${dayKey}.${index}.start`)}
            className="w-24"
          />
          <span>até</span>
          <Input
            placeholder="Fim (HH:mm)"
            {...register(`working_hours.${dayKey}.${index}.end`)}
            className="w-24"
          />
          <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)}>
            ✕
          </Button>
        </div>
      ))}
      {dayError && <p className="text-sm text-red-500">{dayError}</p>}
    </div>
  );
}

export function ProfessionalForm({ initialData, onSuccess, onClose }: ProfessionalFormProps) {
  const { toast } = useToast();
  const isEdit = !!initialData?.id;
  const [loading, setLoading] = React.useState(false);

  const form = useForm<CreateFormData | UpdateFormData>({
    resolver: zodResolver(isEdit ? updateProfessionalSchema : createProfessionalSchema),
    defaultValues: isEdit
      ? {
          id: initialData!.id,
          name: initialData.name,
          specialty: initialData.specialty ?? '',
          working_hours: initialData.working_hours || {},
        }
      : {
          name: '',
          specialty: '',
          working_hours: {},
        },
  });

  // useFieldArray para cada dia da semana (hooks no topo, em ordem fixa)
  const fieldArrays = {
    MON: useFieldArray({ control: form.control, name: 'working_hours.MON' }),
    TUE: useFieldArray({ control: form.control, name: 'working_hours.TUE' }),
    WED: useFieldArray({ control: form.control, name: 'working_hours.WED' }),
    THU: useFieldArray({ control: form.control, name: 'working_hours.THU' }),
    FRI: useFieldArray({ control: form.control, name: 'working_hours.FRI' }),
    SAT: useFieldArray({ control: form.control, name: 'working_hours.SAT' }),
    SUN: useFieldArray({ control: form.control, name: 'working_hours.SUN' }),
  } as const;

  const errors = form.formState.errors;

  async function onSubmit(values: CreateFormData | UpdateFormData) {
    setLoading(true);
    try {
      if (isEdit) {
        await updateProfessional(values as UpdateProfessionalInput);
        toast({ title: 'Sucesso', description: 'Profissional atualizado', variant: 'success' });
      } else {
        await createProfessional(values as CreateProfessionalInput);
        toast({ title: 'Sucesso', description: 'Profissional criado', variant: 'success' });
      }
      onSuccess?.();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao salvar profissional';
      toast({ title: 'Erro', description: message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!isEdit || !initialData?.id) return;
    if (!confirm('Tem certeza que deseja excluir este profissional?')) return;
    setLoading(true);
    try {
      await deleteProfessional(initialData.id);
      toast({ title: 'Sucesso', description: 'Profissional excluído', variant: 'success' });
      onSuccess?.();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao excluir';
      toast({ title: 'Erro', description: message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={true} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Editar Profissional' : 'Novo Profissional'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Nome</Label>
            <Input id="name" placeholder="Nome completo" {...form.register('name')} />
            {errors.name && <p className="text-sm text-red-500">{errors.name.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="specialty">Especialidade</Label>
            <Input id="specialty" placeholder="Ex: Clínico Geral, Cardiologia..." {...form.register('specialty')} />
          </div>

          <div className="space-y-2">
            <Label>Horários de Trabalho</Label>
            <p className="text-sm text-muted-foreground">
              Defina as faixas de atendimento para cada dia. Use formato HH:mm (ex: 08:00).
            </p>
            {DAYS.map((day) => (
              <TimeRangeFields
                key={day.key}
                dayKey={day.key}
                label={day.label}
                fieldArray={fieldArrays[day.key]}
                register={form.register}
                dayError={errors?.working_hours?.[day.key]?.message as string | undefined}
              />
            ))}
          </div>

          <DialogFooter className="gap-2">
            {isEdit && (
              <Button type="button" variant="destructive" onClick={handleDelete} disabled={loading}>
                Excluir
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Salvando...' : isEdit ? 'Atualizar' : 'Criar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
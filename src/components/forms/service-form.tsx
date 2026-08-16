'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { createService, updateService, deleteService } from '@/actions/services';
import { Service, CreateServiceInput, UpdateServiceInput } from '@/types/database';

const createServiceSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório').max(160),
  duration_minutes: z.coerce.number().int().min(1, 'Mínimo 1 minuto').max(600, 'Máximo 600 minutos'),
  price: z.coerce.number().min(0, 'Preço não pode ser negativo'),
});

const updateServiceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(160).optional(),
  duration_minutes: z.coerce.number().int().min(1).max(600).optional(),
  price: z.coerce.number().min(0).optional(),
});

type CreateFormData = z.infer<typeof createServiceSchema>;
type UpdateFormData = z.infer<typeof updateServiceSchema>;

interface ServiceFormProps {
  initialData?: Service;
  onSuccess?: () => void;
  onClose: () => void;
}

export function ServiceForm({ initialData, onSuccess, onClose }: ServiceFormProps) {
  const { toast } = useToast();
  const isEdit = !!initialData?.id;
  const [loading, setLoading] = React.useState(false);

  const form = useForm<CreateFormData | UpdateFormData>({
    resolver: zodResolver(isEdit ? updateServiceSchema : createServiceSchema),
    defaultValues: isEdit
      ? {
          id: initialData!.id,
          name: initialData.name,
          duration_minutes: initialData.duration_minutes,
          price: initialData.price,
        }
      : {
          name: '',
          duration_minutes: 30,
          price: 0,
        },
  });

  async function onSubmit(values: CreateFormData | UpdateFormData) {
    setLoading(true);
    try {
      if (isEdit) {
        await updateService(values as UpdateServiceInput);
        toast({ title: 'Sucesso', description: 'Serviço atualizado', variant: 'success' });
      } else {
        await createService(values as CreateServiceInput);
        toast({ title: 'Sucesso', description: 'Serviço criado', variant: 'success' });
      }
      onSuccess?.();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao salvar serviço';
      toast({ title: 'Erro', description: message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!isEdit || !initialData?.id) return;
    if (!confirm('Tem certeza que deseja excluir este serviço?')) return;
    setLoading(true);
    try {
      await deleteService(initialData.id);
      toast({ title: 'Sucesso', description: 'Serviço excluído', variant: 'success' });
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
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Editar Serviço' : 'Novo Serviço'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Nome</Label>
            <Input id="name" placeholder="Ex: Consulta, Retorno, Exame..." {...form.register('name')} />
            {form.formState.errors.name && (
              <p className="text-sm text-red-500">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="duration_minutes">Duração (min)</Label>
              <Input
                id="duration_minutes"
                type="number"
                min="1"
                max="600"
                step="5"
                {...form.register('duration_minutes')}
              />
              {form.formState.errors.duration_minutes && (
                <p className="text-sm text-red-500">{form.formState.errors.duration_minutes.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="price">Preço (R$)</Label>
              <Input
                id="price"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                {...form.register('price')}
              />
              {form.formState.errors.price && (
                <p className="text-sm text-red-500">{form.formState.errors.price.message}</p>
              )}
            </div>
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
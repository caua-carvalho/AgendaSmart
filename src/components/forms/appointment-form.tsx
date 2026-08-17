'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { format, addDays, startOfDay } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { createAppointment, updateAppointment, cancelAppointment } from '@/actions/appointments';
import { getProfessionalsForSelect } from '@/actions/professionals';
import { getServicesForSelect } from '@/actions/services';
import { Professional, Service, CreateAppointmentInput, UpdateAppointmentInput } from '@/types/database';

const today = format(startOfDay(new Date()), 'yyyy-MM-dd');

const createAppointmentSchema = z.object({
  patient_name: z.string().min(1, 'Nome do paciente é obrigatório'),
  patient_phone: z.string().min(8, 'Telefone inválido'),
  professional_id: z.string().uuid('Selecione um profissional'),
  service_id: z.string().uuid('Selecione um serviço'),
  start_time: z.string().datetime({ offset: true }),
});

const updateAppointmentSchema = z.object({
  id: z.string().uuid(),
  professional_id: z.string().uuid().optional(),
  service_id: z.string().uuid().optional(),
  start_time: z.string().datetime({ offset: true }).optional(),
  status: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED']).optional(),
});

type CreateFormData = z.infer<typeof createAppointmentSchema>;
type UpdateFormData = z.infer<typeof updateAppointmentSchema>;

interface AppointmentFormProps {
  initialData?: CreateAppointmentInput & { id?: string };
  onSuccess?: () => void;
  onClose: () => void;
}

export function AppointmentForm({ initialData, onSuccess, onClose }: AppointmentFormProps) {
  const { toast } = useToast();
  const isEdit = !!initialData?.id;

  const [professionals, setProfessionals] = React.useState<Professional[]>([]);
  const [services, setServices] = React.useState<Service[]>([]);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    async function load() {
      const [pros, svcs] = await Promise.all([getProfessionalsForSelect(), getServicesForSelect()]);
      setProfessionals(pros);
      setServices(svcs);
    }
    load();
  }, []);

  type FormData = CreateFormData & { status?: 'PENDING' | 'CONFIRMED' | 'CANCELLED' };

  const form = useForm<FormData>({
    resolver: zodResolver(isEdit ? updateAppointmentSchema : createAppointmentSchema),
    defaultValues: isEdit
      ? {
          id: initialData!.id!,
          patient_name: initialData.patient_name,
          patient_phone: initialData.patient_phone,
          professional_id: initialData.professional_id,
          service_id: initialData.service_id,
          start_time: initialData.start_time,
        } as FormData
      : {
          patient_name: '',
          patient_phone: '',
          professional_id: '',
          service_id: '',
          start_time: '',
        },
  });

  async function onSubmit(values: CreateFormData | UpdateFormData) {
    setLoading(true);
    try {
      if (isEdit) {
        await updateAppointment(values as UpdateAppointmentInput);
        toast({ title: 'Sucesso', description: 'Agendamento atualizado', variant: 'success' });
      } else {
        await createAppointment(values as CreateAppointmentInput);
        toast({ title: 'Sucesso', description: 'Agendamento criado', variant: 'success' });
      }
      onSuccess?.();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao salvar agendamento';
      toast({ title: 'Erro', description: message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  async function handleCancel() {
    if (!isEdit || !initialData?.id) return;
    if (!confirm('Tem certeza que deseja cancelar este agendamento?')) return;
    setLoading(true);
    try {
      await cancelAppointment(initialData.id);
      toast({ title: 'Sucesso', description: 'Agendamento cancelado', variant: 'success' });
      onSuccess?.();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro ao cancelar';
      toast({ title: 'Erro', description: message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  // Gerar opções de horário (15 em 15 min) para o select
  const timeOptions = React.useMemo(() => {
    const opts: { value: string; label: string }[] = [];
    for (let h = 6; h <= 22; h++) {
      for (let m = 0; m < 60; m += 15) {
        const date = new Date();
        date.setHours(h, m, 0, 0);
        const value = date.toISOString();
        const label = format(date, 'HH:mm');
        opts.push({ value, label });
      }
    }
    return opts;
  }, []);

  return (
    <Dialog open={true} onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Editar Agendamento' : 'Novo Agendamento'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="patient_name">Paciente</Label>
            <Input
              id="patient_name"
              placeholder="Nome completo"
              {...form.register('patient_name')}
            />
            {form.formState.errors.patient_name && (
              <p className="text-sm text-red-500">{form.formState.errors.patient_name.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="patient_phone">Telefone (WhatsApp)</Label>
            <Input
              id="patient_phone"
              placeholder="(11) 99999-9999"
              {...form.register('patient_phone')}
            />
            {form.formState.errors.patient_phone && (
              <p className="text-sm text-red-500">{form.formState.errors.patient_phone.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="professional_id">Profissional</Label>
            <Select onValueChange={(value) => form.setValue('professional_id', value)} defaultValue={form.getValues('professional_id')}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {professionals.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} {p.specialty && `— ${p.specialty}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {form.formState.errors.professional_id && (
              <p className="text-sm text-red-500">{form.formState.errors.professional_id.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="service_id">Serviço</Label>
            <Select onValueChange={(value) => form.setValue('service_id', value)} defaultValue={form.getValues('service_id')}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {services.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} ({s.duration_minutes}min) — {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(s.price)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {form.formState.errors.service_id && (
              <p className="text-sm text-red-500">{form.formState.errors.service_id.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="start_time">Data e Hora</Label>
            <Select onValueChange={(value) => form.setValue('start_time', value)} defaultValue={form.getValues('start_time')}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione data e hora" />
              </SelectTrigger>
              <SelectContent>
                {timeOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {format(new Date(opt.value), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {form.formState.errors.start_time && (
              <p className="text-sm text-red-500">{form.formState.errors.start_time.message}</p>
            )}
          </div>

          {isEdit && (
            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <Select onValueChange={(value) => form.setValue('status', value as 'PENDING' | 'CONFIRMED' | 'CANCELLED')} defaultValue={form.getValues('status')}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PENDING">Pendente</SelectItem>
                  <SelectItem value="CONFIRMED">Confirmado</SelectItem>
                  <SelectItem value="CANCELLED">Cancelado</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <DialogFooter className="gap-2">
            {isEdit && (
              <Button type="button" variant="destructive" onClick={handleCancel} disabled={loading}>
                Cancelar Agendamento
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Fechar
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
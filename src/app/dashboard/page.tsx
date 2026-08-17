'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { format, startOfDay, endOfDay, addDays, subDays, isSameDay } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Plus, ChevronLeft, ChevronRight, Calendar, Clock, User, Stethoscope, AlertCircle, CheckCircle, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { getDailyAppointments } from '@/actions/appointments';
import { getProfessionalsForSelect } from '@/actions/professionals';
import { getServicesForSelect } from '@/actions/services';
import { AppointmentForm } from '@/components/forms/appointment-form';
import { ProfessionalForm } from '@/components/forms/professional-form';
import { ServiceForm } from '@/components/forms/service-form';
import { DailyAppointmentItem, AppointmentStatus, Professional, Service } from '@/types/database';
import { formatDateTimeBR, formatTimeBR, formatCurrencyBR, getStatusConfig } from '@/lib/utils';
import { createClient } from '@/lib/supabase/client';

const TABS = [
  { id: 'today', label: 'Hoje' },
  { id: 'tomorrow', label: 'Amanhã' },
  { id: 'custom', label: 'Outra data' },
] as const;

export default function DashboardPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = React.useState<'today' | 'tomorrow' | 'custom'>('today');
  const [customDate, setCustomDate] = React.useState(format(new Date(), 'yyyy-MM-dd'));
  const [appointments, setAppointments] = React.useState<DailyAppointmentItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [showAppointmentForm, setShowAppointmentForm] = React.useState(false);
  const [editAppointment, setEditAppointment] = React.useState<DailyAppointmentItem | null>(null);
  const [showProfessionalForm, setShowProfessionalForm] = React.useState(false);
  const [editProfessional, setEditProfessional] = React.useState<Professional | null>(null);
  const [showServiceForm, setShowServiceForm] = React.useState(false);
  const [editService, setEditService] = React.useState<Service | null>(null);
  const [professionals, setProfessionals] = React.useState<Professional[]>([]);
  const [services, setServices] = React.useState<Service[]>([]);

  // Verificar sessão no cliente como fallback de segurança
  React.useEffect(() => {
    async function checkAuth() {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.push('/login');
      }
    }
    checkAuth();
  }, [router]);

  // Determina a data alvo baseada na aba
  const getTargetDate = () => {
    const today = startOfDay(new Date());
    if (activeTab === 'today') return format(today, 'yyyy-MM-dd');
    if (activeTab === 'tomorrow') return format(addDays(today, 1), 'yyyy-MM-dd');
    return customDate;
  };

  const targetDate = getTargetDate();
  const targetDateDisplay = format(new Date(targetDate + 'T00:00:00'), "EEEE, dd 'de' MMMM 'de' yyyy", { locale: ptBR });

  // Carregar agendamentos
  React.useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const data = await getDailyAppointments(targetDate);
        setAppointments(data);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Erro ao carregar agendamentos';
        toast({ title: 'Erro', description: message, variant: 'destructive' });
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [targetDate]);

  // Carregar profissionais e serviços para os selects
  React.useEffect(() => {
    async function loadSelects() {
      const [pros, svcs] = await Promise.all([getProfessionalsForSelect(), getServicesForSelect()]);
      setProfessionals(pros);
      setServices(svcs);
    }
    loadSelects();
  }, []);

  async function handleRefresh() {
    const data = await getDailyAppointments(targetDate);
    setAppointments(data);
    toast({ title: 'Atualizado', description: 'Lista de agendamentos recarregada', variant: 'success' });
  }

  async function handleAppointmentSuccess() {
    await handleRefresh();
  }

  function openNewAppointment() {
    setEditAppointment(null);
    setShowAppointmentForm(true);
  }

  function openEditAppointment(apt: DailyAppointmentItem) {
    setEditAppointment(apt);
    setShowAppointmentForm(true);
  }

  function openNewProfessional() {
    setEditProfessional(null);
    setShowProfessionalForm(true);
  }

  function openEditProfessional(prof: Professional) {
    setEditProfessional(prof);
    setShowProfessionalForm(true);
  }

  function openNewService() {
    setEditService(null);
    setShowServiceForm(true);
  }

  function openEditService(svc: Service) {
    setEditService(svc);
    setShowServiceForm(true);
  }

  // Status counts para cards de resumo
  const statusCounts = React.useMemo(() => {
    return appointments.reduce(
      (acc, a) => {
        acc[a.status] = (acc[a.status] || 0) + 1;
        return acc;
      },
      {} as Record<AppointmentStatus, number>
    );
  }, [appointments]);

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b bg-card sticky top-0 z-10">
        <div className="container mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h1 className="text-xl font-bold">AgendaSmart</h1>
            <nav className="flex gap-1 bg-muted p-1 rounded-lg" role="tablist">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`px-3 py-1.5 text-sm rounded-md transition-colors ${
                    activeTab === tab.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>

          {activeTab === 'custom' && (
            <div className="flex items-center gap-2">
              <Label htmlFor="custom-date" className="sr-only">Data</Label>
              <input
                id="custom-date"
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="h-10 px-3 border border-input bg-background rounded-md text-sm"
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={openNewProfessional}>
              <User className="h-4 w-4 mr-2" />
              Profissionais
            </Button>
            <Button variant="outline" size="sm" onClick={openNewService}>
              <Stethoscope className="h-4 w-4 mr-2" />
              Serviços
            </Button>
            <Button size="sm" onClick={openNewAppointment}>
              <Plus className="h-4 w-4 mr-2" />
              Novo Agendamento
            </Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6">
        {/* Resumo do dia */}
        <div className="grid gap-4 md:grid-cols-4 mb-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total</CardTitle>
              <Calendar className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{appointments.length}</div>
              <p className="text-xs text-muted-foreground">{targetDateDisplay}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-green-600">Confirmados</CardTitle>
              <CheckCircle className="h-4 w-4 text-green-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{statusCounts.CONFIRMED || 0}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-yellow-600">Pendentes</CardTitle>
              <AlertCircle className="h-4 w-4 text-yellow-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{statusCounts.PENDING || 0}</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-red-600">Cancelados</CardTitle>
              <XCircle className="h-4 w-4 text-red-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{statusCounts.CANCELLED || 0}</div>
            </CardContent>
          </Card>
        </div>

        {/* Lista de agendamentos */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Agendamentos</CardTitle>
              <Button variant="outline" size="sm" onClick={handleRefresh}>
                Atualizar
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
              </div>
            ) : appointments.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Calendar className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p>Nenhum agendamento para esta data</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Horário</TableHead>
                      <TableHead>Paciente</TableHead>
                      <TableHead>Profissional</TableHead>
                      <TableHead>Serviço</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {appointments.map((apt) => {
                      const statusConfig = getStatusConfig(apt.status);
                      return (
                        <TableRow key={apt.id}>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Clock className="h-4 w-4 text-muted-foreground" />
                              <span>{formatTimeBR(apt.start_time)} - {formatTimeBR(apt.end_time)}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div>
                              <div className="font-medium">{apt.patient_name}</div>
                              <div className="text-sm text-muted-foreground">{apt.patient_phone}</div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <User className="h-4 w-4 text-muted-foreground" />
                              <div>
                                <div className="font-medium">{apt.professional_name}</div>
                                {apt.professional_specialty && (
                                  <div className="text-sm text-muted-foreground">{apt.professional_specialty}</div>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div>
                              <div className="font-medium">{apt.service_name}</div>
                              <div className="text-sm text-muted-foreground">
                                {apt.service_duration}min · {formatCurrencyBR(apt.service_price)}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusConfig.class}`}>
                              {statusConfig.label}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button variant="ghost" size="icon" onClick={() => openEditAppointment(apt)}>
                                ✏️
                              </Button>
                              {apt.status !== 'CANCELLED' && (
                                <Button variant="destructive" size="icon" onClick={async () => {
                                  if (!confirm('Cancelar este agendamento?')) return;
                                  try {
                                    const { cancelAppointment } = await import('@/actions/appointments');
                                    await cancelAppointment(apt.id);
                                    toast({ title: 'Cancelado', variant: 'success' });
                                    handleRefresh();
                                  } catch (e) {
                                    toast({ title: 'Erro', description: 'Não foi possível cancelar', variant: 'destructive' });
                                  }
                                }}>
                                  ✕
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </main>

      {/* Modals */}
      <AppointmentForm
        initialData={editAppointment ? {
          id: editAppointment.id,
          patient_name: editAppointment.patient_name,
          patient_phone: editAppointment.patient_phone,
          professional_id: professionals.find(p => p.name === editAppointment.professional_name)?.id || '',
          service_id: services.find(s => s.name === editAppointment.service_name)?.id || '',
          start_time: editAppointment.start_time,
        } : undefined}
        onSuccess={handleAppointmentSuccess}
        onClose={() => { setShowAppointmentForm(false); setEditAppointment(null); }}
      />

      <ProfessionalForm
        initialData={editProfessional || undefined}
        onSuccess={handleRefresh}
        onClose={() => { setShowProfessionalForm(false); setEditProfessional(null); }}
      />

      <ServiceForm
        initialData={editService || undefined}
        onSuccess={handleRefresh}
        onClose={() => { setShowServiceForm(false); setEditService(null); }}
      />
    </div>
  );
}
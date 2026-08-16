/**
 * Tipos derivados do schema do Supabase (migration 0001_init.sql).
 * Mantidos manualmente para evitar dependência de geração em tempo de build.
 */

export type UserRole = 'ADMIN' | 'ATTENDANT';

export type AppointmentStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED';

export interface Profile {
  id: string;
  user_id: string;
  name: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface Professional {
  id: string;
  name: string;
  specialty: string | null;
  working_hours: WorkingHours;
  created_at: string;
  updated_at: string;
}

export type WorkingHours = {
  [K in DayOfWeek]?: TimeRange[];
};

export type DayOfWeek =
  | 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';

export interface TimeRange {
  start: string; // HH:mm
  end: string;   // HH:mm
}

export interface Service {
  id: string;
  name: string;
  duration_minutes: number;
  price: number;
  created_at: string;
  updated_at: string;
}

export interface Patient {
  id: string;
  name: string;
  phone: string;
  created_at: string;
  updated_at: string;
}

export interface Appointment {
  id: string;
  patient_id: string;
  professional_id: string;
  service_id: string;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  reminder_sent: boolean;
  created_at: string;
  updated_at: string;
}

// --- Tipos compostos para uso no frontend ---
export interface AppointmentWithRelations extends Appointment {
  patient: Patient;
  professional: Professional;
  service: Service;
}

export interface DailyAppointmentItem {
  id: string;
  patient_name: string;
  patient_phone: string;
  professional_id: string;
  professional_name: string;
  professional_specialty: string | null;
  service_id: string;
  service_name: string;
  service_duration: number;
  service_price: number;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  reminder_sent: boolean;
}

// --- Tipos de entrada (inputs) ---
export interface CreateAppointmentInput {
  patient_name: string;
  patient_phone: string;
  professional_id: string;
  service_id: string;
  start_time: string; // ISO 8601
}

export interface UpdateAppointmentInput {
  id: string;
  professional_id?: string;
  service_id?: string;
  start_time?: string;
  status?: AppointmentStatus;
}

export interface CreateProfessionalInput {
  name: string;
  specialty?: string;
  working_hours: WorkingHours;
}

export interface UpdateProfessionalInput {
  id: string;
  name?: string;
  specialty?: string;
  working_hours?: WorkingHours;
}

export interface CreateServiceInput {
  name: string;
  duration_minutes: number;
  price: number;
}

export interface UpdateServiceInput {
  id: string;
  name?: string;
  duration_minutes?: number;
  price?: number;
}

// --- Tipos de resposta da API de disponibilidade ---
export interface AvailabilitySlot {
  start: string; // ISO 8601
  end: string;   // ISO 8601
  professional_id: string;
  professional_name: string;
}

export interface AvailabilityResponse {
  date: string; // YYYY-MM-DD
  slots: AvailabilitySlot[];
}
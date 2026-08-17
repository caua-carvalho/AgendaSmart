/**
 * Parser de intenção e extração de entidades usando LLM local (Ollama).
 * Se não houver LLM local, usa fallback baseado em regras (keywords).
 * A IA NÃO inventa horários — apenas classifica e extrai entidades.
 */
import { logger } from './logger';

// Tipos de intenção suportados
export type IntentType = 'AGENDAR' | 'CANCELAR' | 'CONSULTAR' | 'SAUDACAO' | 'DESCONHECIDO';

export interface IntentResult {
  type: IntentType;
  confidence: number;
}

export interface ExtractedEntities {
  service_id?: string;
  professional_id?: string;
  date?: string; // YYYY-MM-DD
  time_preference?: string; // HH:mm
  patient_name?: string;
}

/**
 * Classifica intenção da mensagem do usuário.
 * Prioridade: LLM local (Ollama) → fallback regex.
 */
export async function classifyIntent(text: string): Promise<IntentResult> {
  // Tentar LLM local se configurado
  if (process.env.OLLAMA_URL) {
    try {
      return await classifyWithLLM(text);
    } catch (error) {
      logger.warn('Falha no LLM, usando fallback regex', { error });
    }
  }

  return classifyWithRegex(text);
}

/**
 * Classifica com LLM local (Ollama).
 */
async function classifyWithLLM(text: string): Promise<IntentResult> {
  const prompt = `Classifique a intenção desta mensagem para um sistema de agendamento de clínica.
Responda APENAS com JSON válido: {"type": "AGENDAR|CANCELAR|CONSULTAR|SAUDACAO|DESCONHECIDO", "confidence": 0.0-1.0}

Mensagem: "${text}"

Exemplos:
- "Quero agendar consulta" → {"type": "AGENDAR", "confidence": 0.95}
- "Cancelar meu agendamento" → {"type": "CANCELAR", "confidence": 0.9}
- "Que horas tem disponível amanhã?" → {"type": "CONSULTAR", "confidence": 0.9}
- "Olá" → {"type": "SAUDACAO", "confidence": 0.99}
- "Como está o tempo?" → {"type": "DESCONHECIDO", "confidence": 0.8}`;

  const response = await fetch(`${process.env.OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OLLAMA_MODEL || 'llama3.1:8b',
      prompt,
      stream: false,
      options: { temperature: 0.1, num_predict: 100 },
    }),
  });

  if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);

  const data = await response.json();
  const result = JSON.parse(data.response.trim());

  if (!['AGENDAR', 'CANCELAR', 'CONSULTAR', 'SAUDACAO', 'DESCONHECIDO'].includes(result.type)) {
    throw new Error('Tipo inválido retornado pelo LLM');
  }

  return { type: result.type, confidence: result.confidence || 0.5 };
}

/**
 * Fallback: classificação por palavras-chave (regex).
 */
function classifyWithRegex(text: string): IntentResult {
  const lower = text.toLowerCase();

  // Padrões ordenados por prioridade
  const patterns: { type: IntentType; regex: RegExp; confidence: number }[] = [
    { type: 'AGENDAR', regex: /\b(agendar|marcar|agenda|marca|consulta|horario|horário)\b/, confidence: 0.8 },
    { type: 'CANCELAR', regex: /\b(cancelar|desmarcar|desmarca|excluir|apagar)\b/, confidence: 0.85 },
    { type: 'CONSULTAR', regex: /\b(dispon[íi]vel|livre|vago|hor[aá]rios?|que horas|tem vaga)\b/, confidence: 0.75 },
    { type: 'SAUDACAO', regex: /\b(ol[aá]|oi|bom dia|boa tarde|boa noite|e[ae]|tudo bem)\b/, confidence: 0.9 },
  ];

  for (const p of patterns) {
    if (p.regex.test(lower)) {
      return { type: p.type, confidence: p.confidence };
    }
  }

  return { type: 'DESCONHECIDO', confidence: 0.5 };
}

/**
 * Extrai entidades da mensagem (serviço, data, horário, nome).
 * Prioridade: LLM local → fallback regex/NLP simples.
 */
export async function extractEntities(text: string, remoteJid: string): Promise<ExtractedEntities> {
  const entities: ExtractedEntities = {};

  // 1. Buscar serviço (pode vir do LLM ou keyword matching)
  entities.service_id = await extractServiceId(text);

  // 2. Extrair data (hoje, amanhã, dia da semana, DD/MM)
  entities.date = extractDate(text);

  // 3. Extrair preferência de horário
  entities.time_preference = extractTime(text);

  // 4. Extrair nome do paciente (heurística simples)
  entities.patient_name = extractPatientName(text);

  return entities;
}

/**
 * Extrai ID do serviço consultando o banco via keyword matching.
 * Em produção com LLM: usar embedding ou function calling.
 */
async function extractServiceId(text: string): Promise<string | undefined> {
  // Serviços conhecidos (cache simples)
  const services = await getKnownServices();
  if (!services.length) return undefined;

  const lower = text.toLowerCase();

  // Match por nome do serviço
  for (const svc of services) {
    const name = svc.name.toLowerCase();
    if (lower.includes(name)) {
      return svc.id;
    }
    // Match por palavras-chave (ex: "cardiologia" para "Consulta Cardiologia")
    const keywords = name.split(' ').filter((w) => w.length > 3);
    if (keywords.some((k) => lower.includes(k))) {
      return svc.id;
    }
  }

  return undefined;
}

let servicesCache: { id: string; name: string }[] | null = null;

async function getKnownServices() {
  if (servicesCache) return servicesCache;

  try {
    const { createAdminClient } = await import('@/lib/supabase/admin');
    const supabase = createAdminClient();
    const { data } = await supabase.from('services').select('id, name');
    servicesCache = data || [];
    return servicesCache;
  } catch {
    return [];
  }
}

/**
 * Extrai data da mensagem (suporta: hoje, amanhã, dia da semana, DD/MM, DD/MM/YYYY).
 */
function extractDate(text: string): string | undefined {
  const today = new Date();
  const lower = text.toLowerCase();

  // Palavras-chave
  if (/\bhoje\b/.test(lower)) return formatDate(today);
  if (/\bamanh[ãa]\b/.test(lower)) return formatDate(addDays(today, 1));
  if (/\bdepois de amanh[ãa]\b/.test(lower)) return formatDate(addDays(today, 2));

  // Dia da semana (próxima ocorrência)
  const weekDays: Record<string, number> = {
    domingo: 0, segunda: 1, terça: 2, terca: 2, quarta: 3, quinta: 4, sexta: 5, sábado: 6, sabado: 6,
  };
  for (const [day, num] of Object.entries(weekDays)) {
    if (new RegExp(`\\b${day}\\b`).test(lower)) {
      const daysAhead = (num - today.getDay() + 7) % 7 || 7;
      return formatDate(addDays(today, daysAhead));
    }
  }

  // Formato DD/MM ou DD/MM/YYYY
  const dateMatch = text.match(/\b(\d{1,2})[/\-](\d{1,2})(?:[/\-](\d{2,4}))?\b/);
  if (dateMatch) {
    const day = parseInt(dateMatch[1], 10);
    const month = parseInt(dateMatch[2], 10);
    const year = dateMatch[3] ? parseInt(dateMatch[3], 10) : today.getFullYear();
    const fullYear = year < 100 ? 2000 + year : year;

    // Validar data
    const d = new Date(fullYear, month - 1, day);
    if (d.getDate() === day && d.getMonth() === month - 1) {
      return formatDate(d);
    }
  }

  return undefined;
}

function formatDate(d: Date): string {
  return d.toISOString().split('T')[0];
}

function addDays(d: Date, days: number): Date {
  const nd = new Date(d);
  nd.setDate(nd.getDate() + days);
  return nd;
}

/**
 * Extrai preferência de horário (HH:mm, HHhMM, "às 14h", etc.).
 */
function extractTime(text: string): string | undefined {
  // HH:mm ou HHhMM ou HHh
  const timeMatch = text.match(/\b(\d{1,2})[:h](\d{2})?\b/);
  if (timeMatch) {
    const h = parseInt(timeMatch[1], 10);
    const m = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
    }
  }

  // "às 14h" ou "as 14"
  const asMatch = text.match(/\b[àa]s?\s*(\d{1,2})h?\b/i);
  if (asMatch) {
    const h = parseInt(asMatch[1], 10);
    if (h >= 0 && h <= 23) {
      return `${h.toString().padStart(2, '0')}:00`;
    }
  }

  return undefined;
}

/**
 * Extrai nome do paciente (heurística simples: após "para", "em nome de", etc.).
 */
function extractPatientName(text: string): string | undefined {
  const patterns = [
    /para\s+([A-ZÀ-Ÿ][a-zà-ÿ]+(?:\s+[A-ZÀ-Ÿ][a-zà-ÿ]+)+)/i,
    /em\s+nome\s+de\s+([A-ZÀ-Ÿ][a-zà-ÿ]+(?:\s+[A-ZÀ-Ÿ][a-zà-ÿ]+)+)/i,
    /nome\s+([A-ZÀ-Ÿ][a-zà-ÿ]+(?:\s+[A-ZÀ-Ÿ][a-zà-ÿ]+)+)/i,
  ];

  for (const p of patterns) {
    const match = text.match(p);
    if (match) return match[1].trim();
  }

  return undefined;
}
/**
 * Lead capture for the assistant: parse, persist, alert.
 *
 * Copy-adapted from panel/src/crm/capture.ts (MIT, Comway 2026) — same
 * honeypot contract and email shape, standalone schema prefixed
 * assistant_leads. Notification is fail-open: a lead is never lost because
 * SMTP is down.
 */
import { z } from "zod";
import { getDb } from "./db";
import { config } from "./config";
import { sendEmailSmtp } from "./smtp";

export interface LeadBody {
  nombre: string;
  email: string;
  telefono?: string | null;
  empresa?: string | null;
  mensaje?: string | null;
  motivo?: string | null;
  origen: string;
  url?: string | null;
  /** Honeypot — must stay empty. */
  website?: string | null;
}

const MAX_FIELD = 2000;

export interface ParsedLead {
  ok: boolean;
  status?: number;
  error?: string;
  data?: {
    nombre: string;
    email: string;
    telefono: string | null;
    empresa: string | null;
    mensaje: string | null;
    motivo: string | null;
    origen: string;
    url: string | null;
  };
}

function truncate(v: unknown, max = MAX_FIELD): string | null {
  if (typeof v !== "string") return null;
  // CRLF/CR flattening is part of truncation: a raw \r\n here would later be
  // interpolated into the email Subject and become an SMTP header injection.
  const t = v.replace(/[\r\n]+/g, " ").trim().slice(0, max);
  return t === "" ? null : t;
}

/** Same contract as panel crm capture: honeypot hit → silently accepted. */
export function parseLeadBody(body: unknown): ParsedLead {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 422, error: "invalid_body" };
  }
  const b = body as Record<string, unknown>;
  if (truncate(b.website) !== null) {
    return { ok: true, data: { nombre: "", email: "", telefono: null, empresa: null, mensaje: null, motivo: null, origen: "assistant", url: null } };
  }
  const nombre = truncate(b.nombre);
  const email = truncate(b.email);
  if (!nombre || !email) return { ok: false, status: 422, error: "nombre y email requeridos" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { ok: false, status: 422, error: "email invalido" };
  }
  const origen = truncate(b.origen) ?? "assistant";
  return {
    ok: true,
    data: {
      nombre,
      email,
      telefono: truncate(b.telefono),
      empresa: truncate(b.empresa),
      mensaje: truncate(b.mensaje),
      motivo: truncate(b.motivo),
      origen,
      url: truncate(b.url),
    },
  };
}

export interface LeadRow {
  id: number;
  nombre: string;
  email: string;
  telefono: string | null;
  empresa: string | null;
  mensaje: string | null;
  motivo: string | null;
  origen: string;
  url: string | null;
  notified: number;
  created_at: number;
}

export function saveLead(lead: NonNullable<ParsedLead["data"]>): number {
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO assistant_leads (nombre, email, telefono, empresa, mensaje, motivo, origen, url, notified, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(
      lead.nombre,
      lead.email,
      lead.telefono ?? '',
      lead.empresa ?? '',
      lead.mensaje ?? '',
      lead.motivo ?? '',
      lead.origen,
      lead.url ?? '',
      Date.now()
    );
  return Number(info.lastInsertRowid);
}

export function listLeads(limit = 50, offset = 0): LeadRow[] {
  const db = getDb();
  return db
    .prepare("SELECT * FROM assistant_leads ORDER BY created_at DESC LIMIT ? OFFSET ?")
    .all(limit, offset) as unknown as LeadRow[];
}

const zLead = z.object({ nombre: z.string(), email: z.string(), telefono: z.string().nullable(), empresa: z.string().nullable(), mensaje: z.string().nullable(), motivo: z.string().nullable(), origen: z.string(), url: z.string().nullable() });

export function buildLeadEmail(lead: z.infer<typeof zLead>): { subject: string; text: string } {
  const subject = `[Comway AI] Lead: ${lead.nombre}${lead.empresa ? ` (${lead.empresa})` : ""}`;
  const lines = [
    "Nuevo lead capturado por el asistente AI-First de www.comway.com.ar.",
    "",
    `Nombre:   ${lead.nombre}`,
    `Email:    ${lead.email}`,
    lead.telefono ? `Telefono: ${lead.telefono}` : "Telefono: -",
    lead.empresa ? `Empresa:  ${lead.empresa}` : "Empresa:  -",
    lead.motivo ? `Motivo:   ${lead.motivo}` : "Motivo:   -",
    `Origen:   ${lead.origen}`,
    lead.url ? `URL:      ${lead.url}` : "",
    "",
    lead.mensaje ? `Mensaje:\n${lead.mensaje}` : "Mensaje:  -",
    "",
    "-- Comway AI-First assistant (CW-145)",
  ].filter((l) => l !== "");
  return { subject, text: lines.join("\n") };
}

type Mailer = (mail: { to: string; subject: string; text: string }) => Promise<boolean>;
let mailerOverride: Mailer | null = null;

/** Test seam: replaces the SMTP send without touching child_process. */
export function __setMailerForTest(fn: Mailer | null): void {
  mailerOverride = fn;
}

async function sendNotification(to: string, subject: string, text: string): Promise<boolean> {
  if (mailerOverride) return mailerOverride({ to, subject, text });
  try {
    await sendEmailSmtp(config.smtp, to, subject, text);
    return true;
  } catch {
    return false;
  }
}

/** Fire-and-forget best effort. Returns true when the alert was accepted. */
export async function notifyLead(lead: z.infer<typeof zLead>): Promise<boolean> {
  const to = config.leadRecipients;
  if (to.length === 0) return false;
  try {
    const mail = buildLeadEmail(lead);
    const ok = await sendNotification(to[0], mail.subject, mail.text);
    return ok;
  } catch {
    return false;
  }
}

export function markNotified(id: number): void {
  getDb().prepare("UPDATE assistant_leads SET notified = 1 WHERE id = ?").run(id);
}

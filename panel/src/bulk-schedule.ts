import type { PublicationChannel } from './db';

export interface BulkScheduleRow {
  title: string;
  content: string;
  channel: PublicationChannel;
  scheduled_at: string;
  status: 'pending' | 'approved' | 'rejected' | 'published';
  image_url: string | null;
  tags: string[] | null;
  content_type: 'post' | 'article';
}

export interface BulkScheduleError {
  row: number;
  field: string;
  message: string;
}

export interface BulkScheduleResult {
  rows: BulkScheduleRow[];
  errors: BulkScheduleError[];
}

export const BULK_SCHEDULE_CHANNELS: PublicationChannel[] = [
  'blog',
  'linkedin_personal',
  'linkedin_page',
  'linkedin_community',
  'twitter',
  'facebook_page',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'google_business',
];

export const BULK_SCHEDULE_TEMPLATE = `title,content,channel,scheduled_at,status,image_url,tags,content_type
"Ejemplo de post","Contenido del post para LinkedIn en español neutro y profesional.","linkedin_personal","2026-08-10T09:00:00Z","pending","https://ejemplo.com/imagen.jpg","tecnología,ingeniería","post"
"Ejemplo de artículo","Contenido más largo que se publicará como artículo de blog. Incluye subtítulos y formato Markdown.","blog","2026-08-11T10:00:00Z","pending","","blog,ia","article"`;

export const MAX_BULK_SCHEDULE_ROWS = 500;

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function unquoteCell(value: string): string {
  return value.replace(/^"|"$/g, '').replace(/""/g, '"');
}

function parseTags(raw: string): string[] | null {
  if (!raw || !raw.trim()) return null;
  return raw
    .split(/[,;]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function isValidISODateTime(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?/.test(value)) return false;
  const d = new Date(value);
  return !isNaN(d.getTime());
}

export function parseBulkScheduleCsv(csvText: string): BulkScheduleResult {
  const lines = csvText.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) {
    return { rows: [], errors: [{ row: 0, field: 'csv', message: 'El archivo CSV está vacío' }] };
  }

  const headers = parseCsvLine(lines[0]).map((h) => unquoteCell(h).toLowerCase().trim());
  const required = ['title', 'content', 'channel', 'scheduled_at'];
  const missing = required.filter((r) => !headers.includes(r));
  if (missing.length > 0) {
    return {
      rows: [],
      errors: [{ row: 1, field: 'headers', message: `Faltan columnas obligatorias: ${missing.join(', ')}` }],
    };
  }

  const getIndex = (name: string) => headers.indexOf(name);
  const rows: BulkScheduleRow[] = [];
  const errors: BulkScheduleError[] = [];

  for (let i = 1; i < lines.length; i++) {
    const rowNum = i + 1;
    if (rows.length >= MAX_BULK_SCHEDULE_ROWS) {
      errors.push({
        row: rowNum,
        field: 'csv',
        message: `Límite de ${MAX_BULK_SCHEDULE_ROWS} filas por archivo excedido`,
      });
      break;
    }

    const cells = parseCsvLine(lines[i]).map(unquoteCell);
    const title = cells[getIndex('title')] || '';
    const content = cells[getIndex('content')] || '';
    const channel = (cells[getIndex('channel')] || '').trim().toLowerCase() as PublicationChannel;
    const scheduledAt = cells[getIndex('scheduled_at')] || '';
    const statusRaw = (cells[getIndex('status')] || 'pending').trim().toLowerCase();
    const imageUrl = cells[getIndex('image_url')] || '';
    const tagsRaw = cells[getIndex('tags')] || '';
    const contentTypeRaw = (cells[getIndex('content_type')] || '').trim().toLowerCase();

    if (!title.trim()) {
      errors.push({ row: rowNum, field: 'title', message: 'El título es obligatorio' });
    }
    if (!content.trim()) {
      errors.push({ row: rowNum, field: 'content', message: 'El contenido es obligatorio' });
    }
    if (!channel) {
      errors.push({ row: rowNum, field: 'channel', message: 'El canal es obligatorio' });
    } else if (!BULK_SCHEDULE_CHANNELS.includes(channel)) {
      errors.push({ row: rowNum, field: 'channel', message: `Canal no válido: ${channel}` });
    }
    if (!scheduledAt.trim()) {
      errors.push({ row: rowNum, field: 'scheduled_at', message: 'La fecha de programación es obligatoria' });
    } else if (!isValidISODateTime(scheduledAt)) {
      errors.push({
        row: rowNum,
        field: 'scheduled_at',
        message: 'Formato de fecha inválido. Usá ISO 8601, ej: 2026-08-10T09:00:00Z',
      });
    }

    const validStatuses = ['pending', 'approved', 'rejected', 'published'];
    const status = (validStatuses.includes(statusRaw) ? statusRaw : 'pending') as BulkScheduleRow['status'];

    let contentType: 'post' | 'article';
    if (contentTypeRaw === 'post' || contentTypeRaw === 'article') {
      contentType = contentTypeRaw;
    } else {
      contentType = content.trim().length > 1000 ? 'article' : 'post';
    }

    if (errors.some((e) => e.row === rowNum)) continue;

    rows.push({
      title: title.trim(),
      content: content.trim(),
      channel,
      scheduled_at: new Date(scheduledAt).toISOString(),
      status,
      image_url: imageUrl.trim() || null,
      tags: parseTags(tagsRaw),
      content_type: contentType,
    });
  }

  return { rows, errors };
}

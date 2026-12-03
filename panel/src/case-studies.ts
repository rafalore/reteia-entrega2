import { db } from './db';

export interface CaseStudy {
  id: number;
  title: string;
  client_name: string;
  industry: string | null;
  challenge: string;
  solution: string;
  results_json: string;
  quote: string | null;
  author: string | null;
  role: string | null;
  logo_url: string | null;
  featured: number;
  country: 'ar' | 'py' | 'both';
  created_at: string;
  updated_at: string;
}

export interface CaseStudyInput {
  title: string;
  client_name: string;
  industry?: string | null;
  challenge?: string;
  solution?: string;
  results?: string[];
  quote?: string | null;
  author?: string | null;
  role?: string | null;
  logo_url?: string | null;
  featured?: boolean | number;
  country?: 'ar' | 'py' | 'both';
}

function normalizeResults(results?: string[]): string {
  return JSON.stringify(results ?? []);
}

function normalizeFeatured(featured?: boolean | number): number {
  if (featured === true) return 1;
  if (featured === false) return 0;
  if (typeof featured === 'number') return featured ? 1 : 0;
  return 0;
}

export function createCaseStudy(input: CaseStudyInput): CaseStudy {
  const result = db.prepare(`
    INSERT INTO case_studies (
      title, client_name, industry, challenge, solution, results_json,
      quote, author, role, logo_url, featured, country
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.title,
    input.client_name,
    input.industry ?? null,
    input.challenge ?? '',
    input.solution ?? '',
    normalizeResults(input.results),
    input.quote ?? null,
    input.author ?? null,
    input.role ?? null,
    input.logo_url ?? null,
    normalizeFeatured(input.featured),
    input.country ?? 'both'
  );
  return getCaseStudyById(Number(result.lastInsertRowid))!;
}

export function getCaseStudyById(id: number): CaseStudy | undefined {
  const row = db.prepare('SELECT * FROM case_studies WHERE id = ?').get(id);
  return (row ?? undefined) as CaseStudy | undefined;
}

export interface ListCaseStudiesOptions {
  featured?: boolean;
  country?: 'ar' | 'py' | 'both';
  search?: string;
  limit?: number;
  offset?: number;
}

export function listCaseStudies(options: ListCaseStudiesOptions = {}): { caseStudies: CaseStudy[]; total: number } {
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (options.featured === true) {
    conditions.push('featured = 1');
  } else if (options.featured === false) {
    conditions.push('featured = 0');
  }

  if (options.country && options.country !== 'both') {
    conditions.push('(country = ? OR country = \'both\')');
    params.push(options.country);
  }

  if (options.search) {
    conditions.push('(title LIKE ? OR client_name LIKE ? OR industry LIKE ?)');
    const like = `%${options.search}%`;
    params.push(like, like, like);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const total = (db.prepare(`SELECT COUNT(*) as c FROM case_studies ${where}`).get(...params) as { c: number }).c;

  let sql = `SELECT * FROM case_studies ${where} ORDER BY featured DESC, created_at DESC`;
  const limitParams: (string | number)[] = [];
  if (typeof options.limit === 'number') {
    sql += ' LIMIT ?';
    limitParams.push(options.limit);
    if (typeof options.offset === 'number') {
      sql += ' OFFSET ?';
      limitParams.push(options.offset);
    }
  }

  const caseStudies = db.prepare(sql).all(...params, ...limitParams) as CaseStudy[];
  return { caseStudies, total };
}

export function listFeaturedCaseStudies(country?: 'ar' | 'py' | 'both', limit = 6): CaseStudy[] {
  const { caseStudies } = listCaseStudies({ featured: true, country, limit });
  return caseStudies;
}

export function updateCaseStudy(id: number, input: Partial<CaseStudyInput>): CaseStudy | undefined {
  const existing = getCaseStudyById(id);
  if (!existing) return undefined;

  db.prepare(`
    UPDATE case_studies SET
      title = COALESCE(?, title),
      client_name = COALESCE(?, client_name),
      industry = COALESCE(?, industry),
      challenge = COALESCE(?, challenge),
      solution = COALESCE(?, solution),
      results_json = COALESCE(?, results_json),
      quote = COALESCE(?, quote),
      author = COALESCE(?, author),
      role = COALESCE(?, role),
      logo_url = COALESCE(?, logo_url),
      featured = COALESCE(?, featured),
      country = COALESCE(?, country),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    input.title ?? null,
    input.client_name ?? null,
    input.industry !== undefined ? input.industry : null,
    input.challenge ?? null,
    input.solution ?? null,
    input.results !== undefined ? normalizeResults(input.results) : null,
    input.quote !== undefined ? input.quote : null,
    input.author !== undefined ? input.author : null,
    input.role !== undefined ? input.role : null,
    input.logo_url !== undefined ? input.logo_url : null,
    input.featured !== undefined ? normalizeFeatured(input.featured) : null,
    input.country ?? null,
    id
  );

  return getCaseStudyById(id);
}

export function deleteCaseStudy(id: number): boolean {
  const existing = getCaseStudyById(id);
  if (!existing) return false;
  db.prepare('DELETE FROM case_studies WHERE id = ?').run(id);
  return true;
}

export function parseCaseStudyResults(caseStudy: CaseStudy): string[] {
  try {
    const parsed = JSON.parse(caseStudy.results_json);
    if (Array.isArray(parsed)) return parsed.filter((r): r is string => typeof r === 'string');
  } catch {
    // ignore
  }
  return [];
}

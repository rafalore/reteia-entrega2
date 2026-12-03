import { execFileSync } from 'child_process';

/** ssh option list as an argv array (no shell). Extra options are split on whitespace; none may smuggle a host. */
function sshArgs(keyPath: string, extra: string | null | undefined, timeout = false): string[] {
  const base = ['-i', keyPath, '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=accept-new'];
  if (timeout) base.push('-o', 'ConnectTimeout=10');
  return [...base, ...String(extra || '').split(/\s+/).filter(Boolean)];
}
/** Reject values that would be parsed as an option by ssh/rsync/curl (argument injection). */
const notOption = (v: string, what: string) => { if (v.startsWith('-')) throw new Error(`${what} inválido`); return v; };
import { resolve, isAbsolute, relative } from 'path';
import { existsSync, mkdirSync, cpSync } from 'fs';
import { config } from './config';
import { logger } from './logger';
import { saveBlogPost, updateBlogPost, deleteBlogPost, listBlogPosts, getBlogPost, type BlogPostData } from './blog';
import {
  getWebsite,
  getWebsiteBySlug,
  listWebsites,
  type Website,
} from './db';

export interface WebsiteTestResult {
  ok: boolean;
  message: string;
}

export interface WebsiteDeployResult {
  success: boolean;
  output: string;
  error?: string;
}

function isMock(): boolean {
  return process.env.MOCK_BUILD_DEPLOY === '1';
}

function resolveSiteRoot(website?: Website): string {
  const base = config.siteRoot;
  if (!website?.local_source_path) return base;
  const source = website.local_source_path;
  const resolved = isAbsolute(source) ? resolve(source) : resolve(base, source);
  return resolved;
}

export function isPathInsideSiteRoot(targetPath: string, website?: Website): boolean {
  const root = resolveSiteRoot(website);
  const resolved = isAbsolute(targetPath) ? resolve(targetPath) : resolve(root, targetPath);
  const rel = relative(root, resolved);
  if (rel.startsWith('..') || rel === '..' || rel === '') {
    return resolved === root;
  }
  return true;
}

function validateLocalSourcePath(website: Website): { ok: boolean; error?: string; path?: string } {
  const root = resolveSiteRoot();
  const source = website.local_source_path || '';
  const resolved = source ? (isAbsolute(source) ? resolve(source) : resolve(root, source)) : root;
  if (!isPathInsideSiteRoot(resolved, website)) {
    return { ok: false, error: `local_source_path escapa del siteRoot: ${resolved}` };
  }
  return { ok: true, path: resolved };
}

export function getWebsiteByIdOrSlug(idOrSlug: number | string): Website | undefined {
  if (typeof idOrSlug === 'number') return getWebsite(idOrSlug);
  const bySlug = getWebsiteBySlug(idOrSlug);
  if (bySlug) return bySlug;
  const numeric = parseInt(idOrSlug, 10);
  if (!isNaN(numeric)) return getWebsite(numeric);
  return undefined;
}

export function listActiveWebsites(): Website[] {
  return listWebsites(true);
}

export function websiteSourceDir(website: Website): string {
  const { path } = validateLocalSourcePath(website);
  return path || resolveSiteRoot(website);
}

export async function testConnection(websiteId: number | string): Promise<WebsiteTestResult> {
  const website = getWebsiteByIdOrSlug(websiteId);
  if (!website) return { ok: false, message: 'Sitio web no encontrado' };
  if (!website.is_active) return { ok: false, message: 'Sitio web inactivo' };

  if (isMock()) {
    return { ok: true, message: `[MOCK] Conexión simulada OK para ${website.name}` };
  }

  if (website.deploy_method === 'ssh_rsync') {
    if (!website.ssh_host) return { ok: false, message: 'Falta ssh_host' };
    if (!website.ssh_key_path) return { ok: false, message: 'Falta ssh_key_path' };
    if (!existsSync(website.ssh_key_path)) return { ok: false, message: `No existe el archivo de clave SSH: ${website.ssh_key_path}` };
    const remote = website.ssh_user ? `${website.ssh_user}@${website.ssh_host}` : website.ssh_host;
    try {
      const out = execFileSync('ssh', [...sshArgs(website.ssh_key_path, website.ssh_opts_extra, true), notOption(remote, 'host'), 'echo ok'], { encoding: 'utf-8', timeout: 30_000, stdio: 'pipe' });
      return { ok: true, message: `Conexión SSH OK: ${out.trim()}` };
    } catch (err: any) {
      return { ok: false, message: `Error SSH: ${err.message}` };
    }
  }

  if (website.deploy_method === 'local') {
    const validation = validateLocalSourcePath(website);
    if (!validation.ok) return { ok: false, message: validation.error! };
    if (!existsSync(validation.path!)) {
      return { ok: false, message: `El path local no existe: ${validation.path}` };
    }
    return { ok: true, message: `Path local accesible: ${validation.path}` };
  }

  if (website.deploy_method === 'webhook') {
    if (!website.webhook_url) return { ok: false, message: 'Falta webhook_url' };
    try {
      const res = await fetch(website.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'test', website_id: website.id, slug: website.slug }),
      });
      const text = await res.text().catch(() => '');
      if (res.ok) return { ok: true, message: `Webhook respondió ${res.status}: ${text.slice(0, 200)}` };
      return { ok: false, message: `Webhook respondió ${res.status}: ${text.slice(0, 200)}` };
    } catch (err: any) {
      return { ok: false, message: `Error webhook: ${err.message}` };
    }
  }

  return { ok: false, message: 'Método de deploy no soportado' };
}

export async function deployToWebsite(
  websiteId: number | string,
  _targets?: string[]
): Promise<WebsiteDeployResult> {
  const website = getWebsiteByIdOrSlug(websiteId);
  if (!website) return { success: false, output: '', error: 'Sitio web no encontrado' };
  if (!website.is_active) return { success: false, output: '', error: 'Sitio web inactivo' };

  if (isMock()) {
    return { success: true, output: `[MOCK] Deploy simulado a ${website.name}` };
  }

  const validation = validateLocalSourcePath(website);
  if (!validation.ok) return { success: false, output: '', error: validation.error };
  const sourceDir = validation.path!;

  if (website.deploy_method === 'ssh_rsync') {
    if (!website.ssh_host || !website.ssh_key_path || !website.remote_path) {
      return { success: false, output: '', error: 'Faltan ssh_host, ssh_key_path o remote_path' };
    }
    if (!existsSync(website.ssh_key_path)) {
      return { success: false, output: '', error: `No existe el archivo de clave SSH: ${website.ssh_key_path}` };
    }
    const remote = website.ssh_user ? `${website.ssh_user}@${website.ssh_host}` : website.ssh_host;
    const logs: string[] = [`=== Deploy ${website.name} ===`];
    try {
      // argv arrays, no shell: configured paths/hosts can never run as shell code.
      const out = execFileSync(
        'rsync',
        ['-e', ['ssh', ...sshArgs(website.ssh_key_path, website.ssh_opts_extra)].join(' '), '-av', '--exclude=.env', `${sourceDir}/`, `${notOption(remote, 'host')}:${website.remote_path}`],
        { cwd: config.siteRoot, encoding: 'utf-8', timeout: 300_000, stdio: 'pipe' }
      );
      logs.push(out.slice(-2000));
      if (website.verify_url) {
        if (!/^https?:\/\//i.test(website.verify_url)) throw new Error('verify_url debe ser http(s)');
        const code = execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '--', website.verify_url], { encoding: 'utf-8' });
        logs.push(`${website.name} → HTTP ${code}`);
      }
      return { success: true, output: logs.join('\n') };
    } catch (err: any) {
      return { success: false, output: logs.join('\n') + '\n' + (err.stdout?.slice(-2000) || ''), error: err.message };
    }
  }

  if (website.deploy_method === 'local') {
    if (!website.remote_path) return { success: false, output: '', error: 'Falta remote_path para deploy local' };
    try {
      mkdirSync(website.remote_path, { recursive: true });
      cpSync(sourceDir, website.remote_path, { recursive: true, force: true, dereference: true });
      return { success: true, output: `[Local] Copiado ${sourceDir} → ${website.remote_path}` };
    } catch (err: any) {
      return { success: false, output: '', error: err.message };
    }
  }

  if (website.deploy_method === 'webhook') {
    if (!website.webhook_url) return { success: false, output: '', error: 'Falta webhook_url' };
    try {
      const res = await fetch(website.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'deploy', website_id: website.id, slug: website.slug }),
      });
      const text = await res.text().catch(() => '');
      if (res.ok) return { success: true, output: `Webhook ${website.name} → ${res.status}: ${text.slice(0, 500)}` };
      return { success: false, output: '', error: `Webhook ${website.name} → ${res.status}: ${text.slice(0, 500)}` };
    } catch (err: any) {
      return { success: false, output: '', error: err.message };
    }
  }

  return { success: false, output: '', error: 'Método de deploy no soportado' };
}

export async function publishBlogToWebsite(
  websiteId: number | string,
  draft: BlogPostData
): Promise<{ success: boolean; path?: string; error?: string }> {
  const website = getWebsiteByIdOrSlug(websiteId);
  if (!website) return { success: false, error: 'Sitio web no encontrado' };
  if (!website.is_active) return { success: false, error: 'Sitio web inactivo' };

  const validation = validateLocalSourcePath(website);
  if (!validation.ok) return { success: false, error: validation.error };
  const siteRoot = validation.path!;

  if (!existsSync(siteRoot)) {
    return { success: false, error: `El path del sitio no existe: ${siteRoot}` };
  }

  const result = saveBlogPost(draft, siteRoot);
  if (!result.success) return { success: false, error: result.error };
  return { success: true, path: result.path };
}

export { saveBlogPost, updateBlogPost, deleteBlogPost, listBlogPosts, getBlogPost };

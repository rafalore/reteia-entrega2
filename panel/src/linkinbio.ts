import { mkdirSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { config } from './config';
import { getBrand, type BrandSettings } from './brand';
import { websiteSourceDir } from './websites';
import { listBlogPosts, type BlogPost } from './blog';
import type { LinkInBioPage } from './db';

export interface LinkInBioLink {
  text: string;
  url: string;
  icon?: string;
  order: number;
  active: boolean;
}

export interface SocialLink {
  network: string;
  url: string;
  icon?: string;
}

export interface LinkInBioTheme {
  mode?: 'dark' | 'light' | 'auto';
  background?: string;
  foreground?: string;
  accent?: string;
  card?: string;
  border?: string;
  buttonRadius?: string;
  avatarRadius?: string;
  font?: string;
}

export interface LinkInBioRecentPost {
  title: string;
  url: string;
  date: string;
  excerpt?: string;
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_SLUGS = new Set(['admin', 'api', 'static', 'blog', 'generated', 'links', 'bio']);

export function validateSlug(slug: string): { ok: boolean; error?: string } {
  const trimmed = String(slug || '').trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, error: 'El slug es obligatorio.' };
  }
  if (trimmed.length > 64) {
    return { ok: false, error: 'El slug no puede tener más de 64 caracteres.' };
  }
  if (!SLUG_REGEX.test(trimmed)) {
    return { ok: false, error: 'El slug solo puede contener minúsculas, números y guiones.' };
  }
  if (RESERVED_SLUGS.has(trimmed)) {
    return { ok: false, error: 'Ese slug está reservado.' };
  }
  return { ok: true };
}

function isLightColor(hex: string | undefined): boolean {
  if (!hex) return false;
  const sanitized = hex.replace('#', '');
  const full = sanitized.length === 3
    ? sanitized.split('').map(c => c + c).join('')
    : sanitized;
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return (r * 0.299 + g * 0.587 + b * 0.114) > 186;
}

export function getDefaultTheme(brand: BrandSettings): LinkInBioTheme {
  const isLight = isLightColor(brand.primary_color);
  return {
    mode: isLight ? 'light' : 'dark',
    background: brand.primary_color,
    foreground: brand.text_color,
    accent: brand.accent_color,
    card: brand.secondary_color,
    border: `${brand.accent_color}30`,
    buttonRadius: '12px',
    avatarRadius: '50%',
    font: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  };
}

function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hexToRgba(hex: string | undefined, alpha: number): string {
  if (!hex) return `rgba(0,0,0,${alpha})`;
  const sanitized = hex.replace('#', '');
  const full = sanitized.length === 3
    ? sanitized.split('').map(c => c + c).join('')
    : sanitized;
  if (full.length !== 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function socialIcon(network: string): string {
  const n = network.toLowerCase();
  const icons: Record<string, string> = {
    linkedin: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/></svg>',
    twitter: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
    x: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
    facebook: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
    instagram: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>',
    bluesky: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.599.915 2.55c-.643.945-.835 2.14-.502 3.448.335 1.317 1.13 2.793 2.1 4.107.967 1.31 2.193 2.6 3.336 3.454 1.15.86 2.308 1.372 3.135 1.586.835.217 1.574.134 2.018-.206.445-.34.684-.878.684-1.553 0-.674-.239-1.212-.684-1.552-.444-.34-1.183-.423-2.018-.206-.827.214-1.985.726-3.135 1.586-1.143.854-2.369 2.144-3.336 3.454-.97 1.314-1.765 2.79-2.1 4.107-.333 1.308-.141 2.503.502 3.448.646.951 1.651 1.606 3.287.745 2.752-1.942 5.711-5.881 6.798-7.995 1.087 2.114 4.046 6.053 6.798 7.995 1.636.861 2.641.206 3.287-.745.643-.945.835-2.14.502-3.448-.335-1.317-1.13-2.793-2.1-4.107-.967-1.31-2.193-2.6-3.336-3.454-1.15-.86-2.308-1.372-3.135-1.586-.835-.217-1.574-.134-2.018.206-.445.34-.684.878-.684 1.553 0 .674.239 1.212.684 1.552.444.34 1.183.423 2.018.206.827-.214 1.985-.726 3.135-1.586 1.143-.854 2.369-2.144 3.336-3.454.97-1.314 1.765-2.79 2.1-4.107.333-1.308.141-2.503-.502-3.448-.646-.951-1.651-1.606-3.287-.745-2.752 1.942-5.711 5.881-6.798 7.995z"/></svg>',
    tiktok: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52V6.74a4.94 4.94 0 0 1-1.04-.05z"/></svg>',
    pinterest: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M12 0C5.373 0 0 5.373 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738.098.119.112.224.083.345l-.333 1.36c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.889-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.398 2.967 7.398 6.931 0 4.136-2.607 7.464-6.227 7.464-1.216 0-2.359-.632-2.75-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0z"/></svg>',
    youtube: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
    threads: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 17c-2.76 0-5-2.24-5-5s2.24-5 5-5c1.3 0 2.49.5 3.38 1.32l-1.34 1.34C13.46 10.88 12.76 10.6 12 10.6c-1.88 0-3.4 1.52-3.4 3.4s1.52 3.4 3.4 3.4c.76 0 1.46-.28 2.04-.76l1.34 1.34C14.49 18.5 13.3 19 12 19z"/></svg>',
    whatsapp: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"/></svg>',
    github: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>',
    website: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    email: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
  };
  return icons[n] || icons.website;
}

function renderSocialIcon(link: SocialLink): string {
  if (link.icon) {
    const isUrl = /^https?:\/\//.test(link.icon);
    if (isUrl) {
      return `<img src="${escapeHtml(link.icon)}" alt="${escapeHtml(link.network)}" style="width:22px;height:22px;object-fit:contain;">`;
    }
    return escapeHtml(link.icon);
  }
  return socialIcon(link.network);
}

function defaultAvatar(brand: BrandSettings): string {
  const logo = brand.logo_path || '';
  if (logo.startsWith('public/')) return logo.replace(/^public\//, '/static/');
  if (logo.startsWith('/public/')) return logo.replace(/^\/public\//, '/static/');
  return logo;
}

export function generateLinkInBioHtml(
  page: LinkInBioPage,
  brand: BrandSettings,
  socialLinks?: SocialLink[],
  recentPosts?: LinkInBioRecentPost[]
): string {
  const defaultTheme = getDefaultTheme(brand);
  const theme: LinkInBioTheme = { ...defaultTheme, ...(page.theme || {}) };
  const links = (page.links || [])
    .filter(l => l.active !== false)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const socials = socialLinks || [];
  const avatarUrl = page.avatar_url || defaultAvatar(brand);
  const title = page.title || brand.company_name || 'Link in Bio';
  const subtitle = page.subtitle || brand.slogan || '';
  const mode = theme.mode || 'auto';

  const bg = theme.background || defaultTheme.background;
  const fg = theme.foreground || defaultTheme.foreground;
  const accent = theme.accent || defaultTheme.accent;
  const card = theme.card || defaultTheme.card;
  const border = theme.border || defaultTheme.border;
  const btnRadius = theme.buttonRadius || '12px';
  const avatarRadius = theme.avatarRadius || '50%';
  const font = theme.font || defaultTheme.font;

  const accentRgba = hexToRgba(accent, 0.15);
  const fgMuted = hexToRgba(fg, 0.72);

  const socialHtml = socials.length && page.show_social_icons
    ? `<div class="social" role="list" aria-label="Redes sociales">
        ${socials.map(s => `
          <a class="social-link" href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" role="listitem" aria-label="${escapeHtml(s.network)}">
            ${renderSocialIcon(s)}
          </a>
        `).join('')}
      </div>`
    : '';

  const linksHtml = links.length
    ? `<nav class="links" aria-label="Enlaces">
        ${links.map(l => `
          <a class="link-card" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" style="border-color:${border}">
            <span class="link-icon" aria-hidden="true">${l.icon ? escapeHtml(l.icon) : '→'}</span>
            <span class="link-text">${escapeHtml(l.text)}</span>
          </a>
        `).join('')}
      </nav>`
    : `<p class="empty" style="color:${fgMuted}">Aún no hay enlaces configurados.</p>`;

  const postsHtml = page.show_recent_posts && recentPosts && recentPosts.length
    ? `<section class="recent-posts" aria-labelledby="recent-posts-heading">
        <h2 id="recent-posts-heading">Publicaciones recientes</h2>
        <div class="posts-list">
          ${recentPosts.map(p => `
            <article class="post-card">
              <a href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">
                <h3>${escapeHtml(p.title)}</h3>
                ${p.excerpt ? `<p style="color:${fgMuted}">${escapeHtml(p.excerpt)}</p>` : ''}
                <time datetime="${escapeHtml(p.date)}">${escapeHtml(p.date)}</time>
              </a>
            </article>
          `).join('')}
        </div>
      </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="es" data-mode="${escapeHtml(mode)}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(subtitle)}">
  <link rel="icon" href="${escapeHtml(brand.favicon_path || '/static/favicon.svg')}">
  <style>
    :root {
      --bg: ${escapeHtml(bg)};
      --fg: ${escapeHtml(fg)};
      --accent: ${escapeHtml(accent)};
      --card: ${escapeHtml(card)};
      --border: ${escapeHtml(border)};
      --accent-soft: ${accentRgba};
      --muted: ${fgMuted};
      --radius: ${escapeHtml(btnRadius)};
      --avatar-radius: ${escapeHtml(avatarRadius)};
      --font: ${escapeHtml(font)};
    }
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      font-family: var(--font);
      background: var(--bg);
      color: var(--fg);
      min-height: 100vh;
      display: flex;
      justify-content: center;
      padding: 24px 16px 48px;
      line-height: 1.5;
    }
    main {
      width: 100%;
      max-width: 480px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 20px;
    }
    .avatar {
      width: 112px;
      height: 112px;
      border-radius: var(--avatar-radius);
      object-fit: cover;
      border: 2px solid var(--border);
      background: var(--card);
      box-shadow: 0 8px 24px rgba(0,0,0,0.18);
    }
    .avatar-placeholder {
      width: 112px;
      height: 112px;
      border-radius: var(--avatar-radius);
      border: 2px solid var(--border);
      background: var(--card);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 42px;
      color: var(--muted);
    }
    .header { text-align: center; width: 100%; }
    .header h1 { margin: 0 0 6px; font-size: 1.55rem; font-weight: 700; }
    .header p { margin: 0; color: var(--muted); font-size: 0.95rem; }
    .social {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 12px;
      width: 100%;
    }
    .social-link {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: var(--card);
      color: var(--fg);
      border: 1px solid var(--border);
      text-decoration: none;
      transition: transform .15s ease, border-color .15s ease, color .15s ease;
    }
    .social-link:hover, .social-link:focus {
      transform: translateY(-2px);
      border-color: var(--accent);
      color: var(--accent);
      outline: none;
    }
    .links { width: 100%; display: flex; flex-direction: column; gap: 12px; }
    .link-card {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 18px;
      border-radius: var(--radius);
      background: var(--card);
      border: 1px solid var(--border);
      color: var(--fg);
      text-decoration: none;
      font-weight: 500;
      transition: transform .12s ease, border-color .12s ease, box-shadow .12s ease;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    }
    .link-card:hover, .link-card:focus {
      transform: translateY(-2px);
      border-color: var(--accent);
      box-shadow: 0 6px 16px rgba(0,0,0,0.14);
      outline: none;
    }
    .link-icon {
      width: 24px;
      height: 24px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--accent);
      flex-shrink: 0;
    }
    .link-text { flex: 1; }
    .empty { text-align: center; width: 100%; margin: 8px 0; }
    .recent-posts { width: 100%; }
    .recent-posts h2 { font-size: 1.05rem; margin: 8px 0 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .posts-list { display: flex; flex-direction: column; gap: 10px; }
    .post-card {
      border-radius: var(--radius);
      background: var(--card);
      border: 1px solid var(--border);
      overflow: hidden;
      transition: border-color .12s ease;
    }
    .post-card:hover { border-color: var(--accent); }
    .post-card a {
      display: block;
      padding: 14px 16px;
      color: var(--fg);
      text-decoration: none;
    }
    .post-card h3 { margin: 0 0 6px; font-size: 1rem; }
    .post-card p { margin: 0 0 8px; font-size: 0.88rem; line-height: 1.45; }
    .post-card time { font-size: 0.78rem; color: var(--muted); }
    .footer {
      margin-top: 8px;
      font-size: 0.78rem;
      color: var(--muted);
      text-align: center;
    }
    @media (prefers-color-scheme: light) {
      html[data-mode="auto"] body { background: var(--bg); color: var(--fg); }
    }
    @media (max-width: 360px) {
      .avatar, .avatar-placeholder { width: 96px; height: 96px; }
      .header h1 { font-size: 1.35rem; }
    }
  </style>
</head>
<body>
  <main>
    ${avatarUrl
      ? `<img class="avatar" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(title)}">`
      : `<div class="avatar-placeholder" aria-hidden="true">${escapeHtml(title.slice(0, 1).toUpperCase())}</div>`}
    <header class="header">
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
    </header>
    ${socialHtml}
    ${linksHtml}
    ${postsHtml}
    <footer class="footer">
      ${brand.company_data ? escapeHtml(brand.company_data) : ''}
    </footer>
  </main>
</body>
</html>`;
}

export interface DeployLinkInBioResult {
  success: boolean;
  path: string;
  output: string;
  error?: string;
}

function blogPostToRecent(post: BlogPost): LinkInBioRecentPost {
  return {
    title: post.title,
    url: `/blog/${post.slug}`,
    date: post.pubDate,
    excerpt: post.description,
  };
}

export function deployLinkInBioPage(
  page: LinkInBioPage,
  websiteId?: number
): DeployLinkInBioResult {
  const slugCheck = validateSlug(page.slug);
  if (!slugCheck.ok) {
    return { success: false, path: '', output: '', error: slugCheck.error };
  }

  let siteRoot = config.siteRoot;
  if (websiteId) {
    try {
      const { getWebsite } = require('./db');
      const website = getWebsite(websiteId);
      if (website) {
        siteRoot = websiteSourceDir(website);
      }
    } catch (err: any) {
      return { success: false, path: '', output: '', error: `Error resolviendo sitio web: ${err.message}` };
    }
  }

  const deployDir = resolve(siteRoot, 'public', 'bio', page.slug);
  const deployPath = resolve(deployDir, 'index.html');

  let recentPosts: LinkInBioRecentPost[] | undefined;
  if (page.show_recent_posts) {
    try {
      const posts = listBlogPosts(siteRoot)
        .filter(p => !p.draft)
        .slice(0, 3)
        .map(blogPostToRecent);
      recentPosts = posts.length ? posts : undefined;
    } catch (err: any) {
      // Si no hay blog configurado, continuar sin posts recientes.
    }
  }

  const brand = getBrand();
  const html = generateLinkInBioHtml(page, brand, page.social_links, recentPosts);

  try {
    mkdirSync(deployDir, { recursive: true });
    writeFileSync(deployPath, html, 'utf-8');
    return { success: true, path: deployPath, output: `Microsite deployado en ${deployPath}` };
  } catch (err: any) {
    return { success: false, path: deployPath, output: '', error: `Error escribiendo archivo: ${err.message}` };
  }
}

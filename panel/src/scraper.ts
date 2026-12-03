/**
 * scraper.ts - Lightweight web scraper for external source enrichment
 *
 * Fetches raw HTML from public URLs, strips tags and scripts, and returns a
 * plain-text excerpt that can be injected into prompts or stored as context.
 * Used by the panel to augment AI generation with live web sources.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { fetchGuardedText } from './ssrf-guard';

/**
 * ScrapedSource - Result of scraping a single URL.
 */
export interface ScrapedSource {
  url: string;
  title?: string;
  text: string;
  error?: string;
}

/**
 * fetchUrlText - Fetch a URL and extract readable plain text.
 * @param url - Public HTTP(S) URL to retrieve.
 * @returns Structured scrape result including title, text excerpt, or error.
 */
export async function fetchUrlText(url: string): Promise<ScrapedSource> {
  try {
    // Hardening (SSRF): route through the SSRF guard (DNS checks, redirect
    // re-validation, timeout, size and content-type limits) instead of a raw
    // fetch. Callers handle the {error} result gracefully.
    const html = await fetchGuardedText(url);
    const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() || '';
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim()
      // Keep only the first 6000 characters to fit prompt context windows.
      .slice(0, 6000);
    return { url, title, text };
  } catch (err: any) {
    return { url, text: '', error: err.message || 'Error desconocido' };
  }
}

/**
 * scrapeSources - Parse a block of text for URLs and scrape up to three of them.
 * @param sourcesText - Raw text potentially containing one URL per line.
 * @returns Concatenated plain-text excerpts formatted for prompt injection.
 */
export async function scrapeSources(sourcesText: string): Promise<string> {
  const urls = sourcesText
    .split('\n')
    .map(u => u.trim())
    .filter(u => u.startsWith('http://') || u.startsWith('https://'))
    // Limit concurrent fetches to bound latency and resource usage.
    .slice(0, 3);

  if (urls.length === 0) return '';

  const results = await Promise.all(urls.map(fetchUrlText));
  return results
    .map((s, i) => {
      const header = `FUENTE ${i + 1}${s.title ? ` - ${s.title}` : ''} (${s.url}):`;
      const body = s.error ? `Error al leer: ${s.error}` : s.text;
      return `${header}\n${body}`;
    })
    .join('\n\n');
}

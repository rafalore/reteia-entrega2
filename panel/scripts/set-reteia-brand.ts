#!/usr/bin/env bun
import { setBrandSetting, invalidateBrandCache } from '../src/brand';

const brand = {
  company_name: 'Reteia',
  slogan: 'Contenido inteligente, siempre activo.',
  company_data: 'Reteia · Panel de redes sociales con IA · www.reteia.com',
  logo_path: 'public/reteia/logo-white.webp',
  favicon_path: '/reteia/favicon.ico',
  primary_color: '#0F172A',
  secondary_color: '#1E293B',
  accent_color: '#7C3AED',
  text_color: '#F8FAFC',
  muted_color: '#94A3B8',
  panel_title: 'Reteia',
  email_from_name: 'Reteia',
  default_blog_author: 'Equipo Reteia',
  website_url: 'https://www.reteia.com',
  website_name: 'Reteia',
};

for (const [key, value] of Object.entries(brand)) {
  setBrandSetting(key as keyof typeof brand, value);
  console.log(`[brand] ${key} = ${value}`);
}

invalidateBrandCache();
console.log('[brand] Reteia brand applied.');

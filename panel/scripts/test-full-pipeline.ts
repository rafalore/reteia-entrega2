// Must be the FIRST import: redirects writes to a throwaway test DB when
// DATABASE_PATH is not set, so the production DB is never touched.
import './ensure-test-db';
import { db } from '../src/db';
import { generateContent } from '../src/llm';
import { saveBlogPost } from '../src/blog';
import { processUploadedImage } from '../src/image';
import { readFileSync } from 'fs';

async function main() {
  console.log('=== Test generación artículo blog ===');
  const articleResult = await generateContent({
    prompt: 'Escribí un artículo de blog técnico en español rioplatense sobre redes industriales y conectividad en zonas rurales. Incluí título, subtítulos y conclusión.',
    provider: 'ollama',
    maxTokens: 1500,
  });
  console.log('Article success:', articleResult.success);
  console.log('Article text length:', articleResult.text.length);
  console.log('Article error:', articleResult.error || 'ninguno');

  if (!articleResult.success) return;

  console.log('\n=== Test procesamiento imagen ===');
  const imageBuffer = readFileSync('/tmp/test-image.png');
  const imageResult = processUploadedImage(imageBuffer, 'image/png', 'test-image.png', 'conectividad-rural');
  console.log('Image result:', JSON.stringify(imageResult, null, 2));

  if (!imageResult.success) return;

  console.log('\n=== Test publicación blog con imagen ===');
  const title = articleResult.text.split('\n')[0].replace(/^#+\s*/, '').slice(0, 80) || 'Artículo de prueba';
  const heroImage = imageResult.url || '';
  const saveResult = saveBlogPost({
    title,
    content: articleResult.text,
    description: articleResult.text.slice(0, 160),
    keywords: 'redes industriales, conectividad rural, fibra óptica',
    heroImage,
    heroAlt: 'Imagen de prueba para artículo sobre conectividad rural',
    category: 'iot',
    country: 'ar',
  });
  console.log('Save success:', saveResult.success);
  console.log('Save path:', saveResult.path);
  console.log('Save error:', saveResult.error || 'ninguno');

  console.log('\n=== Guardando draft en base ===');
  const draft = db.prepare(`
    INSERT INTO drafts (title, content, content_type, hero_image, hero_alt, category, country, tone, keywords, target, status)
    VALUES (?, ?, 'article', ?, ?, 'iot', 'ar', 'profesional', 'redes industriales, conectividad rural', 'técnicos', 'published')
  `).run(title, articleResult.text, heroImage, 'Imagen de prueba para artículo sobre conectividad rural');
  console.log('Draft inserted id:', draft.lastInsertRowid);
}

main().catch(console.error);

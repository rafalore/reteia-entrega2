import { getPromptByType, getPromptByName, type PromptType } from './db';
import { getBrand, renderBrandTemplate } from './brand';

export const DEFAULT_IMAGE_MASTER_PROMPT = `Generá una imagen hero profesional para {{company_name}} ({{website_name}}).

Identidad visual:
- Fondo: {{primary_color}} o degradados profundos {{secondary_color}}.
- Acento: {{accent_color}} (glow, líneas y detalles de marca).
- Texto/elementos principales: {{text_color}}; detalles secundarios: {{muted_color}}.
- Estilo: fotografía profesional de alta calidad, iluminación controlada, coherente con la identidad de {{company_name}}.

Composición para branding:
- Dejá la parte inferior de la imagen con pocos detalles críticos (espacio limpio) para que luego se superponga el logo y texto de la empresa.
- NO escribas texto, letras, números, URLs ni slogans en la imagen.
- NO incluyas logos de ningún tipo; el logo se agrega después automáticamente.

Restricciones:
- NO incluyas logos de terceros ni marcas ajenas.
- NO uses personas genéricas sonrientes de stock.

La imagen debe transmitir profesionalismo y coherencia de marca, sin marketing vacío.`;

export const DEFAULT_VIDEO_MASTER_PROMPT = `Generá un video corto profesional para {{company_name}}.

Objetivo: comunicar el mensaje del post de forma dinámica y alineada con la identidad de marca.

Directrices:
- Duración: 5-15 segundos para redes sociales.
- Estilo visual: coherente con la identidad de {{company_name}}.
- Colores dominantes: {{primary_color}} de fondo, acento {{accent_color}}.
- NO incluir texto, letras, números ni URLs en las imágenes generadas.
- Dejar espacio limpio en la parte inferior para logo y texto superpuesto.
- Transiciones suaves, movimiento de cámara lento y controlado.

Mensaje del post: {{post.title}}
Contenido: {{post.content}}`;

function getMasterContent(type: PromptType, fallback: string): string {
  const prompt = getPromptByType(type) || getPromptByName(type);
  const raw = prompt?.content || fallback;
  return renderBrandTemplate(raw, getBrand());
}

export function getImageMasterPrompt(): string {
  return getMasterContent('image_master', DEFAULT_IMAGE_MASTER_PROMPT);
}

export function getVideoMasterPrompt(): string {
  return getMasterContent('video_master', DEFAULT_VIDEO_MASTER_PROMPT);
}

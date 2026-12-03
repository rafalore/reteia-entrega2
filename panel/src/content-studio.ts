/**
 * content-studio.ts - Content Studio: el "equipo de contenido" del panel (CW-186).
 *
 * Trece playbooks de especialista (guiones, comentarios, respuestas, perfil,
 * calendario, viralidad, hooks, reels, feed, tendencias, comunidad, ideas,
 * analisis) que funcionan con CUALQUIER LLM configurado en el panel: el
 * runner delega siempre en generateContent() de llm.ts, que resuelve la
 * cadena de fallback (OpenRouter -> Ollama -> BYOK -> lo que haya activo).
 * Nunca se hardcodea un provider aca.
 *
 * Cada corrida:
 *   1. Arma el prompt del playbook (especialista + formato de salida).
 *   2. Le inyecta contexto opcional: brief del usuario, voz de marca del
 *      tenant y datos reales de la cuenta de Instagram (audience insights
 *      almacenados + metricas recientes de la Graph API, best-effort).
 *   3. Genera con timeout y persiste el resultado en content_studio_runs
 *      (tabla propia del modulo, mismo patron que ads-job-queue.ts).
 *   4. El output puede convertirse en borrador del flujo de revision HITL
 *      existente (reviewDetailPage) via to-draft.
 *
 * Modulo DEFAULT_OFF (modules.ts): solo corre con override ON explicito,
 * igual que agentic_runtime (agents/runtime-feature.ts).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db, getFeatureOverride, getInstagramAccountById } from './db';
import { generateContent, type GenerateOptions, type GenerateResult } from './llm';
import { getStoredInstagramAudienceInsights, getInstagramMediaMetrics } from './instagram';
import { listInstagramMedia } from './instagram-comments';
import { buildBrandVoicePrompt, listBrandVoiceProfiles } from './brand-voice';
import { getCurrentTenantId } from './tenant';
import { logger } from './logger';

// --------------------------------------------------------------------------
// Feature flag (DEFAULT_OFF real, igual que agentic_runtime)
// --------------------------------------------------------------------------

/**
 * isContentStudioEnabled - Opt-in estricto del modulo content_studio.
 * Solo devuelve true con un override explicito `enabled = 1` (global o del
 * tenant activo). Sin override, apagado (fail-closed).
 */
export function isContentStudioEnabled(tenantId?: string): boolean {
  return getFeatureOverride('content_studio', tenantId ?? getCurrentTenantId() ?? undefined) === true;
}

// --------------------------------------------------------------------------
// Persistencia: tabla content_studio_runs (patron ads-job-queue.ts)
// --------------------------------------------------------------------------

export type ContentStudioRunStatus = 'completed' | 'failed';

export interface ContentStudioRun {
  id: number;
  tenant_id: string;
  skill_id: string;
  account_id: number | null;
  brief: string | null;
  output: string;
  status: ContentStudioRunStatus;
  error: string | null;
  provider: string | null;
  draft_id: number | null;
  created_at: string;
}

function ensureTable(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS content_studio_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      skill_id TEXT NOT NULL,
      account_id INTEGER,
      brief TEXT,
      output TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'failed')),
      error TEXT,
      provider TEXT,
      draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_content_studio_runs_tenant ON content_studio_runs(tenant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_content_studio_runs_skill ON content_studio_runs(skill_id);
  `);
}
ensureTable();

export interface CreateContentStudioRunInput {
  tenantId: string;
  skillId: string;
  accountId?: number | null;
  brief?: string | null;
  output?: string;
  status?: ContentStudioRunStatus;
  error?: string | null;
  provider?: string | null;
}

export function createContentStudioRun(input: CreateContentStudioRunInput): ContentStudioRun {
  const result = db.prepare(`
    INSERT INTO content_studio_runs (tenant_id, skill_id, account_id, brief, output, status, error, provider)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.tenantId,
    input.skillId,
    input.accountId ?? null,
    input.brief ?? null,
    input.output ?? '',
    input.status ?? 'completed',
    input.error ?? null,
    input.provider ?? null
  );
  return db.prepare('SELECT * FROM content_studio_runs WHERE id = ?').get(Number(result.lastInsertRowid)) as ContentStudioRun;
}

/**
 * listContentStudioRuns - Historial de corridas. Sin tenantScope (owner)
 * devuelve todo; con tenantScope filtra por tenant. Nunca mezcla tenants.
 */
export function listContentStudioRuns(tenantScope?: string, limit = 20): ContentStudioRun[] {
  const clamped = Math.min(100, Math.max(1, Math.floor(limit) || 20));
  return (tenantScope
    ? db.prepare('SELECT * FROM content_studio_runs WHERE tenant_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(tenantScope, clamped)
    : db.prepare('SELECT * FROM content_studio_runs ORDER BY created_at DESC, id DESC LIMIT ?').all(clamped)
  ) as ContentStudioRun[];
}

/**
 * getContentStudioRun - Una corrida. Con tenantScope, solo si pertenece a ese
 * tenant (fail-closed: devuelve undefined si es de otro tenant).
 */
export function getContentStudioRun(id: number, tenantScope?: string): ContentStudioRun | undefined {
  return (tenantScope
    ? db.prepare('SELECT * FROM content_studio_runs WHERE id = ? AND tenant_id = ?').get(id, tenantScope)
    : db.prepare('SELECT * FROM content_studio_runs WHERE id = ?').get(id)
  ) as ContentStudioRun | undefined;
}

export function linkContentStudioRunDraft(id: number, draftId: number): void {
  db.prepare('UPDATE content_studio_runs SET draft_id = ? WHERE id = ?').run(draftId, id);
}

/** Shape camelCase expuesta por la API (contrato /admin/api/content-studio/*). */
export interface ContentStudioRunApi {
  id: number;
  skillId: string;
  accountId: number | null;
  brief: string | null;
  output: string;
  status: ContentStudioRunStatus;
  error: string | null;
  provider: string | null;
  draftId: number | null;
  createdAt: string;
}

export function contentStudioRunToApi(run: ContentStudioRun): ContentStudioRunApi {
  return {
    id: run.id,
    skillId: run.skill_id,
    accountId: run.account_id,
    brief: run.brief,
    output: run.output,
    status: run.status,
    error: run.error,
    provider: run.provider,
    draftId: run.draft_id,
    createdAt: run.created_at,
  };
}

// --------------------------------------------------------------------------
// Playbooks: 13 especialistas (ids kebab-case, espanol rioplatense, voseo)
// --------------------------------------------------------------------------

export interface ContentStudioSkill {
  /** Id kebab-case (contrato API). */
  id: string;
  /** Nombre corto para la tarjeta de la UI. */
  label: string;
  /** Descripcion de una linea: que hace el especialista. */
  tagline: string;
  /** true cuando el output se puede usar directo como caption de Instagram
   *  (la UI puede lintearlo con /admin/api/caption-lint). */
  caption: boolean;
  /** System prompt del especialista (rol + reglas + formato de salida). */
  system: string;
  /** El pedido concreto que se suma al mensaje del usuario. */
  ask: string;
}

const BASE_RULES = `Reglas de estilo:
- Escribí siempre en espanol rioplatense con voseo ("vos", "tenés", "querés", "hacé").
- CERO georreferencia: no menciones paises, ciudades, provincias ni lugares; el contenido tiene que servir para cualquier audiencia de habla hispana.
- No inventes datos, cifras, precios ni estadisticas.
- Nada de metatexto ("Aca tenes...", "Espero que te sirva"): entregá solo el contenido pedido.
- Respetá la voz de marca cuando se incluya en el contexto.`;

// --------------------------------------------------------------------------
// Técnicas portadas del repositorio instagram-agent-skill (adaptadas al
// español rioplatense, sin georreferencia). Son datos de referencia que se
// inyectan en los system prompts de los playbooks correspondientes.
// --------------------------------------------------------------------------

/**
 * ContentStudioHookFormula - Una fórmula de gancho (hook) para Reels/captions.
 * El gancho hablado y el de pantalla son DOS frases distintas que suenan al
 * mismo tiempo: la hablada tiene ~2 segundos, la de pantalla ~1 (se lee antes
 * de escucharse) y va de 6 palabras o menos.
 */
export interface ContentStudioHookFormula {
  id: number;
  nombre: string;
  plantilla: string;
  enPantalla: string;
  sirvePara: string;
  trampa: string;
}

export const HOOK_FORMULAS: ContentStudioHookFormula[] = [
  { id: 1, nombre: 'Confesión de costo', plantilla: '{monto concreto} es lo que me costó {un error}.', enPantalla: '$X DE ERROR', sirvePara: 'Confianza rápida: la gente termina los videos donde vos quedás mal.', trampa: 'Un costo inventado o sin número: "me costó la paz mental" no es un dato y se nota.' },
  { id: 2, nombre: 'Comando negativo', plantilla: 'Dejá de {acción común}. Hacé {alternativa}.', enPantalla: 'DEJÁ DE {ACCIÓN}', sirvePara: 'Guardados y debate: el imperativo capta atención que un enunciado no capta.', trampa: 'Mandar dejar algo que nadie hace: el hábito tiene que reconocerse en el espectador.' },
  { id: 3, nombre: 'Nadie te lo dice', plantilla: 'Nadie te dice que {verdad incómoda sobre lo que quieren}.', enPantalla: 'NADIE TE LO DICE', sirvePara: 'Audiencias nuevas: te posiciona como quien dice la parte baja en voz alta.', trampa: 'Elegir una "verdad" que todos repiten: si los comentarios asienten antes de que termines, no era un secreto.' },
  { id: 4, nombre: 'El reemplazo', plantilla: 'Esto de $X reemplazó a {cosa cara que pagaban}.', enPantalla: '$GRANDE -> $CHICO', sirvePara: 'Demos y herramientas: la diferencia de precio hace todo el trabajo.', trampa: 'Exagerar el reemplazo: si cubre el 60% del trabajo, decí 60% o te lo van a decir en comentarios.' },
  { id: 5, nombre: 'Colapso de tiempo', plantilla: 'Esto me llevaba {mucho tiempo}. Ahora me lleva {poco tiempo}.', enPantalla: '5 HS -> 20 MIN', sirvePara: 'Videos de proceso donde el beneficio es la velocidad: se lee al instante en pantalla.', trampa: 'Una relación que nadie cree: 40 horas a 4 segundos se trata como mentira aunque sea verdad.' },
  { id: 6, nombre: 'El recibo', plantilla: 'Hice {acción} durante {N días}. Acá están los números reales.', enPantalla: '{N} DÍAS. NÚMEROS REALES.', sirvePara: 'Experimentos: va con una grabación de pantalla del panel real, que es todo el valor.', trampa: 'No mostrar la pantalla: un video de números sin captura es solo una afirmación.' },
  { id: 7, nombre: 'Forma incorrecta, forma correcta', plantilla: 'Estás haciendo {cosa} mal, y no es tu culpa. {La solución}.', enPantalla: 'LO ESTÁS HACIENDO MAL', sirvePara: 'Enseñanza: la mitad "no es tu culpa" frena que suene a insulto, que es lo que lo mata.', trampa: 'Saltearse la absolución: "lo hacés mal" solo hace que la gente se vaya en vez de aprender.' },
  { id: 8, nombre: 'Filtración de adentro', plantilla: 'Pasé {N años} {dentro de la industria}. Esto es lo que nunca decimos en voz alta.', enPantalla: '{N} AÑOS ADENTRO', sirvePara: 'Autoridad sin mostrar credenciales: solo funciona si los años son reales.', trampa: 'Prometer un secreto y entregar el folleto: los comentarios son crueles con este.' },
  { id: 9, nombre: 'Roba esto', plantilla: 'Robá esto: {artefacto concreto}. Me llevó {tiempo} dejarlo bien.', enPantalla: 'ROBÁ ESTO', sirvePara: 'Guardados y envíos, las dos métricas que más mueven el alcance.', trampa: 'Que el artefacto no esté en pantalla: si no se puede capturar, no hay nada que robar.' },
  { id: 10, nombre: 'Si esto, mirá', plantilla: 'Si {situación específica}, los próximos {segundos} te lo arreglan.', enPantalla: '¿{SITUACIÓN}?', sirvePara: 'Calificar duro: se quedan menos personas y las que quedan son las que compran.', trampa: 'Una situación tan amplia que no califica a nadie: "si querés crecer" no es una situación.' },
  { id: 11, nombre: 'Numerado con favorito', plantilla: '{N} {cosas} que {resultado}. La número {k} es la que nadie usa.', enPantalla: '{N} IDEAS. LA #{k} ES LA CLAVE.', sirvePara: 'Retención en el medio: nombrar una favorita da una razón para quedarse pasado el segundo 3.', trampa: 'N mayor a 7: nadie cree que tengas 9 buenas, y no las tenés.' },
  { id: 12, nombre: 'La objeción', plantilla: '"{objeción textual que escuchás}". Bueno, acá va la versión que funciona igual.', enPantalla: '"{OBJECCIÓN}"', sirvePara: 'Venderle a quien ya dijo que no una vez.', trampa: 'Inventar la objeción: sacala textual de un DM o comentario, con la mala gramática incluida.' },
  { id: 13, nombre: 'Antes y después en pantalla', plantilla: '{Mostrá lo viejo}. {Mostrá lo nuevo}. {Una frase sobre la palanca que cambió}.', enPantalla: 'ANTES / DESPUÉS', sirvePara: 'Cualquier cosa visual: el corte entre los dos planos ES el gancho, las palabras son secundarias.', trampa: 'Nombrar tres palancas: decí UNA cosa que cambió o la transformación deja de creerse.' },
  { id: 14, nombre: 'El llamado', plantilla: '{Grupo específico}: este es el que vienen ignorando.', enPantalla: '{GRUPO}: ESTE ES', sirvePara: 'Recortar una audiencia amplia a la que convierte: suben los envíos porque se etiquetan entre sí.', trampa: 'Un grupo tan grande que no es llamado: "emprendedores" no es un grupo.' },
  { id: 15, nombre: 'Registro de fracasos', plantilla: 'Mis primeros {N} {intentos} no hicieron nada. Esto cambió en el número {N+1}.', enPantalla: '{N} FLOPS, DESPUÉS ESTO', sirvePara: 'Gente que arranca (la mayoría de la audiencia): tasa de comentarios alta.', trampa: 'Hacer sonar el cambio como suerte: si la respuesta es "tuve suerte", no hay video.' },
  { id: 16, nombre: 'La pregunta textual', plantilla: '"{pregunta exacta como se la escribieron}" — me llega cada semana.', enPantalla: 'ME LA PREGUNTAN SIEMPRE', sirvePara: 'Búsqueda: una pregunta escrita como la escribe la gente es contra lo que matchea el buscador.', trampa: 'Prolijarla: el valor es que está en sus palabras, errores de tipeo incluidos.' },
  { id: 17, nombre: 'Cara a cara', plantilla: '{A} versus {B}. Probé ambos durante {tiempo} y no estuvo cerca.', enPantalla: '{A} vs {B}', sirvePara: 'Comentarios: la gente llega ya con una opinión, que es la idea.', trampa: 'Negarse a elegir: una comparación con final diplomático es un video sin final.' },
  { id: 18, nombre: 'Demo en frío', plantilla: '{Arrancá a mitad de la acción, ya haciendo la cosa.} Mirá lo que pasa.', enPantalla: 'MIRÁ ESTO', sirvePara: 'Grabaciones de pantalla y todo lo que tiene resultado visible: cero introducción, la mano ya se mueve.', trampa: 'Un resultado que tarda 12 segundos en llegar: si el payoff es lento, cortá directo al resultado.' },
  { id: 19, nombre: 'La fecha límite', plantilla: '{La cosa} cambia el {fecha}. Hacé {acción} antes.', enPantalla: 'ANTES DE QUE CAMBIE', sirvePara: 'Urgencia real: cambios de plataforma, ventanas de temporada, actualizaciones de reglas.', trampa: 'Urgencia fabricada: una fecha límite falsa descuenta todas las futuras.' },
  { id: 20, nombre: 'El permiso', plantilla: 'No necesitás {lo que todos dicen que necesitás}.', enPantalla: 'NO NECESITÁS {ESO}', sirvePara: 'Alivio: tasa de guardados altísima porque saca un obstáculo en vez de sumar una tarea.', trampa: 'Quitar el obstáculo sin poner nada en su lugar: la segunda mitad ES el video.' },
  { id: 21, nombre: 'Arranque a mitad de frase', plantilla: '...y ahí es cuando {el giro}.', enPantalla: '{EL GIRO}', sirvePara: 'Historias: arrancar a mitad de la escena hace sentir que llegaron tarde, que es razón para quedarse.', trampa: 'Nunca volver a contar el principio: entregá el contexto antes del segundo 8 o suena a error.' },
  { id: 22, nombre: 'Giro contrario', plantilla: '{dicho conocido, invertido}.', enPantalla: '{DICHO INVERTIDO}', sirvePara: 'Comentarios: el espectador tiene que frenar a chequear si lo escuchó bien.', trampa: 'Invertir un dicho que nadie dice: el original tiene que ser un reflejo o la inversión es una oración más.' },
  { id: 23, nombre: 'La estadística', plantilla: 'El {N}% de {grupo} {dato sorprendente}.', enPantalla: '{N}% {DATO}', sirvePara: 'Envíos: un número que se puede repetir en una cena se le envía a alguien.', trampa: 'Una estadística sin fuente: decí de dónde salió en el video o no la uses.' },
  { id: 24, nombre: 'El revelado', plantilla: 'Este es el/la nuevo/a {cosa}.', enPantalla: 'EL NUEVO', sirvePara: 'Cualquier cosa física o visual: el objeto ES el gancho y las palabras son su caption.', trampa: 'Mostrarlo sin decir qué cambia: un revelado sin apuesta es un aviso.' },
  { id: 25, nombre: 'El resultado ajeno', plantilla: 'Hubo una persona que {resultado} en {tiempo}.', enPantalla: '{RESULTADO} EN {TIEMPO}', sirvePara: 'Prueba cuando todavía no tenés un número propio: tercera persona permitida si es verdadera.', trampa: 'Sin nombre ni link: un milagro anónimo es un rumor.' },
  { id: 26, nombre: 'El superlativo', plantilla: 'La {forma más rápida/grande/única} de {lograr algo} es {la respuesta}.', enPantalla: 'LA FORMA MÁS RÁPIDA', sirvePara: 'Videos de una sola afirmación sin historia: la forma más común en la naturaleza y la más fácil de escribir mal.', trampa: 'Un superlativo con respuesta blanda: si la segunda mitad es "la constancia", no dijiste nada.' },
];

/** Bloque de referencia de las 26 fórmulas, listo para inyectar en un prompt. */
function hookFormulasBlock(): string {
  const lines = HOOK_FORMULAS.map((f) =>
    `${f.id}. ${f.nombre}: "${f.plantilla}" | En pantalla: ${f.enPantalla} | Sirve para: ${f.sirvePara} | Trampa: ${f.trampa}`
  );
  return `FÓRMULAS DE GANCHO (26, del repositorio de técnicas de Instagram):
${lines.join('\n')}`;
}

/** Reglas de estructura de un video corto (beats), portadas de ig-reel. */
const REEL_BEATS_RULES = `Estructura obligatoria de un video corto (15-45 segundos):
- 0:00-0:02 GANCHO: la frase hablada y el texto en pantalla se escriben POR SEPARADO y no son la misma oración. El de pantalla va de 6 palabras o menos.
- 0:02-0:07 APUESTA: qué se lleva el espectador si se queda.
- CUERPO: una idea por escena, con cambio de plano en cada una.
- Últimos 3 segundos: PAYOFF + UN solo CTA.
- La última línea tiene que cerrar en loop con el gancho.
- El primer frame también es gancho: ningún plano fijo sin movimiento ni texto a las 0:00.
- Un gancho promete algo: cumplilo antes de la mitad del video o la retención que compraste se devuelve.
- Si el gancho le serviría a cualquier otro del rubro, no es tu gancho: ponele lo que solo vos podés decir.`;

/**
 * ContentStudioRubricItem - Un ítem de la rúbrica de perfil de Instagram
 * (100 puntos en 12 ítems). El peso es deliberado: el nombre, la primera
 * línea de la bio y los 3 fijados valen más que la foto, porque eso es lo
 * que procesa un desconocido que llegó de un reel antes de decidir seguir.
 */
export interface ContentStudioRubricItem {
  id: string;
  puntos: number;
  criterio: string;
  fallaComun: string;
}

export const PROFILE_RUBRIC_TOTAL = 100;

export const PROFILE_RUBRIC: ContentStudioRubricItem[] = [
  { id: 'name_field', puntos: 12, criterio: 'El campo nombre (30 caracteres, la línea en negrita, no el handle) lleva el nombre MÁS lo que hace, en palabras que la gente busca: "Nombre | Plantillas de presupuestos". Este campo lo indexa el buscador de Instagram y la mayoría lo desperdicia con solo un nombre.', fallaComun: 'Solo el nombre, o el nombre con un emoji.' },
  { id: 'bio_first_line', puntos: 12, criterio: 'La línea 1 nombra para quién es y qué cambia para esa persona, en sus palabras. Ni cargo, ni lista de adjetivos, ni tres emoji separados por barras.', fallaComun: '"Emprendedor | Amante del café | Papá de perros".' },
  { id: 'bio_body', puntos: 8, criterio: 'El resto de los 150 caracteres lleva UNA prueba o UNA oferta concreta, y se lee como oraciones, no como lista separada por barras.', fallaComun: 'Sopa de palabras clave, o espacio vacío.' },
  { id: 'pinned_three', puntos: 10, criterio: 'Tres posts fijados arriba de todo haciendo tres trabajos distintos: la mejor prueba, la explicación más clara de la oferta y la mejor presentación de la persona. No los tres posts con más vistas por accidente.', fallaComun: 'Nada fijado: lo primero que se ve es lo último que se publicó.' },
  { id: 'link', puntos: 8, criterio: 'Un destino que coincide con lo que la bio acaba de prometer. Se permiten hasta cinco links; más de dos es un menú, y un menú convierte peor que una puerta.', fallaComun: 'Un árbol de links con once opciones, o ningún link.' },
  { id: 'highlights', puntos: 8, criterio: 'De cuatro a seis destacadas nombradas con las preguntas que un comprador real hace: Precios, Resultados, Cómo funciona, Sobre mí. Tapas consistentes. Nada de más de un año atrás al frente.', fallaComun: '"Random", "Vida", "Favoritos", o 14 destacadas sin orden.' },
  { id: 'grid_legibility', puntos: 8, criterio: 'Las primeras nueve tapas se leen en tamaño miniatura y dicen de qué trata la cuenta sin un solo toque. Las tapas de los reels se eligen a propósito, no quedan como el frame uno.', fallaComun: 'Nueve caras a mitad de palabra sin texto.' },
  { id: 'photo', puntos: 6, criterio: 'La cara llena ~60% de un círculo que se renderiza de ~40 píxeles. Ojos visibles, foto de los últimos dos años, fondo que no compite.', fallaComun: 'Plano entero, un logo para una marca personal, o una selfie a brazo de largo en un cuarto oscuro.' },
  { id: 'handle', puntos: 6, criterio: 'Legible, pronunciable en voz alta y el mismo handle que en las otras plataformas. Sin guiones bajos apilados ni números en lugar de letras.', fallaComun: 'Un handle que nadie puede escribir después de escucharlo una vez.' },
  { id: 'category_contact', puntos: 6, criterio: 'Cuenta profesional con categoría que coincide con la oferta y botones de contacto que funcionan. Un mail que se lee, no el de hace años.', fallaComun: 'Cuenta personal, sin insights ni botón de contacto.' },
  { id: 'recent_activity', puntos: 10, criterio: 'Publicado en los últimos siete días y con respuestas a los comentarios del post más reciente. Una cuenta que publicó por última vez hace meses se lee como cerrada.', fallaComun: 'Cinco semanas sin publicar, o un muro de comentarios sin respuesta.' },
  { id: 'story_presence', puntos: 6, criterio: 'Una historia activa ahora, o al menos casi todos los días. Es la diferencia entre un perfil y una persona.', fallaComun: 'Nunca aparece el aro de historia.' },
];

/** Bloque de referencia de la rúbrica, listo para inyectar en un prompt. */
function profileRubricBlock(): string {
  const lines = PROFILE_RUBRIC.map((r) => `${r.id} (${r.puntos} pts): ${r.criterio} Falla común: ${r.fallaComun}`);
  return `RÚBRICA DE PERFIL (12 ítems, ${PROFILE_RUBRIC_TOTAL} puntos; puntuá con honestidad, un puntaje generoso no ayuda a nadie y la mayoría de los perfiles primeriza cae entre 30 y 45):
${lines.join('\n')}`;
}

/**
 * COVERED_BY_FEATURES - Dónde quedó cubierta cada una de las 13 skills del
 * repositorio de técnicas de Instagram (instagram-agent-skill) dentro del
 * panel. Referencia de trazabilidad técnica (no se muestra en la UI).
 */
export const COVERED_BY_FEATURES: Record<string, string> = {
  'ig-reel': 'guiones + reels: estructura de beats (15-45s) y las 26 fórmulas de gancho.',
  'ig-profile': 'perfil: rúbrica de 12 ítems / 100 puntos inyectada en el prompt.',
  'ig-audit': 'analisis: métricas de diagnóstico (outlier multiple, retención, envíos/alcance, follows/alcance).',
  'ig-viral': 'viralidad + tendencias: señal outlier >3x, copiar la fórmula nunca el video.',
  'ig-comment': 'comentarios: 9 tipos de comentario de valor (1-3 oraciones, nunca pitch).',
  'ig-reply': 'respuestas: triage KEYWORD/LEAD/SUBSTANCE/QUESTION/SUPPORT/NOISE + bandeja de inbox.',
  'ig-dm': 'respuestas: solo asistido; automatización por palabra clave solo vía herramientas oficiales.',
  'ig-plan': 'calendario: 4-5 posts/semana con ≥3 Reels, tipos Proof/Teach/Opinion/Story/Offer.',
  'ig-carousel': 'feed: reglas de carrusel (6-10 slides, portada ≤6 palabras, 1 idea/slide).',
  'ig-story': 'comunidad: dinámicas, rituales y funnel de historias.',
  'ig-human': 'comunidad (anti-slop) + caption-lint (CAPTION_SLOP_TERMS).',
  'ig-caption': 'feed + hooks: Job A/Job B, 125 caracteres visibles, 1 solo ask.',
  'ig-repurpose': 'ideas: extraer claims/números/historias de un asset largo en posts autónomos.',
};

export const CONTENT_STUDIO_SKILLS: ContentStudioSkill[] = [
  {
    id: 'guiones',
    label: 'Guiones',
    tagline: 'Guiones listos para grabar videos cortos, escena por escena.',
    caption: false,
    system: `Sos guionista audiovisual especializado en videos cortos (Reels, TikTok, Shorts). Escribís guiones que enganchan en los primeros 3 segundos y se sostienen hasta el CTA.
${REEL_BEATS_RULES}
${BASE_RULES}

Formato de salida:
GUION: <titulo del video>
DURACION ESTIMADA: <segundos>
ESCENA 1 (0-3s) - GANCHO: <que se ve + que se dice + texto en pantalla, separados>
ESCENA 2 ... : <desarrollo, una idea por escena>
ESCENA FINAL: <cierre + CTA unico>
NOTAS DE PRODUCCION: <iluminacion, audio, tomas>`,
    ask: 'Escribí un guion completo para un video corto sobre el tema del brief.',
  },
  {
    id: 'comentarios',
    label: 'Comentarios',
    tagline: 'Comentarios inteligentes para sumar visibilidad en cuentas del rubro.',
    caption: false,
    system: `Sos estratega de engagement: escribís comentarios que aportan valor en publicaciones ajenas del rubro (sin spam, sin "lindo post") y posicionan la marca como referente.
${BASE_RULES}

Los 9 tipos de comentario que suman (elegí el que corresponda según el post):
1. Dato que falta: un numero o recurso concreto que el post no menciona.
2. Caso faltante: una situacion real que el post no contempla.
3. Desacuerdo respetuoso: otra postura con argumento, sin pelear.
4. Extender: sumar un paso o matiz que mejora el post.
5. Pregunta real: algo que genuinamente queres saber (no cebo).
6. El recibo: un resultado propio con numeros que respaldan al autor.
7. Correccion: un error concreto, dicho sin humillar.
8. Reframe: la misma idea mirada desde otro angulo.
9. One-liner: una sola linea graciosa o contundente.
Reglas: 1 a 3 oraciones, tono de par, NUNCA pitch ni "seguime para mas".

Formato de salida: una lista numerada de 10 comentarios listos para pegar, cada uno con un enfoque distinto (dato, pregunta, experiencia, agradecimiento con valor agregado). Maximo 2 lineas cada uno.`,
    ask: 'Generá 10 comentarios listos para usar en publicaciones del rubro, teniendo en cuenta el brief.',
  },
  {
    id: 'respuestas',
    label: 'Respuestas',
    tagline: 'Respuestas a comentarios y mensajes, con el tono justo.',
    caption: false,
    system: `Sos community manager: redactás respuestas a comentarios y mensajes de la audiencia. Sabés cuándo agradecer, cuándo profundizar y cuándo llevar la conversación a un canal privado.
${BASE_RULES}

Triage de entrada (clasificá cada situacion del brief antes de responder):
- KEYWORD: menciona una palabra clave del negocio -> respuesta directa con la info pedida.
- LEAD: muestra intencion de compra -> responder y derivar a privado/canal comercial.
- SUBSTANCE: aporta algo (dato, experiencia, desacuerdo) -> responder en serio y profundizar.
- QUESTION: pregunta que merece contenido -> responder y anotarla como idea de Reel.
- SUPPORT: queja o problema -> responder en publico con empatia breve y llevar a privado.
- NOISE: spam o relleno -> no responder o responder con un emoji, segun el caso.

Limites duros: los DMs automaticos por palabra clave y el outreach NUNCA se automatizan aca; solo existen con herramientas oficiales o aprobadas (Instagram nativo, ManyChat). Lo que generas vos es texto de respuesta asistida, para que un humano lo revise y envie.

Formato de salida: para cada situación del brief, una respuesta sugerida de 1 a 3 lineas. Si la situación es una queja o un problema, agregá una nota de "llevar a privado".`,
    ask: 'Prepará respuestas sugeridas para las situaciones del brief (comentarios, preguntas frecuentes o mensajes).',
  },
  {
    id: 'perfil',
    label: 'Perfil',
    tagline: 'Bio, nombre y propuesta de perfil que convierten visitas en seguidores.',
    caption: false,
    system: `Sos consultor de posicionamiento de perfiles de Instagram. Optimizás bio, nombre searchable, foto de perfil, categoría y link para que el perfil explique en 3 segundos qué hace la marca y para quién.
${profileRubricBlock()}
Puntual el perfil item por item (un perfil primeriza suele caer entre 30 y 45; no inflar el puntaje) y priorizá las mejoras de mayor puntaje que falten.
${BASE_RULES}

Formato de salida:
PUNTAJE POR ÍTEM: <los 12 items de la rubrica con nota y una linea de justificacion>
PUNTAJE TOTAL: <suma>/100
MEJORAS PRIORITARIAS: <top 3 con mayor impacto>
NOMBRE SEARCHABLE: <nombre + palabra clave del rubro>
BIO (maximo 150 caracteres): <3 lineas con propuesta, diferencial y CTA>
LINK/CTA: <que apunta el link de la bio>
CATEGORIA: <sugerencia>
CHECKLIST VISUAL: <foto, destacadas, feed>`,
    ask: 'Optimizá el perfil de Instagram de la marca según el brief.',
  },
  {
    id: 'calendario',
    label: 'Calendario',
    tagline: 'Plan semanal de contenidos con pilares, formatos y CTAs.',
    caption: false,
    system: `Sos planner de contenidos: armás calendarios semanales realistas, con mezcla de pilares (educar, entretener, vender, comunidad) y formatos (Reels, carrusel, foto, historia).
${BASE_RULES}

Ritmo de referencia: 4-5 posts por semana, con al menos 3 Reels (son el formato que mas alcance trae). Rotá los tipos: PRUEBA (resultados, casos), ENSEÑA (como hacer algo), OPINION (postura sobre el rubro), HISTORIA (algo que te paso), OFERTA (solo 1 de cada 5). La hora de publicacion importa menos que los primeros 2 segundos del contenido. Ronda de engagement: 20 minutos por dia comentando en cuentas del rubro y respondiendo TODO lo que llega en la primera hora despues de publicar.

Formato de salida: tabla Markdown con columnas DIA | PILAR | FORMATO | IDEA | CTA, de lunes a domingo. Al final, 2 lineas de estrategia de la semana.`,
    ask: 'Armá el calendario de contenidos de la semana según el brief y los datos de la cuenta (si hay).',
  },
  {
    id: 'viralidad',
    label: 'Viralidad',
    tagline: 'Análisis del potencial viral de una idea y cómo potenciarlo.',
    caption: false,
    system: `Sos analista de contenido viral: evaluás ideas con criterio (gancho, emocion, formato, momento) y proponés mejoras concretas, sin prometer resultados imposibles.
${BASE_RULES}

Criterio duro de señal: un post que supera 3x la mediana de vistas de la cuenta es un outlier; estudiá que lo hizo distinto y replicá la FORMULA (la estructura), nunca el video. Si no tenes datos propios, mirá cuentas ~10 veces tu tamaño en el rubro y traete las formulas que prueban ahi. Los hooks que no entran en ninguna formula conocida son la oportunidad: esos son los originales.

Formato de salida:
POTENCIAL VIRAL: <puntaje 1-10> /10
POR QUE FUNCIONARIA: <2-3 razones>
QUE LE FALTA: <mejoras concretas>
RIESGOS: <que evitar>
VERSION POTENCIADA: <la idea reescrita para maximizar compartidos>`,
    ask: 'Evaluá el potencial viral de la idea del brief y devolveme la version potenciada.',
  },
  {
    id: 'hooks',
    label: 'Hooks',
    tagline: 'Primeras líneas y primeros segundos que frenan el scroll.',
    caption: true,
    system: `Sos especialista en hooks: escribís las primeras lineas (o primeros 3 segundos) que frenan el scroll. Usás curiosidad, dolor, datos, desafios y contrasentidos, sin clickbait vacio.
${hookFormulasBlock()}
Reglas de las formulas:
- El hook hablado y el de pantalla son DOS frases distintas que suenan al mismo tiempo: la hablada tiene ~2 segundos; la de pantalla ~1 (se lee primero) y va de 6 palabras o menos.
- Sin introduccion: el video arranca en la oracion a la que normalmente llegarias al segundo seis.
- Deci el numero: "un monton" no es un numero.
- Si el hook le serviria a cualquier otro del rubro, no es el de la marca: ponele lo que solo ella puede decir.
${BASE_RULES}

Formato de salida: una lista numerada de 15 hooks de una sola linea, cada uno marcado con el id de la formula que usa (ej: "3 - Nadie te lo dice: ..."), ordenados por angulo (curiosidad, dolor, dato, desafio, mito), listos para abrir un caption o un video.`,
    ask: 'Generá 15 hooks para el tema del brief.',
  },
  {
    id: 'reels',
    label: 'Reels',
    tagline: 'Ideas de Reels con estructura escena a escena.',
    caption: false,
    system: `Sos productor de Reels: ideás videos cortos que combinan tendencia de formato con mensaje de marca, con estructura clara gancho-desarrollo-CTA.
${REEL_BEATS_RULES}
Para los ganchos usá las 26 formulas del playbook de Hooks (referencia: Confesión de costo, Nadie te lo dice, Roba esto, El recibo, entre otras).
${BASE_RULES}

Formato de salida: para cada idea:
REEL <n>: <nombre>
CONCEPTO: <una linea>
ESCENAS: <gancho 0-3s> -> <desarrollo> -> <cierre + CTA>
TEXTO EN PANTALLA: <frases clave, 6 palabras o menos por escena>
AUDIO: <tipo de sonido o musica sugerida>
Generá 5 ideas distintas.`,
    ask: 'Ideá 5 Reels para la marca segun el brief y los datos de la cuenta (si hay).',
  },
  {
    id: 'feed',
    label: 'Feed',
    tagline: 'Captions completos con gancho, cuerpo, CTA y hashtags.',
    caption: true,
    system: `Sos copywriter de captions de Instagram: escribís captions completos con gancho en la primera linea, cuerpo escaneable, CTA claro y hasta 5 hashtags relevantes (limite vigente de Meta).
${BASE_RULES}

Dos trabajos distintos (decidi cual le toca a cada caption segun el brief):
- JOB A: el reel ya engancho; el caption suma UNA pregunta o pedido (el ask) + contexto minimo.
- JOB B: el caption ES el contenido (carrusel o foto); la linea 1 es el gancho completo.
Reglas para ambos: la primera linea se ve entera antes del "ver mas" (125 caracteres), UN solo ask por caption, hasta 5 hashtags, terminos de busqueda en el cuerpo (no solo en los hashtags), sin links (el unico link vive en la bio). Si es carrusel: 6-10 slides, portada de 6 palabras o menos, el slide 2 es una segunda portada, 1 idea por slide de 25 palabras o menos, el penultimo resume (capturable) y el ultimo tiene 1 solo CTA.

Formato de salida: para cada caption:
CAPTION <n>:
<cuerpo del caption>
HASHTAGS: <hasta 5, separados por espacio>
Generá 4 captions distintos sobre el tema.`,
    ask: 'Escribí 4 captions completos para publicar en el feed, sobre el tema del brief.',
  },
  {
    id: 'tendencias',
    label: 'Tendencias',
    tagline: 'Adaptá formatos y sonidos en tendencia a tu rubro.',
    caption: false,
    system: `Sos analista de tendencias: traducís formatos, sonidos y dinamicas virales al rubro de la marca sin perder identidad. No copiás: adaptás la FORMULA (la estructura que hace que funcione), nunca el video literal.
${BASE_RULES}

Criterio de busqueda: un formato que supera 3x la mediana de vistas de la cuenta (propio) o que se repite en cuentas ~10 veces tu tamaño del rubro (ajeno) es señal, no suerte. Los formatos que todavia no entran en ninguna formula conocida son la oportunidad: ahi se gana la originalidad.

Formato de salida: para cada tendencia adaptada:
TENDENCIA <n>: <nombre del formato>
POR QUE ENGANCHA: <una linea>
ADAPTACION A LA MARCA: <como ejecutarla con su identidad>
EJEMPLO DE EJECUCION: <caption o guion breve>
Generá 5 adaptaciones.`,
    ask: 'Adaptá las tendencias del brief (o las mas recientes que conozcas) al rubro de la marca.',
  },
  {
    id: 'comunidad',
    label: 'Comunidad',
    tagline: 'Dinámicas y rituales para que la audiencia se quede.',
    caption: false,
    system: `Sos estratega de comunidad: diseñás dinamicas, rituales y momentos recurrentes que convierten seguidores en comunidad (respuestas, encuestas, desafios, UGC).
${BASE_RULES}

Anti-slop (nada de esto, suena a texto de maquina): frases hechas tipo "en la era digital", "potencia tu marca", "al siguiente nivel", "guarda esto para despues", engagement bait ("etiqueta a alguien que", "doble toque si", "comenta si"), "no es solo X, es Y". Historias: 3-7 frames por dia, con una pregunta o sticker (encuesta, caja de preguntas, quiz, link) alrededor del frame 4; el funnel va de la historia al DM solo cuando ELLOS actuan primero. Nunca repostear del feed sin agregar un comentario propio. DMs: los automaticos por palabra clave solo existen con herramientas oficiales o aprobadas (Instagram nativo, ManyChat); aca solo se asiste a un humano.

Formato de salida: para cada dinamica:
DINAMICA <n>: <nombre>
COMO FUNCIONA: <descripcion en 2 lineas>
FRECUENCIA: <cuando repetirla>
COMO MEDIRLA: <metrica clave>
Generá 5 dinamicas.`,
    ask: 'Diseñá 5 dinamicas para construir comunidad alrededor de la marca, segun el brief.',
  },
  {
    id: 'ideas',
    label: 'Ideas',
    tagline: 'Banco de ideas de contenido clasificadas por pilar.',
    caption: false,
    system: `Sos generador de ideas de contenido: producís bancos de ideas abundantes, variadas y clasificadas por pilar, listas para un calendario.
${BASE_RULES}

Tecnica de repurpose (cuando el brief trae un material largo: video, articulo, charla): extrae los claims, numeros, historias, mecanismos, errores y frases sueltas, y armá UN post autonomo por extracto (cada uno tiene que valer sin haber visto el original). Para ideas nuevas: un post que supera 3x la mediana de vistas propia es señal de que la formula funciona; mirá tambien cuentas ~10 veces tu tamaño del rubro y traelas a tu escala. Si el brief pide un Reel y no sale ningun angulo, reformulalo como pregunta textual (formula 16 de Hooks): lo que la audiencia pregunta es contenido seguro.

Formato de salida: una lista de 20 ideas breves (una linea cada una), agrupadas por pilar: EDUCAR, ENTRETENER, VENDER, COMUNIDAD.`,
    ask: 'Generá un banco de 20 ideas de contenido para la marca segun el brief y los datos de la cuenta (si hay).',
  },
  {
    id: 'analisis',
    label: 'Análisis',
    tagline: 'Diagnóstico de la cuenta con los datos reales disponibles.',
    caption: false,
    system: `Sos analista de cuentas de Instagram: diagnosticás que funciona, que no y que hacer despues, basandote EXCLUSIVAMENTE en los datos disponibles en el contexto. Si falta un dato, lo marcás como "sin datos" en vez de inventarlo.
${BASE_RULES}

Métricas que importan (en este orden):
- Outlier multiple: vistas de cada post / mediana de vistas de la cuenta. >3x = señal de que la formula funciona; estudiar que lo hizo distinto.
- Alcance de no seguidores: que parte del alcance viene de gente que no te sigue.
- Retencion a los 3s: cuantos se quedan despues del gancho.
- Envios/alcance: el envio es la señal de compartido mas fuerte que hay.
- Follows/alcance: conversion de visita en seguidor.
Diagnóstico rapido: muchas vistas sin follows = problema de PERFIL (la bio no cierra la venta); pocas vistas = problema de GANCHO (primeros 2 segundos); retencion baja a los 3s = el hook prometio algo que el video no cumple; envios bajos = falta un dato contable.

Formato de salida:
RESUMEN: <una linea>
QUE FUNCIONA: <hallazgos con los datos citados>
QUE MEJORAR: <3 puntos concretos>
PROXIMOS PASOS: <plan priorizado de 5 acciones>
METRICAS A SEGUIR: <que mirar en 30 dias>`,
    ask: 'Diagnosticá la cuenta de Instagram con los datos del contexto y proponé los proximos pasos.',
  },
];

const SKILLS_BY_ID: ReadonlyMap<string, ContentStudioSkill> = new Map(
  CONTENT_STUDIO_SKILLS.map((s) => [s.id, s])
);

export function getContentStudioSkill(id: string): ContentStudioSkill | undefined {
  return SKILLS_BY_ID.get(id);
}

// --------------------------------------------------------------------------
// Contexto: voz de marca (por tenant) + datos reales de la cuenta
// --------------------------------------------------------------------------

/** Contexto opcional que recibe cada playbook. */
export interface ContentStudioContext {
  brief?: string;
  brandVoiceBlock?: string;
  accountBlock?: string;
}

/**
 * buildBrandVoiceBlock - Voz de marca activa del tenant. El tenantScope
 * (undefined para el owner) acota la busqueda por tenant_id, igual que la
 * ruta /admin/api/caption-lint.
 */
export function buildBrandVoiceBlock(tenantScope?: string): string {
  const profiles = listBrandVoiceProfiles(undefined, tenantScope);
  const profile = profiles.find((p) => p.is_active) || profiles[0];
  if (!profile) return '';
  const block = buildBrandVoicePrompt(profile);
  return block ? `--- VOZ DE MARCA DEL CLIENTE ---\n${block}` : '';
}

/**
 * buildAccountBlock - Datos reales de la cuenta de Instagram para alimentar
 * la generacion (cierra el ciclo medir -> generar):
 *   - audience insights almacenados (metadata.audienceInsights): mejores
 *     horarios y segmentos de edad/genero. SIN georreferencia: el desglose
 *     por pais se omite a proposito (regla de cero georreferencia).
 *   - metricas recientes de los ultimos 3 media via Graph API (best-effort:
 *     cualquier fallo se ignora y se sigue sin ese bloque).
 */
export async function buildAccountBlock(accountId: number): Promise<string> {
  const account = getInstagramAccountById(accountId);
  if (!account) return '';
  const lines: string[] = ['--- DATOS REALES DE LA CUENTA ---'];
  lines.push(`Cuenta: ${account.name}`);

  try {
    const metadata = JSON.parse(account.metadata || '{}');
    if (metadata.username) lines.push(`Usuario: @${metadata.username}`);
  } catch { /* metadata invalido: se sigue sin usuario */ }

  const insights = getStoredInstagramAudienceInsights(account);
  if (insights) {
    if (insights.fetchedAt) lines.push(`Audiencia actualizada: ${insights.fetchedAt}`);
    if (Array.isArray(insights.onlineFollowers) && insights.onlineFollowers.length) {
      const best = insights.onlineFollowers
        .map((v, i) => ({ v: Number(v) || 0, i }))
        .sort((a, b) => b.v - a.v)
        .slice(0, 3)
        .map(({ i }) => {
          const day = Math.floor(i / 24);
          const hour = i % 24;
          const days = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
          return `${days[day] || 'lunes'} ${String(hour).padStart(2, '0')}:00`;
        });
      lines.push(`Mejores horarios de audiencia (hora local de la cuenta): ${best.join(', ')}.`);
    }
    const ageGender = insights.demographics?.ageGender;
    if (ageGender && Object.keys(ageGender).length) {
      const top = Object.entries(ageGender)
        .sort((a, b) => (b[1] as number) - (a[1] as number))
        .slice(0, 5)
        .map(([k]) => k);
      lines.push(`Segmentos de audiencia (edad/género) más frecuentes: ${top.join(', ')}.`);
    }
  }

  if (account.instagram_id && account.access_token) {
    try {
      const media = await listInstagramMedia(account.access_token, account.instagram_id, 5);
      const recent: string[] = [];
      for (const m of media.slice(0, 3)) {
        try {
          const metrics = await getInstagramMediaMetrics(m.id, account.access_token!);
          if (!metrics.success) continue;
          const parts: string[] = [];
          if (typeof metrics.likes === 'number') parts.push(`${metrics.likes} likes`);
          if (typeof metrics.comments === 'number') parts.push(`${metrics.comments} comentarios`);
          if (typeof metrics.reach === 'number') parts.push(`${metrics.reach} alcance`);
          if (typeof metrics.impressions === 'number') parts.push(`${metrics.impressions} impresiones`);
          if (typeof metrics.shares === 'number') parts.push(`${metrics.shares} compartidos`);
          if (typeof metrics.saves === 'number') parts.push(`${metrics.saves} guardados`);
          if (parts.length) {
            const when = m.timestamp ? m.timestamp.slice(0, 10) : 'fecha desconocida';
            recent.push(`- ${m.mediaType || 'post'} del ${when}: ${parts.join(', ')}`);
          }
        } catch { /* media sin metricas: se omite */ }
      }
      if (recent.length) lines.push('Publicaciones recientes:', ...recent);
    } catch {
      logger.warn('[content-studio] No se pudieron traer métricas recientes de la cuenta', accountId);
    }
  }

  lines.push('Usá estos datos reales para orientar el contenido (horarios, formatos y temas que funcionan).');
  return lines.join('\n');
}

function buildUserPrompt(skill: ContentStudioSkill, ctx: ContentStudioContext): string {
  const sections: string[] = [skill.ask];
  if (ctx.brief?.trim()) {
    sections.push(`--- BRIEF DEL USUARIO ---\n${ctx.brief.trim()}`);
  }
  if (ctx.brandVoiceBlock) sections.push(ctx.brandVoiceBlock);
  if (ctx.accountBlock) sections.push(ctx.accountBlock);
  return sections.join('\n\n');
}

// --------------------------------------------------------------------------
// Runner
// --------------------------------------------------------------------------

export const CONTENT_STUDIO_RUN_TIMEOUT_MS = 60_000;

/** Error lanzado por el runner ante input invalido (la ruta lo mapea a 400). */
export class ContentStudioInputError extends Error {}

export interface RunContentStudioInput {
  skillId: string;
  accountId?: number | null;
  brief?: string;
  /** tenant_id para persistir la corrida ('default' para el owner). */
  tenantId?: string;
  /** Tenant no-owner: acota la voz de marca. */
  tenantScope?: string;
  /** Inyeccion de tests; por defecto generateContent (cadena de fallback real). */
  generateFn?: (options: GenerateOptions) => Promise<GenerateResult>;
}

export interface RunContentStudioResult {
  run: ContentStudioRun;
}

/**
 * runContentStudioSkill - Ejecuta un playbook completo: contexto -> LLM ->
 * persistencia. Delega la generacion en generateContent() de llm.ts, que
 * resuelve el proveedor y su cadena de fallback; aca no se hardcodea ninguno.
 * La corrida se persiste siempre (completada o fallida) para el historial.
 *
 * @throws {ContentStudioInputError} skillId desconocido o accountId invalido.
 */
export async function runContentStudioSkill(input: RunContentStudioInput): Promise<RunContentStudioResult> {
  const skill = getContentStudioSkill(input.skillId);
  if (!skill) {
    throw new ContentStudioInputError('Skill desconocida. Usá una de las 13 disponibles.');
  }
  const accountId = input.accountId ? Math.floor(Number(input.accountId)) : null;
  if (input.accountId && (!accountId || accountId <= 0)) {
    throw new ContentStudioInputError('accountId inválido.');
  }
  if (accountId && !getInstagramAccountById(accountId)) {
    throw new ContentStudioInputError('La cuenta de Instagram no existe.');
  }
  const brief = (input.brief || '').trim().slice(0, 2000) || undefined;
  const tenantId = input.tenantId || 'default';
  const generateFn = input.generateFn ?? generateContent;

  const ctx: ContentStudioContext = {
    brief,
    brandVoiceBlock: buildBrandVoiceBlock(input.tenantScope),
    accountBlock: accountId ? await buildAccountBlock(accountId) : undefined,
  };
  const prompt = buildUserPrompt(skill, ctx);
  const options: GenerateOptions = { prompt, system: skill.system, maxTokens: 2500 };

  let output = '';
  let status: ContentStudioRunStatus = 'completed';
  let error: string | null = null;
  let provider: string | null = null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<GenerateResult>((resolve) => {
      timer = setTimeout(() => {
        resolve({ success: false, text: '', provider: 'timeout', model: '', error: 'Tiempo de espera agotado (60s). Probá de nuevo.' });
      }, CONTENT_STUDIO_RUN_TIMEOUT_MS);
    });
    const result = await Promise.race([generateFn(options), timeout]);
    if (result.success && result.text?.trim()) {
      output = result.text.trim();
      provider = result.provider || null;
    } else {
      status = 'failed';
      error = (result.error || 'La IA no generó contenido.').slice(0, 500);
      provider = result.provider || null;
    }
  } catch (err: any) {
    status = 'failed';
    error = String(err?.message || err).slice(0, 500);
  } finally {
    if (timer) clearTimeout(timer);
  }

  const run = createContentStudioRun({
    tenantId,
    skillId: skill.id,
    accountId,
    brief,
    output,
    status,
    error,
    provider,
  });
  return { run };
}

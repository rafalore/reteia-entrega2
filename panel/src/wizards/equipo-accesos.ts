/**
 * equipo-accesos.ts - Guided tour of users, roles, security and compliance.
 *
 * Informational wizard (no feature toggles): users/roles, security and GDPR
 * are core modules (modules.ts CORE_MODULES) that always run and cannot be
 * switched off, so there is nothing to persist in feature_overrides. Each
 * step embeds a short usage tutorial (rendered with the shared
 * renderTutorialPanel from credential-tutorials.ts, the same component used
 * by credentialTutorialPanel()/serviceTutorialPanel()) and links to the real
 * admin pages plus their guides in docs/guides/.
 *
 * The coordinator wires applyEquipoSave into applyWizardSave for uniformity;
 * it intentionally returns an empty list because this area has no
 * toggleable features.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import { infoBox } from '../wizard-framework';
import { renderTutorialPanel, type CredentialTutorial } from './credential-tutorials';

/**
 * @summary Local tutorial for the "equipo" step. Ids are local on purpose:
 * they are not part of the CREDENTIAL_TUTORIALS/SERVICE_TUTORIALS registries
 * (owned by existing files) and simply render through the shared panel.
 */
const EQUIPO_TUTORIAL: CredentialTutorial = {
  id: 'equipo-accesos-roles',
  platform: 'Usuarios y roles',
  panelTitle: 'Cómo usar esta sección',
  summary: 'Acá se administra quién entra al panel y qué puede hacer cada persona: usuarios, contraseñas, doble factor (2FA) y permisos por rol.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/USERS_AND_ROLES.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a Usuarios',
      detail: 'Desde el menú lateral abrí <strong>Usuarios</strong> (dirección <strong>/admin/users</strong>). Vas a ver la lista de personas con acceso al panel, su rol y si tienen el doble factor configurado.',
    },
    {
      title: 'PASO 2 — Creá o editá un usuario',
      detail: 'Tocá <strong>Nuevo usuario</strong> para dar de alta a alguien: definí su nombre de usuario, contraseña inicial y rol. Para ajustar uno existente, entrá a su ficha desde la lista. Al crearlo, el panel muestra un código QR para que configure su 2FA con la app de autenticación.',
    },
    {
      title: 'PASO 3 — Revisá los permisos del rol',
      detail: 'Cada rol tiene permisos granulares (ver, editar, publicar, administrar) por sección del panel. Asigná el rol más chico que le alcance a la persona: si solo publica, no le des permisos de configuración.',
    },
    {
      title: 'PASO 4 — Probá el acceso',
      detail: 'Pedile a la persona que entre con sus credenciales y su código 2FA. Si algo falla, desde su ficha podés resetear el 2FA o reenviar la configuración.',
    },
  ],
  pitfalls: [
    'El dueño del panel (usuario principal) no se puede bloquear solo: conservá sus credenciales en un lugar seguro antes de tocar roles.',
    'Si una persona no ve una sección del menú, casi seguro es su rol (permiso de solo lectura o ausente), no un error: revisalo desde su ficha de usuario.',
    'Resetear el 2FA no desactiva la cuenta: la persona sigue entrando con su contraseña hasta que configure el nuevo código.',
  ],
};

const SEGURIDAD_TUTORIAL: CredentialTutorial = {
  id: 'equipo-accesos-seguridad',
  platform: 'Seguridad',
  panelTitle: 'Cómo usar esta sección',
  summary: 'La sección Seguridad concentra el estado de protección de la instalación: eventos de acceso, verificación en dos pasos y un escaneo automático de configuración.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/SECURITY.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a Seguridad',
      detail: 'Abrí <strong>Seguridad</strong> desde el menú lateral (dirección <strong>/admin/security</strong>). La pantalla resume la configuración de acceso: doble factor, sesiones y recomendaciones.',
    },
    {
      title: 'PASO 2 — Revisá los eventos',
      detail: 'Entrá a <strong>Eventos de seguridad</strong> (<strong>/admin/security/events</strong>) para ver quién entró, desde dónde y si hubo intentos fallidos. Cualquier acceso que no reconozcas merece cambiar la contraseña de ese usuario de inmediato.',
    },
    {
      title: 'PASO 3 — Corré el escaneo',
      detail: 'Desde <strong>/admin/security/scan</strong> ejecutá el análisis de configuración. Revisa los hallazgos en orden de gravedad (críticos primero) y seguí la recomendación de cada uno.',
    },
    {
      title: 'PASO 4 — Exigí 2FA al equipo',
      detail: 'Con el equipo ya dado de alta, volvé a Usuarios y confirmá que todos tengan el doble factor activo. Es el freno más efectivo contra contraseñas robadas.',
    },
  ],
  pitfalls: [
    'El escaneo no modifica nada: solo lee configuración y propone ajustes. Aplicarlos queda en manos tuyas.',
    'Los eventos de seguridad son de solo lectura: no se pueden editar ni borrar, a propósito.',
    'Un hallazgo crítico del escaneo no bloquea el panel, pero conviene resolverlo antes de seguir sumando integraciones.',
  ],
};

const CUMPLIMIENTO_TUTORIAL: CredentialTutorial = {
  id: 'equipo-accesos-cumplimiento',
  platform: 'Privacidad y datos (GDPR/LGPD)',
  panelTitle: 'Cómo usar esta sección',
  summary: 'La pantalla de Privacidad y datos centraliza lo que el panel guarda de las personas: consentimientos, retención y pedidos de acceso o borrado de datos (GDPR y su equivalente brasileña, LGPD).',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/GDPR_LGPD.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a Privacidad y datos',
      detail: 'Abrí <strong>Privacidad y datos</strong> desde el menú lateral (dirección <strong>/admin/gdpr</strong>). Vas a ver el resumen de datos personales guardados y las acciones de cumplimiento disponibles.',
    },
    {
      title: 'PASO 2 — Revisá qué datos se guardan',
      detail: 'Recorré las secciones (contactos, leads, métricas) para saber exactamente qué información personal tiene el panel de cada persona. Esto es lo que tenés que poder responder ante un pedido de acceso.',
    },
    {
      title: 'PASO 3 — Configurá la retención',
      detail: 'Definí cuánto tiempo se conservan los datos antes de la baja automática. Regla práctica: guardá solo lo que uses; menos datos guardados, menos datos que proteger.',
    },
    {
      title: 'PASO 4 — Atendé pedidos de acceso o borrado',
      detail: 'Si alguien pide ver o borrar sus datos, la pantalla te da el camino para exportarlos o eliminarlos de forma completa. Documentá cada pedido atendido con fecha y alcance.',
    },
  ],
  pitfalls: [
    'Borrar los datos de una persona no revierte publicaciones ya hechas en redes externas: eso se gestiona en cada plataforma.',
    'La retención configurada corre sola sobre datos nuevos; una baja masiva histórica se ejecuta desde esta misma pantalla.',
    'Esta configuración no reemplaza asesoría legal: te da las herramientas técnicas del panel para cumplir lo que tu jurisdicción exija.',
  ],
};

/**
 * applyEquipoSave - Save contract for the coordinator's applyWizardSave.
 *
 * Users, roles, security and GDPR are core modules (modules.ts CORE_MODULES):
 * they are not toggleable, so there is no feature flag to persist. The
 * function exists so applyWizardSave can wire every wizard uniformly, and
 * deliberately reports that nothing was saved.
 *
 * @param body - Submitted wizard data (ignored: no features in this area).
 * @returns Empty list: no features were saved.
 */
export function applyEquipoSave(_body: Record<string, unknown>): string[] {
  return [];
}

/**
 * equipoAccesosWizard - Guided tour of users, security and compliance.
 *
 * Three informational steps (equipo y roles, seguridad, cumplimiento), each
 * with an embedded short tutorial and links to the real admin pages and
 * their docs, plus an honest closing step. Re-runnable at any time.
 */
export const equipoAccesosWizard: Wizard = {
  id: 'equipo-accesos',
  title: 'Equipo, accesos y cumplimiento',
  description: 'Recorrido guiado por las secciones de usuarios y roles, seguridad y privacidad de datos: qué hace cada una, dónde entrar y con qué guía paso a paso.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  doneUrl: '/admin/users',
  steps: [
    {
      id: 'equipo',
      title: 'Equipo y roles',
      intro: 'Quién entra al panel y qué puede hacer cada persona. Todo lo de este paso se administra desde la sección Usuarios; acá te mostramos el recorrido.',
      render: () => `
        ${renderTutorialPanel(EQUIPO_TUTORIAL)}
        ${infoBox('info', 'Dónde se administra', `
          <ul>
            <li><strong>Usuarios y roles</strong>: <a href="/admin/users">/admin/users</a> — altas, roles y doble factor (2FA) del equipo.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Buena práctica', 'Dé el rol más chico que le alcance a cada persona: los permisos de más generan errores y riesgos, no comodidad.')}
        <p><a href="/admin/docs/guides/USERS_AND_ROLES.md" target="_blank" rel="noopener">Guía paso a paso de usuarios y roles →</a></p>
      `,
    },
    {
      id: 'seguridad',
      title: 'Seguridad',
      intro: 'Estado de protección de la instalación: eventos de acceso, doble factor y escaneo de configuración. Nada de esto se puede apagar: es el núcleo del panel.',
      render: () => `
        ${renderTutorialPanel(SEGURIDAD_TUTORIAL)}
        ${infoBox('info', 'Dónde se administra', `
          <ul>
            <li><strong>Seguridad</strong>: <a href="/admin/security">/admin/security</a> — resumen y recomendaciones.</li>
            <li><strong>Eventos</strong>: <a href="/admin/security/events">/admin/security/events</a> — registro de accesos e intentos fallidos.</li>
            <li><strong>Escaneo</strong>: <a href="/admin/security/scan">/admin/security/scan</a> — análisis de configuración con hallazgos ordenados por gravedad.</li>
          </ul>
        `)}
        <p><a href="/admin/docs/guides/SECURITY.md" target="_blank" rel="noopener">Guía paso a paso de seguridad →</a></p>
      `,
    },
    {
      id: 'cumplimiento',
      title: 'Cumplimiento (GDPR/LGPD)',
      intro: 'Qué datos personales guarda el panel, cuánto tiempo los conserva y cómo atender pedidos de acceso o borrado.',
      render: () => `
        ${renderTutorialPanel(CUMPLIMIENTO_TUTORIAL)}
        ${infoBox('info', 'Dónde se administra', `
          <ul>
            <li><strong>Privacidad y datos</strong>: <a href="/admin/gdpr">/admin/gdpr</a> — consentimientos, retención y pedidos de acceso o borrado.</li>
          </ul>
        `)}
        <p><a href="/admin/docs/guides/GDPR_LGPD.md" target="_blank" rel="noopener">Guía paso a paso de GDPR/LGPD →</a></p>
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Este asistente no cambia ninguna configuración: es un recorrido con accesos directos.',
      render: (_ctx: WizardStepContext) => `
        ${infoBox('success', 'Recorrido completo', `
          <ul>
            <li>Equipo y roles: <a href="/admin/users">/admin/users</a></li>
            <li>Seguridad: <a href="/admin/security">/admin/security</a></li>
            <li>Cumplimiento: <a href="/admin/gdpr">/admin/gdpr</a></li>
          </ul>
        `)}
        <p>Usuarios, seguridad y privacidad son parte del núcleo del panel: siempre están activos y no tienen interruptor en Módulos. Las guías quedan enlazadas en cada paso para cuando las necesites.</p>
      `,
    },
  ],
};

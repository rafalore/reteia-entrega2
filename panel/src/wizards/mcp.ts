/**
 * mcp.ts - Model Context Protocol server setup wizard
 *
 * Defines the guided configuration flow that enables a secure MCP endpoint so
 * external agents such as SgChat can query limited read-only panel state.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, codeBlock
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * mcpWizard - Guided setup for enabling the MCP server.
 *
 * Lets administrators enable the /mcp endpoint, set the public panel URL,
 * configure a secret API key and restrict the tools that external clients are
 * allowed to invoke.
 */
export const mcpWizard: Wizard = {
  id: 'mcp',
  title: 'MCP / SgChat',
  description: 'Habilitá el servidor MCP para que agentes externos consulten el estado del panel de forma segura.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6v6H9z"/><path d="M9 1v3"/><path d="M15 1v3"/><path d="M9 20v3"/><path d="M15 20v3"/></svg>',
  steps: [
    {
      id: 'what',
      title: '¿Qué es MCP?',
      intro: 'MCP (Model Context Protocol) permite que herramientas externas como SgChat consulten datos del panel.',
      render: () => `
        ${infoBox('info', 'Model Context Protocol', 'MCP es un protocolo abierto que conecta modelos de IA con fuentes de datos y herramientas. En este panel, habilita un endpoint seguro con funciones limitadas de solo lectura.')}
        ${infoBox('tip', 'Caso de uso', 'Con MCP, SgChat puede responder preguntas como "¿Cuál fue la última publicación?" o "¿Hay errores de publicación?" sin exponer datos sensibles.')}
        ${officialLink('https://modelcontextprotocol.io/introduction', 'Documentación oficial de MCP')}
      `,
    },
    {
      id: 'enable',
      title: 'Habilitar el servidor MCP',
      intro: 'Activá el servidor y configurá la URL base del panel.',
      fields: [
        { name: 'mcp_enabled', label: 'Habilitar servidor MCP', type: 'checkbox', help: 'Al activarlo, el endpoint /mcp estará disponible.' },
        { name: 'panel_url', label: 'URL del panel', type: 'url', placeholder: 'https://panel.ejemplo.com', help: 'Es la dirección pública con la que accedés a este panel desde internet; la usan los clientes MCP para conectarse.' },
      ],
    },
    {
      id: 'security',
      title: 'API key y tools permitidas',
      intro: 'Definí una API key secreta y qué funciones pueden ejecutar los clientes.',
      // Default allowed_tools is a read-only allow-list; the server must reject any tool not listed.
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('mcp')}
        ${infoBox('warning', 'API key secreta', 'Generá una key larga y aleatoria. Compartila solo con SgChat o el cliente MCP autorizado.')}
        ${renderWizardFields([
          { name: 'mcp_api_key', label: 'API key de MCP', type: 'password', placeholder: 'mcp_...', help: 'La inventás vos: una clave larga y aleatoria (ver el tutorial de arriba). Se cifra al guardarse.' },
          { name: 'allowed_tools', label: 'Tools permitidas', type: 'textarea', value: ctx.data.allowed_tools || 'get_publication_status\nget_recent_analytics\nget_deploy_status\nget_content_inventory', rows: 6, help: 'Una tool por línea. Estas son las funciones que podrá llamar el cliente MCP.' },
        ], ctx.data)}
      `,
    },
    {
      id: 'test',
      title: 'Test de conexión',
      intro: 'Verificá que el cliente pueda conectarse al endpoint MCP.',
      skippable: true,
      render: (ctx: WizardStepContext) => {
        // Normalize the panel URL: trim a trailing slash so the endpoint does not become //mcp.
        const url = String(ctx.data.panel_url || 'http://localhost:4322').replace(/\/$/, '');
        return `
          ${infoBox('info', 'Endpoint de prueba', `El cliente MCP debe apuntar a: <code>${url}/mcp</code>`)}
          ${codeBlock(`curl -H "Authorization: Bearer $MCP_API_KEY" ${url}/mcp`, 'bash')}
          ${infoBox('tip', 'Diagnóstico', 'Si el test falla, verificá que el servidor MCP esté habilitado, que la URL sea pública y que el firewall permita el tráfico.')}
        `;
      },
    },
  ],
};

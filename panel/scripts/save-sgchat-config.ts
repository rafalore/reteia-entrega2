import { saveSgChatMcpConfig } from '../src/mcp/sgchat';

saveSgChatMcpConfig({
  enabled: true,
  baseUrl: 'https://chat.comway.com.ar',
  tenantId: 'comway',
  email: 'reteia@comway.com.ar',
  password: 'ReteiaMCP2026!',
  clientId: 'reteia-panel',
  timeoutMs: 30000,
  toolCallPath: '/api/mcp-connectors/tools/{name}/call',
  toolCallBody: 'arguments-only',
  guardFailClosed: true,
});

console.log('SgChat MCP config saved.');

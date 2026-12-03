import {
  sgchatLlmRoute,
  sgchatGuardCheck,
  sgchatRagQuery,
  sgchatChatSend,
  testSgChatMcpConnection,
} from '../src/mcp/sgchat';

async function main() {
  console.log('=== Test connection (JWT + discovery) ===');
  const conn = await testSgChatMcpConnection();
  console.log(conn);

  console.log('\n=== llm.route ===');
  const llm = await sgchatLlmRoute({
    messages: [{ role: 'user', content: 'Respondé únicamente la palabra Pong' }],
    max_tokens: 5,
  });
  console.log(llm);

  console.log('\n=== guard.check ===');
  const guard = await sgchatGuardCheck({
    text: 'Este es un mensaje de prueba sin problemas',
    direction: 'in',
  });
  console.log(guard);

  console.log('\n=== rag.query ===');
  const rag = await sgchatRagQuery({ query: 'reteia-e2e-kb-check', top_k: 3 });
  console.log(rag);

  console.log('\n=== chat.send ===');
  const chat = await sgchatChatSend({
    identity_id: 'reteia-e2e-test',
    message: 'Hola desde Reteia E2E',
    channel: 'api',
  });
  console.log(chat);
}

main().catch(console.error);

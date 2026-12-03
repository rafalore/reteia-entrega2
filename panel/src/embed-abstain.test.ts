// GNORM CW16: company-knowledge chat abstains deterministically when the question is not in the documents.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { db } from './db';
import { answerEmbedQuestion } from './embed';

let id = 0;
beforeAll(() => {
  id = Number(db.prepare("INSERT INTO knowledge_sources (company_id, type, uri, status, extracted_text) VALUES (1, 'qa', 'cw16-horarios', 'ready', 'Horario de atencion: lunes a viernes de 9 a 18. Soporte tecnico por WhatsApp.')").run().lastInsertRowid);
});
afterAll(() => { db.prepare('DELETE FROM knowledge_sources WHERE id = ?').run(id); });

describe('company knowledge abstention gate', () => {
  it('question with no term in any document -> abstains without calling the LLM', async () => {
    const r = await answerEmbedQuestion('cuanto cuesta el plan enterprise anual', []);
    expect(r.usedKb).toBe(false);
    expect(r.answer).toContain('No encontré esa información en los documentos');
  });
});

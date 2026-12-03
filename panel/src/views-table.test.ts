import { describe, expect, test } from 'bun:test';
import { dataTable } from './views-table';

describe('dataTable (GNORM N41)', () => {
  test('renders table-wrap > table > thead/tbody with header cells in order', () => {
    const html = dataTable(['ID', '<span class="sr-only">Acciones</span>'], '<tr><td>1</td><td></td></tr>');
    const flat = html.replace(/\s+</g, '<');
    expect(flat).toBe('<div class="table-wrap"><table><thead><tr><th>ID</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody><tr><td>1</td><td></td></tr></tbody></table></div>');
  });
  test('empty body keeps a valid table', () => {
    expect(dataTable(['A'], '')).toContain('<tbody></tbody>');
  });
});

import { describe, expect, test } from 'bun:test';
import { dataTable } from './views-table';

describe('dataTable (GNORM N41)', () => {
  test('renders table-wrap > table > thead/tbody with header cells in order', () => {
    const html = dataTable(['ID', { html: '<span class="sr-only">Acciones</span>' }], '<tr><td>1</td><td></td></tr>');
    const flat = html.replace(/\s+</g, '<');
    expect(flat).toBe('<div class="table-wrap"><table><thead><tr><th>ID</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody><tr><td>1</td><td></td></tr></tbody></table></div>');
  });
  test('string header cells are escaped by default (1013 LOW)', () => {
    const html = dataTable(['<img src=x onerror=alert(1)>'], '');
    expect(html).toContain('<th>&lt;img src=x onerror=alert(1)&gt;</th>');
    expect(html).not.toContain('<img');
  });
  test('empty body keeps a valid table', () => {
    expect(dataTable(['A'], '')).toContain('<tbody></tbody>');
  });
});

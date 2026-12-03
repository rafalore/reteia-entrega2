/**
 * views-table.ts - shared admin table markup (GNORM N41 dedup of src/views.ts).
 * Same DOM as the hand-written tables it replaces: div.table-wrap > table > thead > tr > th* + tbody.
 * Header cells are escaped text by default; pass { html } for an intentional trusted fragment (1013 LOW).
 * Body is pre-rendered rows.
 */
import { escapeHtml } from './accessibility';

export type TableHeader = string | { html: string };

export function dataTable(headers: TableHeader[], bodyRows: string): string {
  return `<div class="table-wrap"><table>
          <thead>
            <tr>${headers.map((h) => `<th>${typeof h === 'string' ? escapeHtml(h) : h.html}</th>`).join('')}</tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table></div>`;
}

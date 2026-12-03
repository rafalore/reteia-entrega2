/**
 * views-table.ts - shared admin table markup (GNORM N41 dedup of src/views.ts).
 * Same DOM as the hand-written tables it replaces: div.table-wrap > table > thead > tr > th* + tbody.
 * Header cells are trusted HTML (static labels or already-escaped fragments), body is pre-rendered rows.
 */
export function dataTable(headers: string[], bodyRows: string): string {
  return `<div class="table-wrap"><table>
          <thead>
            <tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table></div>`;
}

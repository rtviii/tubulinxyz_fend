'use client';

// Compact table renderer for grounded assistant answers. Used both for the
// structured `data.table` channel (ViewerAssistantPanel) and as the render
// target for a stray markdown pipe-table caught by AssistantAnswer. A house table:
// mono-caps column heads over a rule, hairlines between rows, no fills.

import type { AssistantTableData } from './types';

export function AssistantTable({ table, className = '' }: { table: AssistantTableData; className?: string }) {
  const { columns, rows } = table;
  if (columns.length === 0 || rows.length === 0) return null;
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full border-collapse text-[11px] text-hb-ink-2">
        <thead>
          <tr className="border-b border-hb-head-rule">
            {columns.map((col, i) => (
              <th key={i} className="hb-label text-left px-1.5 py-1 align-top first:pl-0" style={{ color: 'var(--hb-th-ink)', fontWeight: 500 }}>
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-b border-hb-row-line last:border-0">
              {columns.map((_, ci) => (
                <td key={ci} className="px-1.5 py-1 align-top first:pl-0">
                  {row[ci] == null ? '' : String(row[ci])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

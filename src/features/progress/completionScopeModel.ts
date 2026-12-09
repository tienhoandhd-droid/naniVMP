export const SCOPE_STAGES = ['validation', 'report', 'vmp'] as const;
export type ScopeStage = typeof SCOPE_STAGES[number];
export interface CompletionScopeRow {
  id: string; area: string; line: string; excluded_reason: string;
  validation_date: string | null; report_date: string | null; vmp_date: string | null;
}
export interface CompletionScope { confirmed: true; rows: CompletionScopeRow[] }
function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
/** Untrusted snapshots fail closed; the server additionally checks today/protocol/rights. */
export function parseCompletionScope(value: unknown): CompletionScope | null {
  if (!value || typeof value !== 'object') return null;
  const s = value as CompletionScope;
  if (Object.keys(s).sort().join(',') !== 'confirmed,rows') return null;
  if (s.confirmed !== true || !Array.isArray(s.rows) || !s.rows.length || s.rows.length > 100) return null;
  const ids = new Set<string>(), places = new Set<string>();
  for (const r of s.rows) {
    if (!r || typeof r !== 'object' || !['id','area','line','excluded_reason'].every(k => typeof r[k as keyof CompletionScopeRow] === 'string')) return null;
    if (Object.keys(r).sort().join(',') !== 'area,excluded_reason,id,line,report_date,validation_date,vmp_date'
      || r.id.length > 100 || r.area.length > 200 || r.line.length > 200 || r.excluded_reason.length > 1000
      || (r.excluded_reason !== '' && !r.excluded_reason.trim())) return null;
    const place = `${r.area.trim().toLowerCase()}\0${r.line.trim().toLowerCase()}`;
    if (!r.id.trim() || !r.area.trim() || ids.has(r.id) || places.has(place)) return null;
    ids.add(r.id); places.add(place);
    let previous: string | null = null;
    for (const stage of SCOPE_STAGES) {
      const d = r[`${stage}_date`];
      if (d !== null && !validDate(d)) return null;
      if (stage !== 'validation' && d && (!previous || d < previous)) return null;
      previous = d;
    }
  }
  return s;
}
export function completionScopeSummary(value: unknown, stage: ScopeStage = 'vmp') {
  const scope = parseCompletionScope(value);
  const required = scope?.rows.filter(r => !r.excluded_reason.trim()) ?? [];
  const done = required.filter(r => r[`${stage}_date`]).length;
  return { total: required.length, done, excluded: (scope?.rows.length ?? 0) - required.length,
    complete: required.length > 0 && done === required.length,
    date: required.length > 0 && done === required.length
      ? required.map(r => r[`${stage}_date`]!).sort().at(-1)! : null };
}

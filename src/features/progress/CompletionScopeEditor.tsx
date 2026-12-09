import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { loadCompletionScope, saveCompletionScope, type CompletionScopeSnapshot } from './completionScopeApi.ts';
import { completionScopeSummary, SCOPE_STAGES, type CompletionScopeRow, type ScopeStage } from './completionScopeModel.ts';
import { bangkokCalendarDate } from '../../lib/vmpDeadlineModel.ts';
const todayISO = () => bangkokCalendarDate(new Date());
import './completionScope.css';
const LABELS: Record<ScopeStage, string> = { validation: 'Xong thẩm định', report: 'Xong báo cáo', vmp: 'Xong VMP' };
const newRow = (): CompletionScopeRow => ({id: crypto.randomUUID(), area: '', line: '', excluded_reason: '', validation_date: null, report_date: null, vmp_date: null});
export interface CompletionScopeDraft { version: number; rows: CompletionScopeRow[]; configuring: boolean; confirmed: boolean; reason: string }
export default function CompletionScopeEditor({ validationCode, blocked, beginSave, finishSave, onSaved, onScopeLoaded, draftRef, onDirtyChange, onSaveError }: {
  validationCode: string; blocked: boolean; beginSave: () => boolean; finishSave: () => void; onSaved: () => void; onScopeLoaded: (active: boolean | null) => void; draftRef: MutableRefObject<CompletionScopeDraft | null>; onDirtyChange: (dirty: boolean) => void; onSaveError: (message: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<CompletionScopeSnapshot | null>(null);
  const [rows, setRows] = useState<CompletionScopeRow[]>([]);
  const [configuring, setConfiguring] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const alive = useRef(true);
  const savingRef = useRef(false);
  useEffect(() => {
    alive.current = true;
    let active = true, request = 0;
    const load = () => {
      if (savingRef.current) return;
      const id = ++request;
      onScopeLoaded(null);
      setSnapshot(null); setError(''); setRows([]); setConfiguring(false); setConfirmed(false); setReason('');
      loadCompletionScope(validationCode).then(d => {
        if (!active || id !== request) return;
        const draft = draftRef.current;
        if (draft && draft.version !== d.version) {
          setError('Hạng mục đã đổi trong lúc có bản nháp. Bỏ bản nháp và tải lại trước khi sửa.');
          return;
        }
        setSnapshot(d); setRows(draft?.rows ?? d.scope?.rows ?? []);
        setConfiguring(draft?.configuring ?? false); setConfirmed(draft?.confirmed ?? false); setReason(draft?.reason ?? '');
        onScopeLoaded(d.scope !== null);
      }).catch(e => { if (active && id === request) setError((e as Error).message); });
    };
    load();
    const visible = () => { if (document.visibilityState !== 'hidden') load(); };
    window.addEventListener('focus', visible);
    return () => { active = false; alive.current = false; window.removeEventListener('focus', visible); };
  }, [validationCode, retry, onScopeLoaded, draftRef]);
  const change = (id: string, key: keyof CompletionScopeRow, value: string) => setRows(rs => rs.map(r => r.id === id ? {...r, [key]: value || (key.endsWith('_date') ? null : '')} : r));
  const scope = { confirmed: true as const, rows };
  const summary = completionScopeSummary(scope);
  const dirty = snapshot && JSON.stringify(rows) !== JSON.stringify(snapshot.scope?.rows ?? []);
  useEffect(() => {
    if (!snapshot) return;
    draftRef.current = dirty ? { version: snapshot.version, rows, configuring, confirmed, reason } : null;
    onDirtyChange(!!dirty);
  }, [snapshot, dirty, rows, configuring, confirmed, reason, draftRef, onDirtyChange]);
  const reload = () => { draftRef.current = null; onDirtyChange(false); setRetry(n => n + 1); };
  const canEdit = (stage: ScopeStage) => !!snapshot?.editable_fields.includes(`actual_${stage}_date`);
  const editable = !!snapshot && (snapshot.can_configure || SCOPE_STAGES.some(canEdit));
  const submit = async () => {
    if (!snapshot || !dirty || !confirmed || !reason.trim() || blocked || savingRef.current || !beginSave()) return;
    savingRef.current = true; setSaving(true); setError('');
    let saved = false;
    try {
      await saveCompletionScope(validationCode, scope, snapshot.version, reason);
      saved = true;
      // Successful mutation is acknowledged before closing. Parent reloads canonical data.
      draftRef.current = null;
      if (alive.current) onDirtyChange(false);
      onSaved();
    } catch (e) { const message = (e as Error).message; onSaveError(message); if (alive.current) setError(message); }
    finally {
      savingRef.current = false; finishSave();
      if (alive.current && !saved) setSaving(false);
    }
  };
  return <section className="completion-scope" data-completion-scope aria-label="Phạm vi khu vực/dây chuyền">
    <h3>Phạm vi khu vực/dây chuyền</h3>
    {!snapshot && !error && <p role="status">Đang kiểm tra phạm vi và quyền cập nhật…</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" disabled={saving || blocked} onClick={reload}>Bỏ bản nháp và tải lại phạm vi</button></div>}
    {snapshot && <>
      {!snapshot.scope && !configuring ? <>
        <p>Hạng mục này đang dùng tiến độ chung. Với đề cương có nhiều nơi thực hiện, hãy khai báo đầy đủ phạm vi để theo dõi từng nơi.</p>
        {snapshot.can_configure && <button type="button" disabled={blocked} onClick={() => {setConfiguring(true); setRows([newRow()]);}}>Khai báo khu vực/dây chuyền</button>}
      </> : <>
        <p className="completion-scope-summary" role="status">{snapshot.scope ? 'Đã lưu' : 'Bản nháp'}: hoàn thành {completionScopeSummary(snapshot.scope ?? scope).done}/{completionScopeSummary(snapshot.scope ?? scope).total} khu vực/dây chuyền{snapshot.scope && completionScopeSummary(snapshot.scope).excluded > 0 ? ` · ${completionScopeSummary(snapshot.scope).excluded} không áp dụng` : ''}.</p>
        <p>Đề cương dùng chung. Các bước tổng được tính từ tất cả phạm vi áp dụng; ngày tổng là ngày hoàn thành muộn nhất.</p>
        {!snapshot.protocol_date && <p>Cần lưu ngày hoàn thành đề cương chung trước khi nhập ngày thẩm định từng nơi.</p>}
        <fieldset disabled={saving || blocked} className="completion-scope-fields">
          <legend className="sr-only">Tiến độ từng khu vực/dây chuyền</legend>
          {rows.map((r, i) => <fieldset key={r.id} className="completion-scope-row" data-scope-row={r.id}>
            <legend>Phạm vi {i + 1}{r.excluded_reason.trim() ? ' · Không áp dụng' : ''}</legend>
            <div className="completion-scope-grid">
              <label>Khu vực<input value={r.area} disabled={!snapshot.can_configure} maxLength={200} onChange={e => change(r.id, 'area', e.target.value)} /></label>
              <label>Dây chuyền<input value={r.line} disabled={!snapshot.can_configure} maxLength={200} onChange={e => change(r.id, 'line', e.target.value)} /></label>
            </div>
            <div className="completion-scope-grid">
              {SCOPE_STAGES.map(stage => <label key={stage}>{LABELS[stage]}<input type="date" data-scope-stage={stage} value={r[`${stage}_date`] ?? ''} max={todayISO()} disabled={!canEdit(stage) || !!r.excluded_reason.trim()} onChange={e => change(r.id, `${stage}_date`, e.target.value)} /></label>)}
            </div>
            <label>Lý do không áp dụng (để trống nếu phải thực hiện)<input value={r.excluded_reason} maxLength={1000} disabled={!snapshot.can_configure} onChange={e => change(r.id, 'excluded_reason', e.target.value)} /></label>
            {!snapshot.scope?.rows.some(saved => saved.id === r.id) && snapshot.can_configure && <button type="button" onClick={() => setRows(rs => rs.filter(item => item.id !== r.id))}>Bỏ dòng chưa lưu</button>}
          </fieldset>)}
          {snapshot.can_configure && rows.length < 100 && <button type="button" onClick={() => setRows(rs => [...rs, newRow()])}>Thêm khu vực/dây chuyền</button>}
          {editable && <>
            <label>Lý do cập nhật phạm vi<textarea value={reason} maxLength={1000} onChange={e => setReason(e.target.value)} /></label>
            <label className="completion-scope-confirm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{snapshot.can_configure ? 'Tôi xác nhận danh sách đã đủ các khu vực/dây chuyền phải thực hiện và các lý do không áp dụng.' : 'Tôi xác nhận ngày hoàn thành vừa nhập đúng thực tế.'}</label>
            {dirty && <p>Bản nháp: xong {summary.done}/{summary.total} phạm vi áp dụng. Chỉ tính vào tiến độ sau khi lưu.</p>}
            {dirty && <button type="button" onClick={reload}>Bỏ thay đổi phạm vi</button>}
            <button type="button" data-save-completion-scope disabled={!dirty || !confirmed || !reason.trim() || !rows.length} onClick={submit}>{saving ? 'Đang lưu phạm vi…' : 'Lưu phạm vi và tiến độ từng nơi'}</button>
          </>}
        </fieldset>
      </>}
      {blocked && <p>Lưu hoặc bỏ các thay đổi ở tiến độ chung trước khi sửa phạm vi.</p>}
    </>}
  </section>;
}

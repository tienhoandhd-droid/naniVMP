import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { buildPlanningSheetWorkflow } from '../../scripts/build-planning-sheet-workflow.mjs';

test('the worker bundle includes no UI runtime', async () => {
  const { metafile } = await build({
    entryPoints: [fileURLToPath(new URL('../../scripts/planning-sheet-sync.mjs', import.meta.url))],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    target: 'es2022',
    minify: true,
    metafile: true,
  });
  const bundledInputs = Object.values(metafile.outputs).flatMap(({ inputs }) =>
    Object.keys(inputs).filter((path) => inputs[path].bytesInOutput > 0),
  );
  assert.deepEqual(bundledInputs.filter((path) =>
    /(?:^|\/)node_modules\/(?:react|react-dom|lucide-react)(?:\/|$)/.test(path),
  ), []);
});

test('the generated reconcile node creates the weekly plan in a bare VM', async () => {
  const workflow = await buildPlanningSheetWorkflow();
  const period = { kind: 'week', start: '2026-12-07', end: '2026-12-13' };
  const entry = {
    id: '90000000-0000-4000-8000-000000000001',
    code: 'A',
    plan_item_id: 'A',
    period_kind: 'week',
    period_start: period.start,
    scheduled_on: period.start,
    stage: 'report',
    objective: 'Duyệt báo cáo',
    version: 3,
  };
  const activity = {
    id: 'A', code: 'A', obj: 'A', name: 'Công việc A', year: 2026,
    state: 'active', st: 'todo', type: 'PQ', dept: 'xsx', area: 'C1',
  };
  const spreadsheetId = 'test-planning-workbook';
  const properties = { sheetId: 7, title: 'Private tab', gridProperties: { rowCount: 100, columnCount: 12 } };
  const metadata = { spreadsheetId, sheets: [{ properties }] };
  const grid = { spreadsheetId, sheets: [{
    properties, data: [{ startColumn: 0, rowData: [] }, { startColumn: 11, rowData: [] }],
  }] };
  const upstream = {
    'Lấy lượt đồng bộ': { payload: {
      spreadsheet_id: spreadsheetId,
      generated_at: '2026-12-07T04:00:00Z',
      entries: [entry],
      snapshots: [{
        period, snapshot: { activities: [activity], entries: [entry], people: [], can_edit: false },
      }],
    } },
    'Đọc cấu trúc bảng tính': metadata,
  };
  function runNode(name, input) {
    const { jsCode } = workflow.nodes.find((node) => node.name === name).parameters;
    const [result] = runInNewContext('(function () {\n' + jsCode + '\n})()', {
      Object: new Proxy(Object, {
        get(target, key) {
          if (['defineProperty', 'getOwnPropertyDescriptor', 'getOwnPropertyNames', 'getPrototypeOf'].includes(key)) {
            throw new Error('WORKER_EXPORT_INTROSPECTION_UNAVAILABLE');
          }
          return Reflect.get(target, key);
        },
      }),
      $input: { first: () => ({ json: input }) },
      $: (ref) => ({ item: { json: upstream[ref] } }),
    });
    return result.json;
  }

  upstream['Chuẩn bị vùng đọc'] = runNode('Chuẩn bị vùng đọc', metadata);
  const { requests, identityChecks, warnings, inbound } = runNode('Đối chiếu kế hoạch', grid);
  const { properties: added } = requests.find((request) => request.addSheet).addSheet;
  assert.equal(added.title, '07.12–13.12.2026');
  assert.equal(identityChecks.length, 1);
  assert.equal(identityChecks[0].id, entry.id);
  assert.equal(identityChecks[0].sheetId, added.sheetId);
  const rowValues = requests.flatMap(({ updateCells }) =>
    updateCells?.start.rowIndex === 6 ? updateCells.rows[0].values : [],
  ).map(({ userEnteredValue }) => userEnteredValue?.stringValue);
  assert.ok(rowValues.includes('A\nCông việc A\nDuyệt báo cáo'));
  assert.ok(rowValues.includes('Xưởng sản xuất\nC1'));
  assert.equal(warnings.length, 0);
  assert.equal(inbound.length, 0);
});

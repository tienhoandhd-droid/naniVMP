import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

import { parse } from "@babel/parser";

const CLASSIFICATION_START = "-- SOURCE_RPC_INVENTORY_BEGIN";
const CLASSIFICATION_END = "-- SOURCE_RPC_INVENTORY_END";
const COMPLETION_SCOPE_REVIEWED_RPC = new Map([
  ["rpc_get_completion_scope", {identity: "rpc_get_completion_scope(text)", classification: "guarded_explicit"}],
  ["rpc_save_completion_scope", {identity: "rpc_save_completion_scope(text,jsonb,integer,text)", classification: "guarded_explicit"}],
]);
const WORK_PLANNING_REVIEWED_RPC = new Map([
  ["rpc_work_plan_sheet_status", {identity: "rpc_work_plan_sheet_status()", classification: "guarded_explicit"}],
  ["rpc_cancel_work_plan", {identity: "rpc_cancel_work_plan(uuid,integer,text)", classification: "guarded_explicit"}],
  ["rpc_get_work_planning", {identity: "rpc_get_work_planning(text,date)", classification: "guarded_explicit"}],
  ["rpc_save_work_plan", {identity: "rpc_save_work_plan(text,text,date,date,text,text,uuid,integer,text)", classification: "guarded_explicit"}],
]);
const CATALOG_V2_REVIEWED_RPC = new Map([
  ["rpc_preview_catalog_change_v2", {
    identity: "rpc_preview_catalog_change_v2(uuid)",
    classification: "guarded_explicit",
  }],
  ["rpc_apply_catalog_change_v2", {
    identity: "rpc_apply_catalog_change_v2(uuid,text,integer,jsonb,boolean)",
    classification: "guarded_explicit",
  }],
]);
const MANUAL_DEADLINE_REVIEWED_RPC = new Map([
  ["rpc_update_planned_deadlines", {
    identity: "rpc_update_planned_deadlines(text,jsonb,text,integer,boolean)",
    classification: "guarded_explicit",
  }],
]);
const ASSIGNED_PROGRESS_REVIEWED_RPC = new Map([
  ["rpc_my_editable_progress_rights", {
    identity: "rpc_my_editable_progress_rights()",
    classification: "guarded_explicit",
  }],
]);
const SOURCE_ACCESS_REVIEWED_RPC = new Map([
  ["rpc_export_source_objects", {
    identity: "rpc_export_source_objects(text,text,jsonb,jsonb,integer)",
    classification: "guarded_explicit",
  }],
  ["rpc_list_source_objects", {
    identity: "rpc_list_source_objects(text,text,jsonb,jsonb,integer,boolean,uuid)",
    classification: "guarded_explicit",
  }],
  ["rpc_list_source_workshop_coverage", {
    identity: "rpc_list_source_workshop_coverage(text,jsonb,integer)",
    classification: "guarded_explicit",
  }],
  ["rpc_set_source_workshop_scope_grant", {
    identity: "rpc_set_source_workshop_scope_grant(uuid,uuid,text,text,text,boolean,text,integer)",
    classification: "guarded_explicit",
  }],
  ["rpc_source_field_suggestions", {
    identity: "rpc_source_field_suggestions(text,text,text,jsonb,integer)",
    classification: "guarded_explicit",
  }],
  ["rpc_source_object_facets", {
    identity: "rpc_source_object_facets(text,jsonb)",
    classification: "guarded_explicit",
  }],
  ["rpc_source_qa_candidates", {
    identity: "rpc_source_qa_candidates(text,jsonb,integer,uuid[])",
    classification: "guarded_explicit",
  }],
  ["rpc_source_workshop_scope_choices", {
    identity: "rpc_source_workshop_scope_choices(text,text,text,jsonb,integer)",
    classification: "guarded_explicit",
  }],
]);
const SOURCE_IMPORT_PREVIEW_REVIEWED_RPC = new Map([
  ["rpc_catalog_import_preview", {
    identity: "rpc_catalog_import_preview(uuid,integer,integer)",
    classification: "guarded_explicit",
  }],
]);
const TEAM_OVERVIEW_REVIEWED_RPC = new Map([
  ["rpc_team_overview_summary", {
    identity: "rpc_team_overview_summary(integer)",
    classification: "guarded_explicit",
  }],
]);
const FIELD_PERFORMANCE_REVIEWED_RPC = new Map([
  ["rpc_record_web_vitals", {identity:"rpc_record_web_vitals(uuid,text,text,jsonb)",classification:"guarded_explicit"}],
  ["rpc_web_vitals_summary", {identity:"rpc_web_vitals_summary()",classification:"guarded_explicit"}],
]);
const CLIENT_ERROR_REVIEWED_RPC = new Map([
  ["rpc_ghi_loi_client", {
    identity: "rpc_ghi_loi_client(text,text,text,text)",
    classification: "guarded_explicit",
  }],
  ["rpc_doc_loi_client", {
    identity: "rpc_doc_loi_client(integer,integer,timestamptz)",
    classification: "guarded_explicit",
  }],
]);
const REVALIDATION_REVIEWED_RPC = new Map([
  ["rpc_refresh_revalidation_proposals", {
    identity: "rpc_refresh_revalidation_proposals(date)",
    classification: "guarded_explicit",
  }],
  ["rpc_confirm_revalidation_proposal", {
    identity: "rpc_confirm_revalidation_proposal(uuid,text,integer)",
    classification: "guarded_explicit",
  }],
  ["rpc_dismiss_revalidation_proposal", {
    identity: "rpc_dismiss_revalidation_proposal(uuid,text,integer)",
    classification: "guarded_explicit",
  }],
]);
// 20261022100000: thẩm định do thay đổi — QA sửa, xưởng xem theo phạm vi
// (kiểm trong tests/sql/tham-dinh-do-thay-doi.sql).
const CHANGE_VALIDATION_REVIEWED_RPC = new Map([
  ["rpc_change_list", { identity: "rpc_change_list()", classification: "guarded_explicit" }],
  ["rpc_change_search_objects", { identity: "rpc_change_search_objects(text)", classification: "guarded_explicit" }],
  ["rpc_change_save", {
    identity: "rpc_change_save(uuid,integer,text[],text[],date,text,text)",
    classification: "guarded_explicit",
  }],
  ["rpc_change_create_plan_item", {
    identity: "rpc_change_create_plan_item(uuid,integer,text,text,integer)",
    classification: "guarded_explicit",
  }],
  ["rpc_change_request_sync", { identity: "rpc_change_request_sync()", classification: "guarded_explicit" }],
  ["rpc_change_plan_badges", { identity: "rpc_change_plan_badges()", classification: "guarded_explicit" }],
]);
// 20261023090000: trợ lý VMP mới — đọc bằng quyền người hỏi, nhật ký chỉ dòng của mình
// (kiểm trong tests/sql/tro-ly-vmp-moi.sql).
const TRO_LY_REVIEWED_RPC = new Map([
  ["rpc_tro_ly_tra_loi", { identity: "rpc_tro_ly_tra_loi(text,jsonb)", classification: "guarded_explicit" }],
  ["rpc_tro_ly_ghi_nhat_ky", {
    identity: "rpc_tro_ly_ghi_nhat_ky(text,text,jsonb,text,text,boolean,integer,integer)",
    classification: "guarded_explicit",
  }],
  ["rpc_tro_ly_danh_gia", { identity: "rpc_tro_ly_danh_gia(bigint,smallint)", classification: "guarded_explicit" }],
]);
// 20261016160000: danh sách QA phụ trách — chỉ Admin, kiểm quyền trong hàm.
const QA_PHU_TRACH_REVIEWED_RPC = new Map([
  ["rpc_qa_phu_trach_danh_sach", {
    identity: "rpc_qa_phu_trach_danh_sach()",
    classification: "guarded_explicit",
  }],
  ["rpc_qa_phu_trach_dat", {
    identity: "rpc_qa_phu_trach_dat(uuid,boolean,text)",
    classification: "guarded_explicit",
  }],
  // 20261017100000: QA hỗ trợ thêm — xem theo quyền xem hạng mục, sửa theo
  // quyền phân công QA (kiểm trong tests/unit/qa-ho-tro-them.test.mjs).
  ["rpc_source_supporters", {
    identity: "rpc_source_supporters(text)",
    classification: "guarded_explicit",
  }],
  ["rpc_source_supporter_dat", {
    identity: "rpc_source_supporter_dat(text,uuid,boolean,text)",
    classification: "guarded_explicit",
  }],
]);
const CANONICAL_DASHBOARD_REVIEWED_RPC = new Map([
  ["rpc_get_vmp_dashboard_v2", {
    identity: "rpc_get_vmp_dashboard_v2(integer,boolean)",
    classification: "guarded_explicit",
  }],
]);
// Additive namespace, reviewed and applied independently of the sealed VMP baseline.
const QUALIFICATION_REVIEWED_RPC = new Map([
  ["cpc1_run_requirements", {identity:"cpc1_run_requirements(jsonb)",classification:"guarded_explicit"}],
  ["cpc1_run_calibration_update", {identity:"cpc1_run_calibration_update(uuid,integer,jsonb,text,uuid)",classification:"guarded_explicit"}],
  ["cpc1_point_history", {identity:"cpc1_point_history(uuid,text,text)",classification:"guarded_explicit"}],
  ["cpc1_run_list", {identity:"cpc1_run_list()",classification:"guarded_explicit"}],
  ["cpc1_run_create", {identity:"cpc1_run_create(jsonb,uuid)",classification:"guarded_explicit"}],
  ["cpc1_run_transition", {identity:"cpc1_run_transition(uuid,integer,text,text,uuid)",classification:"guarded_explicit"}],
  ["cpc1_run_config", {identity:"cpc1_run_config(uuid,text)",classification:"guarded_explicit"}],
  ["cpc1_run_load", {identity:"cpc1_run_load(uuid,uuid)",classification:"guarded_explicit"}],
  ["cpc1_run_evaluate", {identity:"cpc1_run_evaluate(uuid,jsonb)",classification:"guarded_explicit"}],
  ["cpc1_run_save", {identity:"cpc1_run_save(uuid,jsonb,uuid,integer,uuid,text)",classification:"guarded_explicit"}],
  ["cpc1_history_list", {identity:"cpc1_history_list()",classification:"guarded_explicit"}],

  ["cpc1_context", {identity:"cpc1_context()",classification:"guarded_explicit"}],
  ["cpc1_config", {identity:"cpc1_config()",classification:"guarded_explicit"}],
  ["cpc1_gas_config", {identity:"cpc1_gas_config(text)",classification:"guarded_explicit"}],
  ["cpc1_list", {identity:"cpc1_list()",classification:"guarded_explicit"}],
  ["cpc1_load", {identity:"cpc1_load(uuid,integer)",classification:"guarded_explicit"}],
  // 20261016170000 — gói 2: ghi nhận in PDF, nhật ký thay đổi (viewer() + record_pq_right).
  ["cpc1_print_log", {identity:"cpc1_print_log(uuid,integer,text,text)",classification:"guarded_explicit"}],
  ["cpc1_audit_trail", {identity:"cpc1_audit_trail(text,date,date,integer)",classification:"guarded_explicit"}],
  ["cpc1_trend_limits", {identity:"cpc1_trend_limits(text)",classification:"guarded_explicit"}],
  ["cpc1_trend_limit_set", {identity:"cpc1_trend_limit_set(text,text,text,text,text,text,numeric,numeric,date,text)",classification:"guarded_explicit"}],
  ["cpc1_record_signatures", {identity:"cpc1_record_signatures(uuid)",classification:"guarded_explicit"}],
  ["cpc1_record_sign", {identity:"cpc1_record_sign(uuid,integer,text,text,text)",classification:"guarded_explicit"}],
  // 20261110100000 — tab Tổng quan, chỉ đọc (viewer() + record_pq_right / pq_right).
  ["cpc1_overview", {identity:"cpc1_overview(integer)",classification:"guarded_explicit"}],
]);
const LOCAL_ACCOUNT_IDS = [1, 2, 3, 4, 5, 6, 7]
  .map((suffix) => `71000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`)
  .join(",");

function sourceFiles(root) {
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if ([".js", ".jsx", ".ts", ".tsx"].includes(extname(entry.name))) files.push(path);
    }
  };
  visit(root);
  return files.sort();
}

function visitAst(node, visitor) {
  if (!node || typeof node !== "object") return;
  visitor(node);
  for (const [key, value] of Object.entries(node)) {
    if (["loc", "start", "end", "extra", "leadingComments", "trailingComments", "innerComments"].includes(key)) continue;
    if (Array.isArray(value)) {
      for (const child of value) visitAst(child, visitor);
    } else if (value && typeof value === "object" && typeof value.type === "string") {
      visitAst(value, visitor);
    }
  }
}

function unwrapExpression(node) {
  while (node && [
    "ParenthesizedExpression",
    "TSAsExpression",
    "TSNonNullExpression",
    "TSSatisfiesExpression",
    "TSTypeAssertion",
    "TypeCastExpression",
  ].includes(node.type)) node = node.expression;
  return node;
}

function memberName(node) {
  const member = unwrapExpression(node);
  if (!member || !["MemberExpression", "OptionalMemberExpression"].includes(member.type)) return null;
  if (member.computed) return member.property.type === "StringLiteral" ? member.property.value : null;
  return member.property.type === "Identifier" ? member.property.name : null;
}

function isRpcMember(node) {
  return memberName(node) === "rpc";
}

function isRpcBind(node) {
  const call = unwrapExpression(node);
  if (call?.type !== "CallExpression" || memberName(call.callee) !== "bind") return false;
  return isRpcMember(unwrapExpression(call.callee).object);
}

function extractRpcCalls(file, source) {
  const ast = parse(source, {
    sourceFilename: file,
    sourceType: "module",
    plugins: ["typescript", ...(file.endsWith("x") ? ["jsx"] : [])],
  });
  const calls = [];
  const aliases = new Set();
  const wrappers = new Set();
  const factories = new Set();
  const wrapperDelegates = new Set();

  visitAst(ast.program, (node) => {
    if (node.type === "VariableDeclarator"
        && node.id.type === "Identifier" && isRpcBind(node.init)) {
      aliases.add(node.id.name);
    }
    if (node.type !== "FunctionDeclaration" || !node.id || !node.body) return;
    const firstParameter = node.params[0]?.type === "Identifier" ? node.params[0].name : null;
    visitAst(node.body, (child) => {
      if (child.type === "ReturnStatement" && isRpcBind(child.argument)) {
        factories.add(node.id.name);
      }
      if (firstParameter && child.type === "CallExpression" && isRpcMember(child.callee)) {
        const firstArgument = unwrapExpression(child.arguments[0]);
        if (firstArgument?.type === "Identifier" && firstArgument.name === firstParameter) {
          wrappers.add(node.id.name);
          wrapperDelegates.add(child);
        }
      }
    });
  });

  visitAst(ast.program, (node) => {
    if (node.type !== "CallExpression" && node.type !== "OptionalCallExpression") return;
    const callee = unwrapExpression(node.callee);
    // keepalive telemetry uses fetch so it can flush when a page is hidden.
    if (callee?.type === "Identifier" && callee.name === "fetch") {
      const url = unwrapExpression(node.arguments[0]);
      const suffix = url?.type === "TemplateLiteral" ? url.quasis.at(-1)?.value.cooked : url?.type === "StringLiteral" ? url.value : "";
      const name = suffix?.match(/\/rest\/v1\/rpc\/([a-z0-9_]+)$/i)?.[1];
      if (name) calls.push({name,file,line:node.loc.start.line});
    }
    const direct = isRpcMember(callee);
    const aliasOrWrapper = callee?.type === "Identifier"
      && (aliases.has(callee.name) || wrappers.has(callee.name));
    const factory = callee?.type === "CallExpression"
      && unwrapExpression(callee.callee)?.type === "Identifier"
      && factories.has(unwrapExpression(callee.callee).name);
    if (!direct && !aliasOrWrapper && !factory) return;
    const first = unwrapExpression(node.arguments[0]);
    if (first?.type !== "StringLiteral") {
      if (wrapperDelegates.has(node)) return;
      assert.fail(`non-literal RPC target at ${file}:${node.loc.start.line}`);
    }
    calls.push({ name: first.value, file, line: node.loc.start.line });
  });

  return calls;
}

function sourceRpcInventory(root = "src") {
  const calls = sourceFiles(root).flatMap((file) =>
    extractRpcCalls(relative(".", file), readFileSync(file, "utf8"))
  );
  const byName = new Map();
  for (const call of calls) {
    const locations = byName.get(call.name) ?? [];
    locations.push(`${call.file}:${call.line}`);
    byName.set(call.name, locations);
  }
  return byName;
}

function reviewedMigrationInventory(source) {
  const start = source.indexOf(CLASSIFICATION_START);
  const end = source.indexOf(CLASSIFICATION_END);
  assert.notEqual(start, -1, "migration is missing the reviewed source RPC inventory start marker");
  assert.notEqual(end, -1, "migration is missing the reviewed source RPC inventory end marker");
  assert.ok(end > start, "migration source RPC inventory markers are out of order");

  const block = source.slice(start + CLASSIFICATION_START.length, end);
  const rows = new Map();
  const rowPattern = /\('([^']+)',\s*'([^']+)',\s*'(guarded_wrapper|guarded_explicit|service_only)'\)/g;
  for (const match of block.matchAll(rowPattern)) {
    assert.equal(rows.has(match[1]), false, `duplicate migration RPC classification: ${match[1]}`);
    rows.set(match[1], { identity: match[2], classification: match[3] });
  }
  return rows;
}

test("AST extraction sees literal RPC targets through TypeScript call syntax", () => {
  const calls = extractRpcCalls("fixture.ts", `
    supabase.rpc("rpc_direct");
    (supabase.rpc as unknown as (name: string) => unknown)("rpc_casted");
    const bound = supabase.rpc.bind(supabase);
    bound("rpc_bound");
    function callRpc(name: string, args: object) { return supabase.rpc(name, args); }
    callRpc("rpc_local_wrapper", {});
    function rpcFactory() { return supabase.rpc.bind(supabase); }
    rpcFactory()("vmp_factory", {});
    supabase.rpc("item_permissions_mode" as never);
    supabase.rpc("nonprefixed_rpc");
    const notACall = "rpc_string_only";
  `);

  assert.deepEqual(
    [...new Set(calls.map(({ name }) => name))].sort(),
    [
      "item_permissions_mode",
      "nonprefixed_rpc",
      "rpc_bound",
      "rpc_casted",
      "rpc_direct",
      "rpc_local_wrapper",
      "vmp_factory",
    ],
  );
});

test("AST extraction rejects unreviewable dynamic RPC targets", () => {
  assert.throws(
    () => extractRpcCalls("fixture.ts", "supabase.rpc(runtimeName);"),
    /non-literal RPC target at fixture\.ts:1/,
  );
});

test("every source RPC call has exactly one reviewed migration classification", () => {
  const sourceInventory = sourceRpcInventory();
  const migrationInventory = reviewedMigrationInventory(readFileSync(
    "supabase/migrations/20260824120000_five_role_permission_hardening.sql",
    "utf8",
  ));
  const catalogV2Migration = readFileSync(
    "supabase/migrations/20260826130000_catalog_progressed_deadline_override.sql",
    "utf8",
  );
  const manualDeadlineMigration = readFileSync(
    "supabase/migrations/20260826170000_manual_planned_deadline_edit.sql",
    "utf8",
  );
  const assignedProgressMigration = readFileSync(
    "supabase/migrations/20260827130000_assigned_progress_visibility.sql",
    "utf8",
  );
  const sourceAccessMigration = readFileSync(
    "supabase/migrations/20260828150000_source_qa_workshop_access_enforce.sql",
    "utf8",
  );
  const sourceImportPreviewMigration = readFileSync(
    "supabase/migrations/20260901090000_catalog_import_server_preview.sql",
    "utf8",
  );
  const teamOverviewMigration = readFileSync(
    "supabase/migrations/20260829150000_team_overview_summary.sql",
    "utf8",
  );
  const clientErrorMigration = readFileSync(
    "supabase/migrations/20260831170000_client_error_log.sql",
    "utf8",
  );
  const revalidationMigration = readFileSync(
    "supabase/migrations/20260901120000_revalidation_proposals.sql",
    "utf8",
  );
  const canonicalDashboardMigration = readFileSync(
    "supabase/migrations/20260901110000_canonical_dashboard_read_model.sql",
    "utf8",
  );
  for (const name of [
    ...CATALOG_V2_REVIEWED_RPC.keys(),
    ...MANUAL_DEADLINE_REVIEWED_RPC.keys(),
    ...ASSIGNED_PROGRESS_REVIEWED_RPC.keys(),
    ...SOURCE_ACCESS_REVIEWED_RPC.keys(),
    ...SOURCE_IMPORT_PREVIEW_REVIEWED_RPC.keys(),
    ...TEAM_OVERVIEW_REVIEWED_RPC.keys(),
    ...CLIENT_ERROR_REVIEWED_RPC.keys(),
    ...FIELD_PERFORMANCE_REVIEWED_RPC.keys(),
    ...REVALIDATION_REVIEWED_RPC.keys(),
    ...CHANGE_VALIDATION_REVIEWED_RPC.keys(),
    ...TRO_LY_REVIEWED_RPC.keys(),
    ...CANONICAL_DASHBOARD_REVIEWED_RPC.keys(),
    ...QA_PHU_TRACH_REVIEWED_RPC.keys(),
    ...QUALIFICATION_REVIEWED_RPC.keys(),
    ...WORK_PLANNING_REVIEWED_RPC.keys(),
  ]) {
    assert.equal(migrationInventory.has(name), false, `${name} must remain additive to the sealed five-role baseline`);
  }
  const reviewedInventory = new Map([
    ...migrationInventory,
    ...CATALOG_V2_REVIEWED_RPC,
    ...MANUAL_DEADLINE_REVIEWED_RPC,
    ...ASSIGNED_PROGRESS_REVIEWED_RPC,
    ...SOURCE_ACCESS_REVIEWED_RPC,
    ...SOURCE_IMPORT_PREVIEW_REVIEWED_RPC,
    ...TEAM_OVERVIEW_REVIEWED_RPC,
    ...CLIENT_ERROR_REVIEWED_RPC,
    ...FIELD_PERFORMANCE_REVIEWED_RPC,
    ...REVALIDATION_REVIEWED_RPC,
    ...CHANGE_VALIDATION_REVIEWED_RPC,
    ...TRO_LY_REVIEWED_RPC,
    ...CANONICAL_DASHBOARD_REVIEWED_RPC,
    ...QA_PHU_TRACH_REVIEWED_RPC,
    ...QUALIFICATION_REVIEWED_RPC,
    ...WORK_PLANNING_REVIEWED_RPC,
    ...COMPLETION_SCOPE_REVIEWED_RPC,
  ]);
  const sourceNames = [...sourceInventory.keys()].sort();
  const reviewedNames = [...reviewedInventory.keys()].sort();

  assert.equal(sourceNames.length, 126, "reviewed source HEAD must expose 126 literal RPC targets");
  assert.equal(createHash("sha256").update(readFileSync("supabase/migrations/20261209100000_completion_scope.sql")).digest("hex"),
    "eb761ce7b99622f604ccb766191960daf7bce681c3dcfb638a4dc908dd5600a1",
    "completion scope RPCs must match independent review and fresh PostgreSQL17 rehearsal");
  const tongQuanMigration = readFileSync("supabase/migrations/20261110100000_tham_dinh_tong_quan.sql", "utf8");
  assert.match(tongQuanMigration, /function public\.cpc1_overview\(p_year integer\)[\s\S]*?stable\s*security definer\s*set search_path = ''[\s\S]*?cpc1_private\.viewer\(\)/i, "cpc1_overview must gate through viewer()");
  assert.match(tongQuanMigration, /record_pq_right\(i\.record_id, false\)/, "overview runs filter to readable records");
  assert.match(tongQuanMigration, /pq_right\(array\[p\.id\], false\)/, "overview PQ items filter to readable plan items");
  assert.match(tongQuanMigration, /revoke all on function public\.cpc1_overview\(integer\) from public, anon, authenticated;/i);
  assert.match(tongQuanMigration, /revoke all on function cpc1_private\.run_item_progress\(uuid, text\) from public, anon, authenticated;/i);
  const nhatKyMigration = readFileSync("supabase/migrations/20261016170000_tham_dinh_nhat_ky.sql", "utf8");
  for (const [ten, chuKy] of [["cpc1_print_log", "uuid, integer, text, text"], ["cpc1_audit_trail", "text, date, date, integer"]]) {
    assert.match(nhatKyMigration, new RegExp(`function public\\.${ten}\\([^)]*\\)[\\s\\S]*?security definer\\s*set search_path = ''[\\s\\S]*?cpc1_private\\.viewer\\(\\)`, "i"), `${ten} must gate through viewer()`);
    assert.match(nhatKyMigration, new RegExp(`revoke all on function public\\.${ten}\\(${chuKy}\\) from public, anon;`, "i"));
  }
  assert.match(nhatKyMigration, /record_pq_right\(hs\.record_id, false\)/, "audit trail filters to readable records");
  const nguongMigration = readFileSync("supabase/migrations/20261016180000_tham_dinh_nguong_canh_bao.sql", "utf8");
  for (const [ten, chuKy] of [["cpc1_trend_limits", "text"], ["cpc1_trend_limit_set", "text, text, text, text, text, text, numeric, numeric, date, text"]]) {
    assert.match(nguongMigration, new RegExp(`function public\\.${ten}\\([^)]*\\)[\\s\\S]*?security definer\\s*set search_path = ''[\\s\\S]*?cpc1_private\\.viewer\\(\\)`, "i"), `${ten} must gate through viewer()`);
    assert.match(nguongMigration, new RegExp(`revoke all on function public\\.${ten}\\(${chuKy}\\) from public, anon;`, "i"));
  }
  assert.match(nguongMigration, /vmp_business_role\(u\) is distinct from 'admin' then\s*return jsonb_build_object\('ok', false, 'error_code', 'FORBIDDEN'/, "only Admin may set trend levels");
  assert.match(nguongMigration, /before update or delete on cpc1_private\.trend_limits/, "saved levels are immutable; changes are new versions");
  const kyDuyetMigration = readFileSync("supabase/migrations/20261016190000_tham_dinh_ky_duyet.sql", "utf8");
  for (const [ten, chuKy] of [["cpc1_record_signatures", "uuid"], ["cpc1_record_sign", "uuid, integer, text, text, text"]]) {
    assert.match(kyDuyetMigration, new RegExp(`function public\\.${ten}\\([^)]*\\)[\\s\\S]*?security definer\\s*set search_path = ''[\\s\\S]*?cpc1_private\\.viewer\\(\\)[\\s\\S]*?require_record_pq\\(p_record_id, false\\)`, "i"), `${ten} must gate through viewer() and record PQ read right`);
    assert.match(kyDuyetMigration, new RegExp(`revoke all on function public\\.${ten}\\(${chuKy}\\) from public, anon;`, "i"));
  }
  assert.match(kyDuyetMigration, /auth\.jwt\(\)->'amr'[\s\S]*?a->>'method' = 'password'[\s\S]*?interval '5 minutes'/, "signing requires a password authentication within 5 minutes");
  assert.match(kyDuyetMigration, /before insert on public\.cpc1_revisions/, "approved records are locked against every save path");
  assert.match(kyDuyetMigration, /before update or delete on cpc1_private\.record_signatures/, "signatures are immutable");
  const qaPhuTrachMigration = readFileSync("supabase/migrations/20261016160000_danh_sach_qa_phu_trach.sql", "utf8");
  for (const ten of ["rpc_qa_phu_trach_danh_sach", "rpc_qa_phu_trach_dat"]) {
    assert.match(qaPhuTrachMigration, new RegExp(`create or replace function public\\.${ten}\\([^)]*\\)[\\s\\S]*?security definer\\s*set search_path = public, pg_temp`, "i"), `${ten} must be security definer with pinned search_path`);
    assert.match(qaPhuTrachMigration, new RegExp(`revoke all on function public\\.${ten}\\([^)]*\\) from public, anon;`, "i"));
    assert.match(qaPhuTrachMigration, new RegExp(`grant execute on function public\\.${ten}\\([^)]*\\) to authenticated;`, "i"));
  }
  assert.match(qaPhuTrachMigration, /is distinct from 'admin'/, "QA phụ trách RPCs must refuse non-admin callers");
  assert.equal(createHash("sha256").update(readFileSync("supabase/migrations/20260929180000_qualification_run_workspace.sql")).digest("hex"), "41ead7b4a9341bc4d267bf30be4b4f7f62d41400d864635ab16ed93d0e2d2732", "independently reviewed run workspace migration with fresh PostgreSQL17 rehearsal");
  assert.equal(createHash("sha256").update(readFileSync("supabase/migrations/20260928120000_qualification_runs.sql")).digest("hex"), "c1ad3d409cd8777f020a84096a4c21fae703e321af8aadffe1c8c8684f66bc8c", "reviewed/applied qualification run and history migration");
  assert.equal(createHash("sha256").update(readFileSync("supabase/migrations/20260928121000_qualification_run_entry.sql")).digest("hex"), "fcfad0a3b90d9df79b380b138176326322734969db165529d3e123c141f5a770", "reviewed/applied qualification run and history migration");
  assert.equal(createHash("sha256").update(readFileSync("supabase/migrations/20260928122000_qualification_history.sql")).digest("hex"), "853190de40d499a6b56fc136de8f5fd62377eac7f71000a03a45952075aeab24", "reviewed/applied qualification run and history migration");
  const qualificationMigration = readFileSync("supabase/migrations/20260923100000_qualification_demo.sql");
  assert.equal(createHash("sha256").update(qualificationMigration).digest("hex"),
    "e1c3755218071aac4c1bd4a466478b6a33f622277248a9fb4aaebdf8c4d59e76",
    "qualification inventory must match the independently reviewed and applied migration");
  assert.deepEqual(reviewedNames, sourceNames, [
    "source RPC inventory differs from the reviewed migration classification",
    ...sourceNames.map((name) => `${name}: ${sourceInventory.get(name).join(", ")}`),
  ].join("\n"));
  assert.deepEqual(CATALOG_V2_REVIEWED_RPC, new Map([
    ["rpc_preview_catalog_change_v2", { identity: "rpc_preview_catalog_change_v2(uuid)", classification: "guarded_explicit" }],
    ["rpc_apply_catalog_change_v2", { identity: "rpc_apply_catalog_change_v2(uuid,text,integer,jsonb,boolean)", classification: "guarded_explicit" }],
  ]));
  assert.match(catalogV2Migration, /create function public\.rpc_preview_catalog_change_v2\(p_change_id uuid\)/i);
  assert.match(catalogV2Migration, /create function public\.rpc_apply_catalog_change_v2\(\s*p_change_id uuid,\s*p_reason text,\s*p_expected_timeline_revision integer,\s*p_deadline_overrides jsonb,\s*p_override_confirmed boolean\s*\)/is);
  assert.match(catalogV2Migration, /grant execute on function public\.rpc_preview_catalog_change_v2\(uuid\) to authenticated,service_role;/i);
  assert.match(catalogV2Migration, /grant execute on function public\.rpc_apply_catalog_change_v2\(uuid,text,integer,jsonb,boolean\) to authenticated,service_role;/i);
  assert.deepEqual(MANUAL_DEADLINE_REVIEWED_RPC, new Map([
    ["rpc_update_planned_deadlines", { identity: "rpc_update_planned_deadlines(text,jsonb,text,integer,boolean)", classification: "guarded_explicit" }],
  ]));
  assert.match(manualDeadlineMigration, /create function public\.rpc_update_planned_deadlines\(\s*p_validation_code text,\s*p_deadlines jsonb,\s*p_reason text,\s*p_expected_version integer,\s*p_confirmed boolean\s*\)/is);
  assert.match(manualDeadlineMigration, /grant execute on function public\.rpc_update_planned_deadlines\(\s*text\s*,\s*jsonb\s*,\s*text\s*,\s*integer\s*,\s*boolean\s*\)\s*to authenticated\s*,\s*service_role;/is);
  assert.deepEqual(ASSIGNED_PROGRESS_REVIEWED_RPC, new Map([
    ["rpc_my_editable_progress_rights", { identity: "rpc_my_editable_progress_rights()", classification: "guarded_explicit" }],
  ]));
  assert.match(assignedProgressMigration, /create or replace function public\.rpc_my_editable_progress_rights\(\)\s*returns jsonb\s*language plpgsql\s*stable\s*security definer\s*set search_path=public,pg_temp/is);
  assert.match(assignedProgressMigration, /alter function public\.rpc_my_editable_progress_rights\(\)\s*set search_path=public,pg_temp;/is);
  assert.match(assignedProgressMigration, /revoke all on function public\.rpc_my_editable_progress_rights\(\)\s*from public,anon,authenticated,service_role;/is);
  assert.match(assignedProgressMigration, /grant execute on function public\.rpc_my_editable_progress_rights\(\)\s*to service_role;/is);
  assert.match(assignedProgressMigration, /grant execute on function public\.rpc_my_editable_progress_rights\(\)\s*to authenticated;/is);
  for (const [name, { identity }] of SOURCE_ACCESS_REVIEWED_RPC) {
    assert.match(
      sourceAccessMigration,
      new RegExp(`create(?: or replace)? function public\\.${name}\\(`, "i"),
      `${identity} must be defined by the additive Source access migration`,
    );
  }
  assert.deepEqual(SOURCE_IMPORT_PREVIEW_REVIEWED_RPC, new Map([
    ["rpc_catalog_import_preview", { identity: "rpc_catalog_import_preview(uuid,integer,integer)", classification: "guarded_explicit" }],
  ]));
  assert.match(sourceImportPreviewMigration,
    /create or replace function public\.rpc_catalog_import_preview\(\s*p_batch_id uuid,\s*p_cursor integer default 0,\s*p_limit integer default 100\s*\)/is);
  assert.match(sourceImportPreviewMigration,
    /grant execute on function public\.rpc_catalog_import_preview\(uuid,integer,integer\)\s*to authenticated,service_role;/is);
  assert.match(sourceAccessMigration, /grant execute on function public\.rpc_source_qa_candidates\(\s*text\s*,\s*jsonb\s*,\s*integer\s*,\s*uuid\[\]\s*\)\s*to authenticated\s*,\s*service_role;/is);
  assert.match(sourceAccessMigration, /grant execute on function public\.rpc_list_source_workshop_coverage\(\s*text\s*,\s*jsonb\s*,\s*integer\s*\)[\s\S]*?public\.rpc_set_source_workshop_scope_grant\([\s\S]*?to authenticated\s*,\s*service_role;/i);
  assert.deepEqual(TEAM_OVERVIEW_REVIEWED_RPC, new Map([
    ["rpc_team_overview_summary", { identity: "rpc_team_overview_summary(integer)", classification: "guarded_explicit" }],
  ]));
  assert.match(teamOverviewMigration, /create or replace function public\.rpc_team_overview_summary\(\s*p_year integer default extract\(year from now\(\)\)::integer\s*\)/is);
  assert.match(teamOverviewMigration, /security definer\s*set search_path\s*=\s*public\s*,\s*pg_temp/is);
  assert.match(teamOverviewMigration, /revoke all on function public\.rpc_team_overview_summary\(integer\)\s*from public, anon, authenticated, service_role;/is);
  assert.match(teamOverviewMigration, /grant execute on function public\.rpc_team_overview_summary\(integer\)\s*to authenticated, service_role;/is);
  const fieldMigration = readFileSync("supabase/migrations/20260907160000_web_vitals.sql","utf8");
  for (const [name] of FIELD_PERFORMANCE_REVIEWED_RPC) {
    assert.ok(fieldMigration.includes(`create or replace function public.${name}(`));
    assert.match(fieldMigration, /vmp_current_session_is_active\(\) is not true/);
  }
  assert.deepEqual(CLIENT_ERROR_REVIEWED_RPC, new Map([
    ["rpc_ghi_loi_client", { identity: "rpc_ghi_loi_client(text,text,text,text)", classification: "guarded_explicit" }],
    ["rpc_doc_loi_client", { identity: "rpc_doc_loi_client(integer,integer,timestamptz)", classification: "guarded_explicit" }],
  ]));
  assert.match(clientErrorMigration, /create or replace function public\.rpc_ghi_loi_client\(\s*p_message text,\s*p_stack text default null,\s*p_url text default null,\s*p_source text default 'window\.onerror'\s*\)/is);
  assert.match(clientErrorMigration, /create or replace function public\.rpc_doc_loi_client\(\s*p_limit integer default 100,\s*p_offset integer default 0,\s*p_tu timestamptz default null\s*\)/is);
  assert.match(clientErrorMigration, /security definer\s*set search_path\s*=\s*public\s*,\s*pg_temp/is);
  assert.match(clientErrorMigration, /grant execute on function public\.rpc_ghi_loi_client\(text, text, text, text\) to authenticated;/i);
  assert.match(clientErrorMigration, /grant execute on function public\.rpc_doc_loi_client\(integer, integer, timestamptz\) to authenticated;/i);
  assert.deepEqual(REVALIDATION_REVIEWED_RPC, new Map([
    ["rpc_refresh_revalidation_proposals", { identity: "rpc_refresh_revalidation_proposals(date)", classification: "guarded_explicit" }],
    ["rpc_confirm_revalidation_proposal", { identity: "rpc_confirm_revalidation_proposal(uuid,text,integer)", classification: "guarded_explicit" }],
    ["rpc_dismiss_revalidation_proposal", { identity: "rpc_dismiss_revalidation_proposal(uuid,text,integer)", classification: "guarded_explicit" }],
  ]));
  for (const [name, { identity }] of REVALIDATION_REVIEWED_RPC) {
    assert.match(revalidationMigration,
      new RegExp(`create or replace function public\\.${name}\\(`, "i"),
      `${identity} must be defined by the revalidation migration`);
    assert.match(revalidationMigration,
      new RegExp(`grant execute on function public\\.${name}\\([\\s\\S]*?\\) to authenticated, service_role;`, "i"),
      `${identity} must grant only the reviewed browser roles`);
  }
  assert.deepEqual(CANONICAL_DASHBOARD_REVIEWED_RPC, new Map([
    ["rpc_get_vmp_dashboard_v2", { identity: "rpc_get_vmp_dashboard_v2(integer,boolean)", classification: "guarded_explicit" }],
  ]));
  assert.match(canonicalDashboardMigration,
    /create or replace function public\.rpc_get_vmp_dashboard_v2\(\s*p_year integer default[\s\S]*?,\s*p_include_missing boolean default false\s*\)/i);
  assert.match(canonicalDashboardMigration,
    /security definer\s*set search_path\s*=\s*public\s*,\s*pg_temp/is);
  assert.match(canonicalDashboardMigration,
    /grant execute on function public\.rpc_get_vmp_dashboard_v2\(integer,boolean\) to authenticated, service_role;/i);
});

test("database browser surface is the reviewed 60 plus four exact RLS helpers", () => {
  const source = readFileSync(
    "supabase/migrations/20260824120000_five_role_permission_hardening.sql",
    "utf8",
  );
  const inventory = reviewedMigrationInventory(source);
  const counts = [...inventory.values()].reduce((result, row) => {
    result[row.classification] = (result[row.classification] ?? 0) + 1;
    return result;
  }, {});

  assert.deepEqual(counts, {
    guarded_wrapper: 53,
    guarded_explicit: 7,
    service_only: 2,
  });
  assert.equal(
    [...inventory.values()].filter(({ classification }) => classification !== "service_only").length,
    60,
  );
  for (const identity of [
    "is_admin()",
    "is_admin_or_qa()",
    "vmp_current_session_is_active()",
    "vmp_can_view_my_item(text)",
  ]) {
    assert.match(source, new RegExp(`\\('${identity.replace(/[()]/g, "\\$&")}\\'\\)`));
  }
  assert.match(source, /3dd77d7f46c8b01fdcd39f96996f87d2/);
  assert.match(source, /e5631441c030967069e172ca6a68ebe1/);
  assert.match(source, /b60d876fedc438540890578da071a693/);
  assert.match(source, /revoke execute on all functions in schema public\s+from public, anon, authenticated/i);
  assert.match(source,
    /grant execute on function public\.%.+ to authenticated, service_role/i);
});

test("production apply has one immutable approved account digest", () => {
  const source = readFileSync("scripts/apply-five-role-hardening.sql", "utf8");

  assert.match(source, /2c09501166eb45c3676451084230340e/);
  assert.doesNotMatch(
    source,
    /:\{\?expected_account_digest\}|:'expected_account_digest'|\\set\s+expected_account_digest|1f8213f705d26bd656781baa08cb1f42/,
  );
});

function makeFakePsql() {
  const root = mkdtempSync(join(tmpdir(), "vmp-five-role-local-apply-"));
  const bin = join(root, "bin");
  const marker = join(root, "psql.txt");
  mkdirSync(bin);
  const psql = join(bin, "psql");
  writeFileSync(psql, `#!/usr/bin/env bash
{
  printf 'ARGS\\n'
  printf '%s\\n' "$@"
  printf 'ENV\\n'
  printf 'PGHOST=%s\\nPGPORT=%s\\nPGUSER=%s\\nPGDATABASE=%s\\n' "\${PGHOST:-}" "\${PGPORT:-}" "\${PGUSER:-}" "\${PGDATABASE:-}"
  printf 'PGSERVICE=%s\\nPGSERVICEFILE=%s\\nPGHOSTADDR=%s\\nPGOPTIONS=%s\\n' "\${PGSERVICE:-}" "\${PGSERVICEFILE:-}" "\${PGHOSTADDR:-}" "\${PGOPTIONS:-}"
  printf 'SUPABASE_DB_URL=%s\\nVMP_TEST_DB_URL=%s\\n' "\${SUPABASE_DB_URL:-}" "\${VMP_TEST_DB_URL:-}"
  printf 'STDIN\\n'
  cat
} > ${JSON.stringify(marker)}
`);
  chmodSync(psql, 0o755);
  return { bin, marker, root };
}

test("local apply entrypoint rejects unsafe targets before psql", () => {
  for (const VMP_TEST_DB_URL of [
    "postgresql://postgres:postgres@remote.example:54322/postgres",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres?host=remote.example",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres#override",
  ]) {
    const { bin, marker, root } = makeFakePsql();
    try {
      const result = spawnSync("bash", ["scripts/apply-five-role-hardening-local-test.sh"], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          SUPABASE_DB_URL: "postgresql://u:p@production.example/vmp",
          VMP_LOCAL_ACCOUNT_IDS: LOCAL_ACCOUNT_IDS,
          VMP_TEST_DB_URL,
        },
      });
      assert.equal(result.status, 3, VMP_TEST_DB_URL);
      assert.equal(existsSync(marker), false, VMP_TEST_DB_URL);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("local apply and checker pass only validated connection fields to psql", () => {
  const { bin, marker, root } = makeFakePsql();
  const baseEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    SUPABASE_DB_URL: "postgresql://u:p@production.example/vmp",
    VMP_LOCAL_ACCOUNT_IDS: LOCAL_ACCOUNT_IDS,
    VMP_TEST_DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    PGSERVICE: "production",
    PGSERVICEFILE: "/tmp/production-service.conf",
    PGHOSTADDR: "203.0.113.10",
    PGOPTIONS: "-c search_path=unsafe",
  };

  try {
    const applied = spawnSync("bash", ["scripts/apply-five-role-hardening-local-test.sh", "apply"], {
      encoding: "utf8",
      env: baseEnv,
    });
    assert.equal(applied.status, 0, `${applied.stdout}\n${applied.stderr}`);
    let invocation = readFileSync(marker, "utf8");
    assert.match(invocation, /PGHOST=127\.0\.0\.1/);
    assert.match(invocation, /PGPORT=54322/);
    assert.match(invocation, /PGUSER=postgres/);
    assert.match(invocation, /PGDATABASE=postgres/);
    assert.match(invocation, /PGSERVICE=$/m);
    assert.match(invocation, /PGSERVICEFILE=$/m);
    assert.match(invocation, /PGHOSTADDR=$/m);
    assert.match(invocation, /PGOPTIONS=$/m);
    assert.match(invocation, /SUPABASE_DB_URL=$/m);
    assert.match(invocation, /VMP_TEST_DB_URL=$/m);
    assert.doesNotMatch(invocation.slice(0, invocation.indexOf("STDIN")), /postgresql:\/\//);
    assert.match(invocation, /apply-five-role-hardening-local-test\.sql/);

    const checked = spawnSync("bash", ["scripts/apply-five-role-hardening-local-test.sh", "check"], {
      encoding: "utf8",
      env: baseEnv,
    });
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`);
    invocation = readFileSync(marker, "utf8");
    assert.match(invocation, /five_role_local_test 1/);
    assert.match(invocation, /check-five-role-permission-state\.sql/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

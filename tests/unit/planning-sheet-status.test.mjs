import assert from 'node:assert/strict';
import test from 'node:test';
import { planningSheetNotice } from '../../src/features/planning/planningSheetNotice.ts';

const now = Date.parse('2026-12-30T03:00:00Z');
const status = { enabled: true, pending: false, needs_review: false, last_success_at: '2026-12-30T02:55:00Z', last_error: null };

test('a recent sync is a quiet message', () => {
  const notice = planningSheetNotice(status, false, now);
  assert.equal(notice.stopped, false);
  assert.match(notice.message, /Đã đồng bộ lúc 09:55/);
});
test('a locked sync is prominent and explains that replies are not arriving', () => {
  const notice = planningSheetNotice({ ...status, needs_review: true, last_error: 'private', last_success_at: '2026-12-10T02:51:00Z' }, false, now);
  assert.equal(notice.stopped, true);
  assert.match(notice.message, /cần được kiểm tra trước khi tiếp tục/);
  assert.match(notice.message, /chưa về web/);
  assert.match(notice.message, /gần nhất: 09:51/);
  assert.doesNotMatch(notice.message, /private/);
});
test('silence longer than 30 minutes is prominent even without a recorded error', () => {
  assert.equal(planningSheetNotice({ ...status, last_success_at: '2026-12-30T02:30:00Z' }, false, now).stopped, false);
  const notice = planningSheetNotice({ ...status, last_success_at: '2026-12-30T02:29:00Z' }, false, now);
  assert.equal(notice.stopped, true);
  assert.match(notice.message, /ngừng đồng bộ/);
});
test('transient, disabled and unknown states stay quiet', () => {
  assert.equal(planningSheetNotice({ ...status, last_error: 'x' }, false, now).stopped, false);
  assert.equal(planningSheetNotice({ ...status, enabled: false }, false, now).stopped, false);
  assert.equal(planningSheetNotice(null, true, now).stopped, false);
  assert.equal(planningSheetNotice(null, false, now).stopped, false);
});

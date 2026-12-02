import test from "node:test";
import assert from "node:assert/strict";
import { daysUntil, dDayLabel, filterQuestions, groupByCategory, pickMockQuestions } from "./interview.js";

const qs = [
  { id: 1, company: 1, category: "지원동기", question: "왜 지원?", answer: "광학", tip: "", starred: true, practice_count: 2, last_rating: "good" },
  { id: 2, company: 1, category: "BoardGuard", question: "PatchCore?", answer: "", tip: "메모리 뱅크", starred: false, practice_count: 0, last_rating: "" },
  { id: 3, company: 2, category: "지원동기", question: "Runway?", answer: "AI OS", tip: "", starred: true, practice_count: 1, last_rating: "retry" },
  { id: 4, company: null, category: "", question: "공통", answer: "a", tip: "", starred: false, practice_count: 1, last_rating: "ok" },
];

test("filters by scope, flags and search text", () => {
  assert.deepEqual(filterQuestions(qs, { scope: 1 }).map((q) => q.id), [1, 2]);
  assert.deepEqual(filterQuestions(qs, { scope: "common" }).map((q) => q.id), [4]);
  assert.deepEqual(filterQuestions(qs, { starredOnly: true }).map((q) => q.id), [1, 3]);
  assert.deepEqual(filterQuestions(qs, { retryOnly: true }).map((q) => q.id), [3]);
  assert.deepEqual(filterQuestions(qs, { emptyOnly: true }).map((q) => q.id), [2]);
  assert.deepEqual(filterQuestions(qs, { query: "메모리" }).map((q) => q.id), [2]);
  assert.deepEqual(filterQuestions(qs, { category: "지원동기", scope: 2 }).map((q) => q.id), [3]);
});

test("groups keep first-seen category order", () => {
  assert.deepEqual(groupByCategory(qs).map(([name, items]) => [name, items.length]), [["지원동기", 2], ["BoardGuard", 1], ["기타", 1]]);
});

test("mock picks weak questions first and respects count", () => {
  const picked = pickMockQuestions(qs, { count: 2 }, () => 0);
  assert.deepEqual(new Set(picked.map((q) => q.id)), new Set([2, 3]));
  assert.deepEqual(pickMockQuestions(qs, { count: 0, order: "sequential" }).map((q) => q.id), [1, 2, 3, 4]);
  assert.deepEqual(pickMockQuestions(qs, { count: 10, starredOnly: true, retryOnly: true }).map((q) => q.id), [3]);
});

test("d-day labels", () => {
  const today = new Date(2026, 11, 3);
  assert.equal(dDayLabel(daysUntil("2026-12-04", today)), "D-1");
  assert.equal(dDayLabel(daysUntil("2026-12-03", today)), "D-DAY");
  assert.equal(dDayLabel(daysUntil("2026-12-01", today)), "D+2");
  assert.equal(dDayLabel(daysUntil(null, today)), "");
});

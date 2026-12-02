// 면접 준비 화면의 순수 로직 (node --test로 검증)

export const RATING_LABEL = { retry: "다시", ok: "보통", good: "잘함" };

/** scope: "all" | "common" | 기업 id(number) */
export function inScope(question, scope) {
  if (scope === "all") return true;
  if (scope === "common") return question.company === null;
  return question.company === scope;
}

export function filterQuestions(questions, { scope = "all", query = "", starredOnly = false, retryOnly = false, emptyOnly = false, category = "" } = {}) {
  const q = query.trim().toLowerCase();
  return questions.filter((item) => inScope(item, scope)
    && (!starredOnly || item.starred)
    && (!retryOnly || item.last_rating === "retry")
    && (!emptyOnly || !item.answer.trim())
    && (!category || item.category === category)
    && (!q || `${item.question}\n${item.answer}\n${item.tip}\n${item.category}`.toLowerCase().includes(q)));
}

/** 카테고리 순서를 처음 등장한 순서대로 유지하며 묶는다. */
export function groupByCategory(questions) {
  const groups = new Map();
  for (const item of questions) {
    const key = item.category || "기타";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.entries()];
}

export function shuffle(items, random = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 모의 면접 문항 고르기.
 * - 답변이 비어 있는 질문도 연습할 수 있지만, 기본은 모든 질문을 대상으로 한다.
 * - random이면 아직 연습하지 않았거나 '다시'로 표시한 질문을 앞쪽에 우선 배치한 뒤 섞는다.
 */
export function pickMockQuestions(questions, { count = 10, order = "random", starredOnly = false, retryOnly = false } = {}, random = Math.random) {
  const pool = questions.filter((q) => (!starredOnly || q.starred) && (!retryOnly || q.last_rating === "retry"));
  if (order !== "random") return pool.slice(0, count || pool.length);
  const weak = pool.filter((q) => q.practice_count === 0 || q.last_rating === "retry");
  const rest = pool.filter((q) => !(q.practice_count === 0 || q.last_rating === "retry"));
  return [...shuffle(weak, random), ...shuffle(rest, random)].slice(0, count || pool.length);
}

export function daysUntil(dateText, today = new Date()) {
  if (!dateText) return null;
  const [y, m, d] = dateText.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d);
  const base = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((target - base) / 86_400_000);
}

export function dDayLabel(days) {
  if (days === null) return "";
  if (days === 0) return "D-DAY";
  return days > 0 ? `D-${days}` : `D+${-days}`;
}

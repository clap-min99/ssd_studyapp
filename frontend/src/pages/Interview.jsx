import { useEffect, useMemo, useState } from "react";
import { interviewApi } from "../api/client";
import InterviewMock from "../components/InterviewMock";
import { RATING_LABEL, dDayLabel, daysUntil, filterQuestions, groupByCategory, inScope, pickMockQuestions } from "../components/interview";

const EMPTY_QUESTION = { category: "", question: "", answer: "", tip: "", starred: false };

function CompanyForm({ initial, onSave, onCancel, onDelete }) {
  const [form, setForm] = useState({ name: "", role: "", interview_date: "", note: "", ...initial, interview_date: initial?.interview_date || "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSaving(true); setError(null);
    try { await onSave({ ...form, interview_date: form.interview_date || null }); }
    catch (err) { setError(err.message); setSaving(false); }
  }

  return <form className="card iq-form" onSubmit={submit}>
    <h2>{initial?.id ? "기업 정보 수정" : "기업 추가"}</h2>
    <label>기업 이름<input className="search-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
    <label>지원 직무<input className="search-input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></label>
    <label>면접일<input className="search-input" type="date" value={form.interview_date} onChange={(e) => setForm({ ...form, interview_date: e.target.value })} /></label>
    <label>면접 직전 메모<textarea className="answer-input" rows={6} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="꼭 기억할 숫자, 말하기 주의사항 등" /></label>
    {error && <p role="alert" className="status-message error">{error}</p>}
    <div className="iq-form-actions">
      <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>취소</button>
      <button className="btn-primary" disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
    </div>
    {onDelete && (confirmDelete
      ? <button type="button" className="text-button danger" onClick={onDelete}>정말 삭제할까요? 이 기업의 질문도 모두 삭제돼요</button>
      : <button type="button" className="text-button danger" onClick={() => setConfirmDelete(true)}>기업 삭제</button>)}
  </form>;
}

function QuestionForm({ initial, companies, categories, onSave, onCancel }) {
  const [form, setForm] = useState({ ...EMPTY_QUESTION, ...initial });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setSaving(true); setError(null);
    try { await onSave(form); }
    catch (err) { setError(err.message); setSaving(false); }
  }

  return <form className="iq-form" onSubmit={submit}>
    <label>기업<select className="search-input" value={form.company ?? ""} onChange={(e) => setForm({ ...form, company: e.target.value ? Number(e.target.value) : null })}>
      <option value="">공통 (모든 기업)</option>
      {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select></label>
    <label>분류<input className="search-input" list="iq-categories" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="예: 지원동기, 프로젝트, 기술" /></label>
    <datalist id="iq-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
    <label>질문<textarea className="answer-input" rows={2} required value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} /></label>
    <label>내 답변<textarea className="answer-input" rows={8} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} placeholder="문단은 빈 줄로 구분돼요" /></label>
    <label>핵심·주의 메모<textarea className="answer-input" rows={2} value={form.tip} onChange={(e) => setForm({ ...form, tip: e.target.value })} placeholder="예: 결론 → 근거 → 행동 → 배운 점" /></label>
    <label className="review-check"><input type="checkbox" checked={form.starred} onChange={(e) => setForm({ ...form, starred: e.target.checked })} /> ★ 우선 복습</label>
    {error && <p role="alert" className="status-message error">{error}</p>}
    <div className="iq-form-actions">
      <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>취소</button>
      <button className="btn-primary" disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
    </div>
  </form>;
}

function QuestionItem({ item, open, companyName, companies, categories, onToggle, onSave, onDelete, onStar }) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState(null);

  async function remove() {
    try { await onDelete(item); }
    catch (err) { setError(err.message); }
  }

  return <details className="iq-item" open={open || editing} onToggle={(e) => onToggle(item.id, e.currentTarget.open)}>
    <summary>
      <button type="button" className={`iq-star${item.starred ? " on" : ""}`} aria-label={item.starred ? "중요 표시 해제" : "중요 표시"}
        onClick={(e) => { e.preventDefault(); onStar(item); }}>{item.starred ? "★" : "☆"}</button>
      <span className="iq-question">{item.question}</span>
      {item.last_rating && <span className={`rating-dot rating-${item.last_rating}`}>{RATING_LABEL[item.last_rating]}</span>}
    </summary>
    <div className="iq-body">
      {editing ? <QuestionForm initial={item} companies={companies} categories={categories}
        onCancel={() => setEditing(false)}
        onSave={async (data) => { await onSave(item, data); setEditing(false); }} /> : <>
        {item.answer.trim() ? <p className="iq-answer">{item.answer}</p> : <p className="feed-subject">아직 답변이 없어요. 편집해서 채워 보세요.</p>}
        {item.tip && <p className="iq-tip">{item.tip}</p>}
        <div className="iq-meta">
          <small>{companyName}{item.practice_count > 0 && ` · 연습 ${item.practice_count}회`}</small>
          <span>
            <button type="button" className="text-button" onClick={() => setEditing(true)}>편집</button>
            {confirmDelete
              ? <button type="button" className="text-button danger" onClick={remove}>정말 삭제</button>
              : <button type="button" className="text-button danger" onClick={() => setConfirmDelete(true)}>삭제</button>}
          </span>
        </div>
        {error && <p role="alert" className="status-message error">{error}</p>}
      </>}
    </div>
  </details>;
}

function MockSetup({ available, onStart, onCancel }) {
  const [settings, setSettings] = useState({ count: 10, order: "random", starredOnly: false, retryOnly: false, readAloud: true });
  const picked = pickMockQuestions(available, { ...settings, count: 0 });
  return <form className="card review-settings" onSubmit={(e) => { e.preventDefault(); onStart(settings); }}>
    <h2>모의 면접 설정</h2>
    <label>문항 수<select value={settings.count} onChange={(e) => setSettings({ ...settings, count: Number(e.target.value) })}>
      {[5, 10, 20].map((n) => <option key={n} value={n}>{n}문항</option>)}<option value={0}>전체</option>
    </select></label>
    <label>순서<select value={settings.order} onChange={(e) => setSettings({ ...settings, order: e.target.value })}>
      <option value="random">무작위 (안 해본·‘다시’ 질문 우선)</option><option value="sequential">목록 순서대로</option>
    </select></label>
    <label className="review-check"><input type="checkbox" checked={settings.starredOnly} onChange={(e) => setSettings({ ...settings, starredOnly: e.target.checked })} /> ★ 중요 질문만</label>
    <label className="review-check"><input type="checkbox" checked={settings.retryOnly} onChange={(e) => setSettings({ ...settings, retryOnly: e.target.checked })} /> ‘다시’로 표시한 질문만</label>
    <label className="review-check"><input type="checkbox" checked={settings.readAloud} onChange={(e) => setSettings({ ...settings, readAloud: e.target.checked })} /> 질문을 소리로 읽어 주기</label>
    <p className="feed-subject">질문을 보고 실제처럼 소리 내어 답한 뒤, 준비한 답변과 비교하고 스스로 평가해요. 답변을 받아쓰거나 입력하면 AI 면접관 피드백도 받을 수 있어요.</p>
    <button className="btn-primary" disabled={!picked.length}>{picked.length ? `시작하기 (대상 ${picked.length}문항)` : "조건에 맞는 질문이 없어요"}</button>
    <button type="button" className="btn-secondary" onClick={onCancel}>취소</button>
  </form>;
}

export default function Interview() {
  const [companies, setCompanies] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [scope, setScope] = useState(null); // null이면 첫 로드 때 면접이 가장 가까운 기업으로
  const [filters, setFilters] = useState({ query: "", starredOnly: false, retryOnly: false, emptyOnly: false, category: "" });
  const [openIds, setOpenIds] = useState(() => new Set());
  const [panel, setPanel] = useState(null); // "company-new" | "company-edit" | "question-new" | "mock-setup"
  const [mock, setMock] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([interviewApi.getCompanies(), interviewApi.getQuestions()]).then(([c, q]) => {
      if (!active) return;
      setCompanies(c); setQuestions(q);
      const upcoming = c.map((x) => ({ x, d: daysUntil(x.interview_date) })).filter(({ d }) => d !== null && d >= 0).sort((a, b) => a.d - b.d)[0];
      setScope((prev) => prev ?? (upcoming?.x.id ?? c[0]?.id ?? "all"));
    }).catch((err) => active && setError(err.message)).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const company = companies.find((c) => c.id === scope);
  const companyNames = useMemo(() => Object.fromEntries(companies.map((c) => [c.id, c.name])), [companies]);
  const scoped = useMemo(() => questions.filter((q) => inScope(q, scope ?? "all")), [questions, scope]);
  const categories = useMemo(() => [...new Set(scoped.map((q) => q.category).filter(Boolean))], [scoped]);
  const allCategories = useMemo(() => [...new Set(questions.map((q) => q.category).filter(Boolean))], [questions]);
  const visible = useMemo(() => filterQuestions(questions, { ...filters, scope: scope ?? "all" }), [questions, filters, scope]);
  const groups = useMemo(() => groupByCategory(visible), [visible]);
  // 모의 면접 범위: 기업을 골랐다면 그 기업 질문 + 공통 질문
  const mockPool = useMemo(() => questions.filter((q) => scope === "all" || scope === "common" ? inScope(q, scope) : q.company === scope || q.company === null), [questions, scope]);

  function replaceQuestion(updated) {
    setQuestions((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
  }

  function selectScope(value) {
    setScope(value); setPanel(null);
    setFilters((f) => ({ ...f, category: "" }));
  }

  async function saveCompany(data) {
    if (panel === "company-edit") {
      const updated = await interviewApi.updateCompany(company.id, data);
      setCompanies((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
    } else {
      const created = await interviewApi.createCompany(data);
      setCompanies((prev) => [...prev, created]);
      setScope(created.id);
    }
    setPanel(null);
  }

  async function deleteCompany() {
    try {
      await interviewApi.deleteCompany(company.id);
      setCompanies((prev) => prev.filter((c) => c.id !== company.id));
      setQuestions((prev) => prev.filter((q) => q.company !== company.id));
      setScope("all"); setPanel(null);
    } catch (err) { setError(err.message); }
  }

  async function addQuestion(data) {
    const created = await interviewApi.createQuestion(data);
    setQuestions((prev) => [...prev, created]);
    setCompanies((prev) => prev.map((c) => (c.id === created.company ? { ...c, question_count: c.question_count + 1 } : c)));
    setOpenIds((prev) => new Set(prev).add(created.id));
    setPanel(null);
  }

  async function saveQuestion(item, data) {
    replaceQuestion(await interviewApi.updateQuestion(item.id, data));
  }

  async function deleteQuestion(item) {
    await interviewApi.deleteQuestion(item.id);
    setQuestions((prev) => prev.filter((q) => q.id !== item.id));
    setCompanies((prev) => prev.map((c) => (c.id === item.company ? { ...c, question_count: c.question_count - 1 } : c)));
  }

  async function toggleStar(item) {
    replaceQuestion({ ...item, starred: !item.starred });
    try { replaceQuestion(await interviewApi.updateQuestion(item.id, { starred: !item.starred })); }
    catch (err) { replaceQuestion(item); setError(err.message); }
  }

  function toggleOpen(id, open) {
    setOpenIds((prev) => {
      if (prev.has(id) === open) return prev;
      const next = new Set(prev);
      if (open) next.add(id); else next.delete(id);
      return next;
    });
  }

  const allOpen = visible.length > 0 && visible.every((q) => openIds.has(q.id));
  const scopeName = scope === "all" ? "전체" : scope === "common" ? "공통 질문" : company?.name ?? "";

  if (mock) {
    return <InterviewMock key={mock.key} questions={mock.questions} companyName={scopeName} readAloud={mock.readAloud}
      onPracticed={replaceQuestion}
      onExit={(retry) => setMock(retry ? { ...mock, key: mock.key + 1, questions: retry } : null)} />;
  }

  if (loading) return <div><header className="page-header"><h1>면접 준비</h1></header><p className="status-message">불러오는 중...</p></div>;

  const dday = dDayLabel(daysUntil(company?.interview_date));
  return <div className="interview">
    <header className="page-header"><h1>면접 준비</h1></header>
    {error && <p role="alert" className="status-message error">{error}</p>}

    <div className="tag-row iq-scope" role="tablist" aria-label="기업 선택">
      {companies.map((c) => <button key={c.id} role="tab" aria-selected={scope === c.id} className={`pill pill-button${scope === c.id ? " pill-accent" : ""}`} onClick={() => selectScope(c.id)}>
        {c.name} <small>{c.question_count}</small>
      </button>)}
      {questions.some((q) => q.company === null) && <button role="tab" aria-selected={scope === "common"} className={`pill pill-button${scope === "common" ? " pill-accent" : ""}`} onClick={() => selectScope("common")}>공통</button>}
      <button role="tab" aria-selected={scope === "all"} className={`pill pill-button${scope === "all" ? " pill-accent" : ""}`} onClick={() => selectScope("all")}>전체</button>
      <button className="pill pill-button" onClick={() => setPanel("company-new")}>+ 기업</button>
    </div>

    {panel === "company-new" && <CompanyForm onSave={saveCompany} onCancel={() => setPanel(null)} />}
    {panel === "company-edit" && company && <CompanyForm initial={company} onSave={saveCompany} onCancel={() => setPanel(null)} onDelete={deleteCompany} />}

    {company && panel !== "company-edit" && <div className="card iq-company">
      <div className="iq-company-head">
        <div>
          <h2>{company.name}{dday && <span className={`pill small ${dday === "D-DAY" || dday === "D-1" ? "pill-accent" : ""} iq-dday`}>{dday}</span>}</h2>
          {(company.role || company.interview_date) && <p className="feed-subject">{[company.role, company.interview_date].filter(Boolean).join(" · ")}</p>}
        </div>
        <button className="text-button" onClick={() => setPanel("company-edit")}>수정</button>
      </div>
      {company.note && <details className="iq-note">
        <summary>📌 면접 직전 메모</summary>
        <p>{company.note}</p>
      </details>}
    </div>}

    {panel === "mock-setup" ? <MockSetup available={mockPool} onCancel={() => setPanel(null)}
      onStart={(settings) => { setPanel(null); setMock({ key: 1, readAloud: settings.readAloud, questions: pickMockQuestions(mockPool, settings) }); }} />
      : <div className="iq-actions">
        <button className="btn-primary" onClick={() => setPanel("mock-setup")} disabled={!mockPool.length}>🎤 모의 면접 시작</button>
        <button className="btn-secondary" onClick={() => setPanel(panel === "question-new" ? null : "question-new")}>+ 질문 직접 추가</button>
      </div>}

    {panel === "question-new" && <div className="card"><QuestionForm
      initial={{ company: typeof scope === "number" ? scope : null }} companies={companies} categories={allCategories}
      onSave={addQuestion} onCancel={() => setPanel(null)} /></div>}

    <input className="search-input" type="search" placeholder="질문·답변 검색" value={filters.query} onChange={(e) => setFilters({ ...filters, query: e.target.value })} />
    <div className="tag-row iq-filters">
      {[["starredOnly", "★ 중요"], ["retryOnly", "다시 연습"], ["emptyOnly", "답변 미작성"]].map(([key, label]) => <button key={key} aria-pressed={filters[key]}
        className={`pill pill-button${filters[key] ? " pill-accent" : ""}`} onClick={() => setFilters({ ...filters, [key]: !filters[key] })}>{label}</button>)}
      {categories.length > 1 && <select className="iq-category-select" value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} aria-label="분류">
        <option value="">모든 분류</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>}
    </div>
    <div className="iq-list-head">
      <small>{visible.length}문항</small>
      {visible.length > 0 && <button className="text-button" onClick={() => setOpenIds(allOpen ? new Set() : new Set(visible.map((q) => q.id)))}>{allOpen ? "답변 모두 접기" : "답변 모두 펼치기"}</button>}
    </div>

    {!questions.length && <div className="card"><p>아직 질문이 없어요. 기업을 추가하고 예상 질문과 답변을 정리해 보세요.</p></div>}
    {questions.length > 0 && !visible.length && <p className="status-message">조건에 맞는 질문이 없어요.</p>}
    {groups.map(([category, items]) => <section key={category} className="iq-group">
      <h3>{category} <small>{items.length}</small></h3>
      {items.map((item) => <QuestionItem key={item.id} item={item} open={openIds.has(item.id)}
        companyName={item.company ? companyNames[item.company] : "공통"} companies={companies} categories={allCategories}
        onToggle={toggleOpen} onSave={saveQuestion} onDelete={deleteQuestion} onStar={toggleStar} />)}
    </section>)}
  </div>;
}

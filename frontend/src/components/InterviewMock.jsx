import { useEffect, useRef, useState } from "react";
import { interviewApi } from "../api/client";
import { RATING_LABEL } from "./interview";

const SpeechRecognition = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

const VERDICT = {
  good: { text: "그대로 써도 좋아요", className: "verdict-correct" },
  ok: { text: "방향은 맞아요 · 보완 필요", className: "verdict-partial" },
  retry: { text: "다시 정리해 봐요", className: "verdict-wrong" },
};

function speak(text) {
  if (!canSpeak) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "ko-KR";
  utterance.rate = 1.05;
  window.speechSynthesis.speak(utterance);
}

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const IS_IOS = typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const DICTATION_ERROR = {
  "not-allowed": "마이크 권한이 꺼져 있어요. 설정에서 마이크를 허용해 주세요.",
  "service-not-allowed": "이 화면에서는 음성 인식을 쓸 수 없어요. 키보드의 🎤 받아쓰기를 써 보세요.",
  "audio-capture": "마이크를 쓸 수 없어요. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.",
  network: "음성 인식 서버에 연결하지 못했어요.",
};

/** 받아쓰기: 확정된 문장만 답변에 이어 붙인다.
 *  iOS Safari(특히 홈 화면 웹앱)는 계속 듣기(continuous) 모드에서 종료 신호가 오지 않거나
 *  강제 종료(abort) 뒤 마이크가 붙잡혀 다음 받아쓰기가 조용히 실패한다.
 *  그래서 iOS에서는 한 번 말하고 쉬면 스스로 끝나는 모드를 쓰고, 종료 신호를 끝까지 기다린다. */
function useDictation(onText) {
  const [status, setStatus] = useState("idle"); // idle | listening | stopping
  const [error, setError] = useState(null);
  const recognitionRef = useRef(null);
  const forceTimerRef = useRef(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  function finish() {
    clearTimeout(forceTimerRef.current);
    recognitionRef.current = null;
    setStatus("idle");
  }

  useEffect(() => () => {
    clearTimeout(forceTimerRef.current);
    try { recognitionRef.current?.abort(); } catch { /* 이미 끝남 */ }
  }, []);

  function start() {
    if (!SpeechRecognition || recognitionRef.current) return;
    setError(null);
    const recognition = new SpeechRecognition();
    recognition.lang = "ko-KR";
    recognition.continuous = !IS_IOS;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      let text = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        if (event.results[i].isFinal) text += event.results[i][0].transcript;
      }
      if (text.trim()) onTextRef.current(text.trim());
    };
    recognition.onerror = (event) => {
      if (event.error === "aborted" || event.error === "no-speech") return;
      setError(DICTATION_ERROR[event.error] ?? `받아쓰기 오류(${event.error}). 키보드의 🎤 받아쓰기를 써 보세요.`);
    };
    // 이 인스턴스가 아직 현재 것일 때만 정리한다 (늦게 온 종료 신호가 새 받아쓰기를 끄지 않도록).
    recognition.onend = () => { if (recognitionRef.current === recognition) finish(); };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setStatus("listening");
    } catch (err) {
      finish();
      setError(`받아쓰기를 시작하지 못했어요(${err?.name ?? "오류"}). 잠시 뒤 다시 눌러 주세요.`);
    }
  }

  function stop() {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    setStatus("stopping");
    try { recognition.stop(); } catch { /* 무시 */ }
    clearTimeout(forceTimerRef.current);
    // 종료 신호가 끝내 오지 않을 때만 버튼을 풀어준다. iOS에서는 abort()가 마이크를 붙잡는 경우가 있어 부르지 않는다.
    forceTimerRef.current = setTimeout(() => {
      if (!IS_IOS) { try { recognition.abort(); } catch { /* 무시 */ } }
      if (recognitionRef.current === recognition) finish();
    }, IS_IOS ? 4000 : 1500);
  }

  return {
    supported: Boolean(SpeechRecognition),
    listening: status === "listening",
    stopping: status === "stopping",
    error,
    oneShot: IS_IOS,
    start,
    stop,
  };
}

export default function InterviewMock({ questions, companyName, readAloud, onExit, onPracticed }) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [results, setResults] = useState([]);
  const [seconds, setSeconds] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const dictation = useDictation((text) => setAnswer((prev) => (prev ? `${prev} ${text}` : text)));

  const current = questions[index];
  const finished = index >= questions.length;

  useEffect(() => {
    if (finished || revealed) return undefined;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [finished, revealed, index]);

  useEffect(() => {
    if (current && readAloud) speak(current.question);
  }, [current, readAloud]);

  useEffect(() => () => { if (canSpeak) window.speechSynthesis.cancel(); }, []);

  function reveal() {
    dictation.stop();
    if (canSpeak) window.speechSynthesis.cancel();
    setRevealed(true);
  }

  async function requestFeedback() {
    setFeedbackLoading(true); setError(null);
    try { setFeedback(await interviewApi.feedback(current.id, answer)); }
    catch (err) { setError(err.message); }
    finally { setFeedbackLoading(false); }
  }

  async function rate(rating) {
    if (saving) return;
    setSaving(true); setError(null);
    try {
      const updated = await interviewApi.practice(current.id, rating);
      onPracticed(updated);
      setResults((prev) => [...prev, { question: current, rating, seconds }]);
      setIndex((i) => i + 1);
      setAnswer(""); setRevealed(false); setFeedback(null); setSeconds(0);
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  if (finished) {
    const retry = results.filter((r) => r.rating === "retry").map((r) => r.question);
    return <div className="interview-mock">
      <header className="page-header"><h1>모의 면접 끝!</h1></header>
      <div className="card">
        <p className="feed-subject">{companyName} · {results.length}문항</p>
        <div className="mock-summary-counts">
          {["good", "ok", "retry"].map((key) => <span key={key} className={`rating-dot rating-${key}`}>
            {RATING_LABEL[key]} {results.filter((r) => r.rating === key).length}
          </span>)}
        </div>
        <ol className="mock-summary-list">
          {results.map((r) => <li key={r.question.id}>
            <span className={`rating-dot rating-${r.rating}`}>{RATING_LABEL[r.rating]}</span>
            <span>{r.question.question}</span>
            <small>{formatTime(r.seconds)}</small>
          </li>)}
        </ol>
      </div>
      {retry.length > 0 && <button className="btn-primary" onClick={() => onExit(retry)}>‘다시’ 표시한 {retry.length}문항 바로 다시 하기</button>}
      <button className="btn-secondary" onClick={() => onExit(null)}>질문 목록으로</button>
    </div>;
  }

  const overTime = seconds >= 90;
  return <div className="interview-mock">
    <div className="review-topbar">
      <button className="logout-link" onClick={() => onExit(null)} disabled={saving}>그만하기</button>
      <span className={`mock-timer${overTime ? " over" : ""}`} aria-label="답변 시간">⏱ {formatTime(seconds)}</span>
      <span className="pill pill-accent">{index + 1} / {questions.length}</span>
    </div>
    <div className="flashcard mock-card">
      {current.category && <span className="pill pill-neutral">{current.category}</span>}
      <h2>{current.starred && <span className="iq-star on" aria-label="중요">★ </span>}{current.question}</h2>
      {canSpeak && <button className="text-button" onClick={() => speak(current.question)}>🔊 질문 다시 듣기</button>}

      {!revealed ? <>
        <textarea className="answer-input" rows={6} value={answer} onChange={(e) => setAnswer(e.target.value)}
          placeholder="소리 내어 답해 보고, 원하면 받아쓰기나 키보드로 답변을 남겨요. 비워 두고 바로 확인해도 돼요." />
        {dictation.supported && <button className={`btn-secondary${dictation.listening ? " recording" : ""}`}
          onClick={dictation.listening ? dictation.stop : dictation.start} disabled={dictation.stopping}>
          {dictation.stopping ? "정리하는 중..." : dictation.listening ? "■ 받아쓰기 멈추기" : "🎙 말로 답하기 (받아쓰기)"}
        </button>}
        {dictation.supported && dictation.oneShot && !dictation.error && <p className="feed-subject">
          아이폰에서는 말을 멈추면 받아쓰기가 자동으로 끝나요. 이어서 말하려면 버튼을 다시 눌러 주세요.
        </p>}
        {dictation.error && <p role="alert" className="status-message error">{dictation.error}</p>}
        {overTime && <p className="feed-subject">90초가 넘었어요. 결론부터 짧게 말하는 연습도 해 봐요.</p>}
        <button className="btn-primary" onClick={reveal}>준비한 답변과 비교하기</button>
      </> : <>
        {answer.trim() && <div className="answer-preview mock-my-answer"><strong>내 답변</strong><p>{answer}</p></div>}
        <div className="card meaning-card">
          <strong className="iq-label">준비한 답변</strong>
          {current.answer.trim() ? <p className="iq-answer">{current.answer}</p> : <p className="feed-subject">아직 준비한 답변이 없어요. 목록에서 편집해 채워 두세요.</p>}
          {current.tip && <p className="iq-tip">{current.tip}</p>}
        </div>
        {answer.trim() && !feedback && <button className="btn-secondary" onClick={requestFeedback} disabled={feedbackLoading || saving}>
          {feedbackLoading ? "피드백 받는 중..." : "AI 면접관 피드백 받기"}
        </button>}
        {feedback && <div className={`ai-feedback ${VERDICT[feedback.verdict]?.className ?? ""}`}>
          <strong>{VERDICT[feedback.verdict]?.text ?? feedback.verdict}</strong>
          <p>👍 {feedback.strengths}</p>
          <p>✏️ {feedback.improvements}</p>
        </div>}
        {error && <p role="alert" className="status-message error">{error}</p>}
        <div className="self-grade">
          <p className="self-grade-label">이번 답변은 어땠나요?</p>
          <div className="self-grade-buttons">
            <button className="grade-btn grade-wrong" disabled={saving || feedbackLoading} onClick={() => rate("retry")}>다시</button>
            <button className="grade-btn grade-partial" disabled={saving || feedbackLoading} onClick={() => rate("ok")}>보통</button>
            <button className="grade-btn grade-correct" disabled={saving || feedbackLoading} onClick={() => rate("good")}>잘함</button>
          </div>
        </div>
      </>}
      {!revealed && error && <p role="alert" className="status-message error">{error}</p>}
    </div>
  </div>;
}

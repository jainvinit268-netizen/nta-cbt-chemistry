(() => {
  "use strict";

  const BANK = window.QUESTION_BANK;
  const SESSION_KEY = "nta_cbt_session_v1";
  const RESULT_KEY = "nta_cbt_result_v1";
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
  const stripHtml = (s) => String(s).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

  let state = null;
  let draft = null;
  let timerInterval = null;
  let lastTick = 0;
  let currentFilter = "all";

  /* ---------------- Setup ---------------- */
  function initSetup() {
    document.querySelectorAll(".mode-card").forEach((card) => {
      card.addEventListener("click", () => {
        document.querySelectorAll(".mode-card").forEach((c) => c.classList.remove("selected"));
        card.classList.add("selected");
        card.querySelector("input").checked = true;
        const isTest = card.dataset.mode === "test";
        $("negative-marking").checked = isTest;
        $("instant-check").checked = !isTest;
      });
    });

    document.querySelectorAll(".preset").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".preset").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const min = Number(btn.dataset.min);
        $("timer-hours").value = Math.floor(min / 60);
        $("timer-minutes").value = min % 60;
        $("timer-seconds").value = 0;
        $("no-timer").checked = false;
      });
    });

    [$("timer-hours"), $("timer-minutes"), $("timer-seconds")].forEach((el) => {
      el.addEventListener("input", () => document.querySelectorAll(".preset").forEach((b) => b.classList.remove("active")));
    });
    $("no-timer").addEventListener("change", () => {
      if ($("no-timer").checked) document.querySelectorAll(".preset").forEach((b) => b.classList.remove("active"));
    });

    $("start-btn").addEventListener("click", startSession);
    $("resume-btn").addEventListener("click", resumeSession);

    const saved = readStorage(SESSION_KEY);
    if (saved && saved.questions && saved.questions.length) {
      $("resume-btn").hidden = false;
    }
  }

  function readStorage(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function writeStorage(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  }
  function clearStorage(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }

  function setupDurationSeconds() {
    if ($("no-timer").checked) return 0;
    const h = Math.max(0, Number($("timer-hours").value) || 0);
    const m = Math.max(0, Number($("timer-minutes").value) || 0);
    const s = Math.max(0, Number($("timer-seconds").value) || 0);
    return Math.max(10, Math.round(h * 3600 + m * 60 + s));
  }

  function startSession(opts = {}) {
    const mode = opts.mode || document.querySelector('input[name="mode"]:checked').value;
    const subset = opts.subset || $("question-set").value;
    const duration = opts.duration != null ? opts.duration : setupDurationSeconds();
    const negative = opts.negative != null ? opts.negative : $("negative-marking").checked;
    const instantCheck = opts.instantCheck != null ? opts.instantCheck : $("instant-check").checked;
    const candidate = opts.candidate || ($("candidate-name").value.trim() || "Candidate");

    let questions = BANK.slice();
    if (subset === "mcq") questions = questions.filter((q) => q.type === "mcq");
    if (subset === "num") questions = questions.filter((q) => q.type === "numerical");

    state = {
      mode, subset, durationSec: duration, negative, instantCheck, candidate,
      startedAt: Date.now(),
      deadline: duration > 0 ? Date.now() + duration * 1000 : null,
      currentIdx: 0,
      questions: questions.map((q) => q.n),
      responses: {}
    };
    questions.forEach((q) => {
      state.responses[q.n] = { answer: null, marked: false, visited: false, checked: false, timeSec: 0 };
    });
    state.responses[questions[0].n].visited = true;
    draft = null;
    writeStorage(SESSION_KEY, state);
    enterExam();
  }

  function resumeSession() {
    const saved = readStorage(SESSION_KEY);
    if (!saved) return;
    state = saved;
    writeStorage(SESSION_KEY, state);
    enterExam();
  }

  function enterExam() {
    showScreen("exam-screen");
    $("top-candidate").hidden = false;
    $("top-candidate").textContent = state.candidate;
    $("exam-candidate").textContent = state.candidate;
    $("exam-mode-label").textContent = state.mode === "test" ? "TEST MODE" : "PRACTICE MODE";
    $("submit-btn").textContent = state.mode === "test" ? "Submit Test" : "Finish & Analyse";
    $("palette-submit-btn").textContent = state.mode === "test" ? "Submit Test" : "Finish & Analyse";

    // Practice "Check Answer" button
    const old = $("check-btn");
    if (old) old.remove();
    if (state.mode === "practice") {
      const btn = document.createElement("button");
      btn.id = "check-btn";
      btn.className = "btn btn-primary";
      btn.textContent = "Check Answer";
      btn.addEventListener("click", checkAnswerOnly);
      $("review-btn").before(btn);
    }

    lastTick = Date.now();
    clearInterval(timerInterval);
    timerInterval = setInterval(tick, 500);
    tick();
    renderQuestion();
  }

  function showScreen(id) {
    ["setup-screen", "exam-screen", "result-screen"].forEach((s) => { $(s).hidden = (s !== id); });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }

  /* ---------------- Timer ---------------- */
  function tick() {
    if (!state) return;
    const now = Date.now();
    const delta = Math.max(0, Math.min(5, (now - lastTick) / 1000));
    lastTick = now;
    const cur = currentQuestion();
    if (cur && !$("exam-screen").hidden) {
      state.responses[cur.n].timeSec = (state.responses[cur.n].timeSec || 0) + delta;
    }

    if (state.deadline) {
      const remaining = Math.max(0, Math.round((state.deadline - now) / 1000));
      $("timer-value").textContent = formatClock(remaining);
      $("timer-box").classList.toggle("warning", remaining <= 300);
      $("timer-box").querySelector(".timer-label").textContent = "Time Left";
      if (remaining <= 0) {
        clearInterval(timerInterval);
        finishSession(true);
      }
    } else {
      $("timer-value").textContent = "∞";
      $("timer-box").classList.remove("warning");
      $("timer-box").querySelector(".timer-label").textContent = "Untimed";
    }
  }

  function formatClock(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
  }

  /* ---------------- Question rendering ---------------- */
  function currentQuestion() {
    if (!state) return null;
    const n = state.questions[state.currentIdx];
    return BANK.find((q) => q.n === n);
  }
  function currentResponse() {
    const q = currentQuestion();
    return q ? state.responses[q.n] : null;
  }

  function renderQuestion() {
    const q = currentQuestion();
    const resp = currentResponse();
    if (!q || !resp) return;
    resp.visited = true;
    draft = resp.answer;

    $("q-number").textContent = q.n;
    $("q-total").textContent = state.questions.length;
    $("q-type").textContent = q.type === "mcq" ? "SINGLE CORRECT" : "NUMERICAL VALUE";
    $("q-marks").textContent = q.type === "mcq" && state.negative ? "+4 / −1" : "+4 / 0";
    $("question-text").innerHTML = q.question;
    $("source-line").textContent = "Source: " + q.source + "  ·  Rank #" + String(q.rank).padStart(2, "0") + "  ·  " + q.code;

    const imgWrap = $("question-image-wrap");
    if (q.image) {
      $("question-image").src = q.image;
      imgWrap.hidden = false;
    } else {
      imgWrap.hidden = true;
    }

    const area = $("answer-area");
    if (q.type === "mcq") {
      area.innerHTML = '<div class="option-list">' + q.options.map((opt, i) => {
        const key = "ABCD"[i];
        const sel = draft === key ? " selected" : "";
        return `<div class="option-row${sel}" data-key="${key}" role="radio" aria-checked="${draft === key}">
          <span class="option-radio"></span>
          <span class="option-key">(${key})</span>
          <span class="option-label">${opt}</span>
        </div>`;
      }).join("") + "</div>";
      area.querySelectorAll(".option-row").forEach((row) => {
        row.addEventListener("click", () => selectOption(row.dataset.key));
      });
    } else {
      area.innerHTML = `<div class="numeral-area">
        <label for="num-answer">Enter your answer (nearest integer as asked)</label>
        <input type="text" inputmode="numeric" id="num-answer" autocomplete="off" placeholder="Type a number" value="${escapeHtml(draft == null ? "" : draft)}">
      </div>`;
      $("num-answer").addEventListener("input", (e) => {
        draft = e.target.value.trim();
        resp.checked = false;
        $("practice-feedback").hidden = true;
      });
    }

    $("prev-btn").disabled = state.currentIdx === 0;
    const saveBtn = $("save-btn");
    saveBtn.textContent = (state.currentIdx === state.questions.length - 1)
      ? (state.mode === "test" ? "Save & Submit →" : "Save & Finish →")
      : "Save & Next →";

    const checkBtn = $("check-btn");
    if (checkBtn) checkBtn.disabled = !hasAnswer();

    renderFeedback();
    renderPalette();
    persist();
  }

  function selectOption(key) {
    const q = currentQuestion();
    if (!q || q.type !== "mcq") return;
    draft = key;
    currentResponse().checked = false;
    document.querySelectorAll(".option-row").forEach((row) => {
      const sel = row.dataset.key === key;
      row.classList.toggle("selected", sel);
      row.setAttribute("aria-checked", String(sel));
    });
    $("practice-feedback").hidden = true;
    const checkBtn = $("check-btn");
    if (checkBtn) checkBtn.disabled = false;
  }

  function hasAnswer() { return draft !== null && draft !== ""; }

  function commitDraft() {
    const resp = currentResponse();
    if (!resp) return;
    const val = hasAnswer() ? String(draft) : null;
    if (resp.answer !== val) resp.checked = false;
    resp.answer = val;
  }

  function checkAnswerOnly() {
    commitDraft();
    revealFeedback();
    persist();
  }

  function revealFeedback() {
    if (state.mode !== "practice") return;
    const q = currentQuestion();
    const resp = currentResponse();
    if (!hasAnswer()) return;
    resp.checked = true;
    const ok = isCorrect(q, resp.answer);
    const fb = $("practice-feedback");
    fb.className = "practice-feedback " + (ok ? "correct" : "wrong");
    fb.innerHTML = `<div class="fb-title">${ok ? "✓ Correct! +4 marks" : "✗ Incorrect" + (state.negative && q.type === "mcq" ? " (−1 mark)" : "")}</div>
      <div>Your answer: <b>${formatAnswer(q, resp.answer)}</b> &nbsp;|&nbsp; Correct answer: <b>${formatAnswer(q, q.answer)}</b></div>
      <div class="fb-sol"><b>Solution:</b> ${q.explanation}</div>`;
    fb.hidden = false;
    const saveBtn = $("save-btn");
    if (saveBtn.textContent.includes("Save")) saveBtn.textContent = saveBtn.textContent.replace("Save & ", "Next");
  }

  function renderFeedback() {
    const fb = $("practice-feedback");
    fb.hidden = true;
    const resp = currentResponse();
    if (state.mode === "practice" && resp && resp.checked && hasAnswer()) revealFeedback();
  }

  function saveAndNext() {
    commitDraft();
    const q = currentQuestion();
    const resp = currentResponse();
    if (state.mode === "practice" && state.instantCheck && !resp.checked && hasAnswer()) {
      revealFeedback();
      persist();
      return;
    }
    if (state.currentIdx < state.questions.length - 1) {
      goTo(state.currentIdx + 1);
    } else {
      openSubmitConfirm();
    }
  }

  function markReviewNext() {
    commitDraft();
    currentResponse().marked = true;
    if (state.currentIdx < state.questions.length - 1) goTo(state.currentIdx + 1);
    else openSubmitConfirm();
  }

  function clearResponse() {
    draft = null;
    const resp = currentResponse();
    resp.answer = null;
    resp.checked = false;
    $("practice-feedback").hidden = true;
    renderQuestion();
  }

  function goTo(idx) {
    commitDraft();
    state.currentIdx = Math.max(0, Math.min(state.questions.length - 1, idx));
    $("palette-pane").classList.remove("open");
    renderQuestion();
  }

  /* ---------------- Palette ---------------- */
  function statusOf(resp) {
    if (!resp.visited) return "notvisited";
    if (resp.marked && resp.answer) return "answered-marked";
    if (resp.marked) return "marked";
    if (resp.answer) return "answered";
    return "notanswered";
  }

  function renderPalette() {
    const grid = $("palette-grid");
    const counts = { answered: 0, notanswered: 0, notvisited: 0, marked: 0, "answered-marked": 0 };
    grid.innerHTML = state.questions.map((n, i) => {
      const resp = state.responses[n];
      const st = statusOf(resp);
      counts[st]++;
      return `<button type="button" class="palette-num ${st}${i === state.currentIdx ? " current" : ""}" data-idx="${i}" title="Question ${n} · ${st.replace("-", " & ")}">${n}</button>`;
    }).join("");
    grid.querySelectorAll(".palette-num").forEach((btn) => {
      btn.addEventListener("click", () => goTo(Number(btn.dataset.idx)));
    });
    $("cnt-answered").textContent = counts.answered;
    $("cnt-notanswered").textContent = counts.notanswered;
    $("cnt-notvisited").textContent = counts.notvisited;
    $("cnt-marked").textContent = counts.marked;
    $("cnt-answered-marked").textContent = counts["answered-marked"];
    $("palette-counts").innerHTML =
      `<span>Total: ${state.questions.length}</span>` +
      `<span>Answered: ${counts.answered + counts["answered-marked"]}</span>` +
      `<span>Marked: ${counts.marked + counts["answered-marked"]}</span>`;
  }

  function persist() {
    if (state) writeStorage(SESSION_KEY, state);
  }

  /* ---------------- Scoring & Result ---------------- */
  function isCorrect(q, ans) {
    if (ans == null || ans === "") return false;
    if (q.type === "mcq") return String(ans).toUpperCase() === String(q.answer).toUpperCase();
    const a = Number(ans);
    const b = Number(q.answer);
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.0001;
  }

  function formatAnswer(q, ans) {
    if (ans == null || ans === "") return "Not answered";
    if (q.type === "mcq") {
      const key = String(ans).toUpperCase();
      const idx = "ABCD".indexOf(key);
      return `(${key}) ${idx >= 0 ? stripHtml(q.options[idx]) : ""}`;
    }
    return String(ans);
  }

  function computeResult() {
    const rows = state.questions.map((n) => {
      const q = BANK.find((x) => x.n === n);
      const r = state.responses[n] || { answer: null, marked: false, visited: false, timeSec: 0 };
      const answered = r.answer != null && r.answer !== "";
      const correct = answered && isCorrect(q, r.answer);
      const wrong = answered && !correct;
      let marks = 0;
      if (correct) marks = 4;
      else if (wrong && state.negative && q.type === "mcq") marks = -1;
      return {
        n: q.n, q, answer: r.answer, correct, wrong, answered,
        marked: r.marked, visited: r.visited, timeSec: Math.round(r.timeSec || 0),
        marks
      };
    });
    const totalMarks = rows.reduce((s, r) => s + r.marks, 0);
    const maxMarks = rows.length * 4;
    const attempted = rows.filter((r) => r.answered).length;
    const correctCount = rows.filter((r) => r.correct).length;
    const incorrectCount = rows.filter((r) => r.wrong).length;
    const unattempted = rows.length - attempted;
    const timeTaken = state.deadline
      ? Math.round((Date.now() - state.startedAt) / 1000)
      : rows.reduce((s, r) => s + r.timeSec, 0);
    return {
      mode: state.mode, candidate: state.candidate, negative: state.negative,
      rows, totalMarks, maxMarks, attempted, correctCount, incorrectCount, unattempted,
      accuracy: attempted ? (correctCount / attempted * 100) : 0,
      timeTaken, finishedAt: new Date().toISOString()
    };
  }

  function finishSession(auto = false) {
    if (!state) return;
    commitDraft();
    clearInterval(timerInterval);
    const result = computeResult();
    result.autoSubmitted = auto;
    writeStorage(RESULT_KEY, result);
    clearStorage(SESSION_KEY);
    state = null;
    $("top-candidate").hidden = true;
    renderResult(result);
  }

  function renderResult(res) {
    showScreen("result-screen");
    $("result-subtitle").textContent =
      `${res.candidate} · ${res.mode === "test" ? "Test Mode" : "Practice Mode"} · ${res.rows.length} questions` +
      (res.autoSubmitted ? " · Auto-submitted when time expired" : "");

    const stats = [
      { val: res.totalMarks + " / " + res.maxMarks, label: "Score (Marks)", cls: "orange" },
      { val: res.totalMarks.toFixed(1), label: "Marks Obtained", cls: "" },
      { val: res.correctCount, label: "Correct", cls: "green" },
      { val: res.incorrectCount, label: "Incorrect", cls: "red" },
      { val: res.attempted, label: "Attempted", cls: "" },
      { val: res.unattempted, label: "Unattempted", cls: "" },
      { val: res.accuracy.toFixed(1) + "%", label: "Accuracy", cls: "green" },
      { val: formatClock(res.timeTaken), label: "Time Taken", cls: "" }
    ];
    $("score-cards").innerHTML = stats.map((s) =>
      `<div class="stat ${s.cls}"><div class="stat-val">${s.val}</div><div class="stat-label">${s.label}</div></div>`
    ).join("");

    const groups = [
      { name: "Single Correct (MCQ)", rows: res.rows.filter((r) => r.q.type === "mcq") },
      { name: "Numerical Value (Integer)", rows: res.rows.filter((r) => r.q.type === "numerical") }
    ];
    $("breakdown-card").innerHTML = "<h2>Section / Question Type Breakdown</h2>" +
      `<table class="breakdown-table"><tr><th>Type</th><th>Total</th><th>Attempted</th><th>Correct</th><th>Incorrect</th><th>Marks</th><th>Accuracy</th></tr>` +
      groups.map((g) => {
        const att = g.rows.filter((r) => r.answered).length;
        const cor = g.rows.filter((r) => r.correct).length;
        const inc = g.rows.filter((r) => r.wrong).length;
        const mks = g.rows.reduce((s, r) => s + r.marks, 0);
        return `<tr><td><b>${g.name}</b></td><td>${g.rows.length}</td><td>${att}</td><td>${cor}</td><td>${inc}</td><td><b>${mks}</b></td><td>${att ? (cor / att * 100).toFixed(1) : "0.0"}%</td></tr>`;
      }).join("") + "</table>";

    renderAnalysisList(res);
  }

  function renderAnalysisList(res) {
    const list = $("analysis-list");
    const filtered = res.rows.filter((r) => {
      if (currentFilter === "correct") return r.correct;
      if (currentFilter === "incorrect") return r.wrong;
      if (currentFilter === "unattempted") return !r.answered;
      if (currentFilter === "marked") return r.marked;
      return true;
    });
    if (!filtered.length) {
      list.innerHTML = '<p style="color:#64748b;padding:10px 0;">No questions in this category.</p>';
      return;
    }
    list.innerHTML = filtered.map((r) => {
      const q = r.q;
      const statusCls = r.correct ? "correct" : (r.wrong ? "incorrect" : "unattempted");
      const statusTxt = r.correct ? "Correct · +4" : (r.wrong ? (r.marks < 0 ? "Incorrect · −1" : "Incorrect · 0") : "Unattempted · 0");
      const optsHtml = q.type === "mcq" ? '<div class="analysis-opts">' + q.options.map((opt, i) => {
        const key = "ABCD"[i];
        let cls = "analysis-opt";
        if (key === q.answer) cls += " correct-opt";
        else if (r.answer === key && !r.correct) cls += " wrong-opt";
        return `<div class="${cls}"><b>(${key})</b> ${opt}</div>`;
      }).join("") + "</div>" : "";
      const imgHtml = q.image ? `<img class="analysis-img" src="${q.image}" alt="Question structure">` : "";
      return `<div class="analysis-item">
        <div class="analysis-top">
          <span class="qtag">Q${q.n}</span>
          <span class="pill ${statusCls}">${statusTxt}</span>
          ${r.marked ? '<span class="pill marked-pill">Marked for Review</span>' : ""}
          <span style="font-size:12px;color:#475569;">${q.type === "mcq" ? "Single Correct" : "Numerical"}</span>
          <span style="font-size:12px;color:#475569;">⏱ ${formatClock(r.timeSec)}</span>
          <span class="analysis-src">${escapeHtml(q.source)}</span>
        </div>
        <div class="analysis-body">
          <div class="analysis-q">${q.question}</div>
          ${imgHtml}
          ${optsHtml}
          <div class="answer-line">Your answer: <b>${escapeHtml(formatAnswer(q, r.answer))}</b> &nbsp; | &nbsp; Correct answer: <b>${escapeHtml(formatAnswer(q, q.answer))}</b></div>
          <div class="solution-box"><b>Detailed Solution:</b> ${q.explanation}</div>
        </div>
      </div>`;
    }).join("");
  }

  /* ---------------- Submit confirmation ---------------- */
  function openSubmitConfirm() {
    commitDraft();
    const counts = { answered: 0, notanswered: 0, notvisited: 0, marked: 0, "answered-marked": 0 };
    state.questions.forEach((n) => counts[statusOf(state.responses[n])]++);
    const answered = counts.answered + counts["answered-marked"];
    $("confirm-body").innerHTML = `
      <p>Are you sure you want to submit your ${state.mode === "test" ? "test" : "practice session"}?</p>
      <table class="breakdown-table">
        <tr><td>Answered</td><td><b>${answered}</b></td></tr>
        <tr><td>Not Answered (visited)</td><td><b>${counts.notanswered}</b></td></tr>
        <tr><td>Not Visited</td><td><b>${counts.notvisited}</b></td></tr>
        <tr><td>Marked for Review</td><td><b>${counts.marked + counts["answered-marked"]}</b></td></tr>
      </table>
      ${counts.marked ? '<p style="color:#7b1fa2;font-size:12.5px;"><b>Note:</b> You have unattempted questions marked for review. They will be treated as unattempted.</p>' : ""}
      <p style="font-size:12.5px;color:#64748b;">After submission you will see your score and detailed question-wise solutions.</p>`;
    openModal("confirm-modal");
  }

  /* ---------------- Modals ---------------- */
  function openModal(id) { $(id).hidden = false; }
  function closeModal(id) { $(id).hidden = true; }
  function closeAllModals() {
    ["instructions-modal", "paper-modal", "confirm-modal"].forEach((id) => { $(id).hidden = true; });
  }
  function anyModalOpen() {
    return ["instructions-modal", "paper-modal", "confirm-modal"].some((id) => !$(id).hidden);
  }

  function renderPaperModal() {
    const rows = state.questions.map((n, idx) => {
      const q = BANK.find((x) => x.n === n);
      const st = statusOf(state.responses[n]);
      return `<div class="paper-item">
        <span class="pnum">Q${n}</span>
        <span class="legend-box ${st === "answered-marked" ? "answered-marked" : st}" style="width:14px;height:14px;font-size:9px;">${st === "answered-marked" ? "✓" : ""}</span>
        <span class="ptext">${stripHtml(q.question)}</span>
        <button type="button" data-idx="${idx}">Go</button>
      </div>`;
    }).join("");
    $("paper-list").innerHTML = rows;
    $("paper-list").querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => { closeModal("paper-modal"); goTo(Number(b.dataset.idx)); });
    });
  }

  /* ---------------- Events ---------------- */
  function initExamEvents() {
    $("save-btn").addEventListener("click", saveAndNext);
    $("review-btn").addEventListener("click", markReviewNext);
    $("clear-btn").addEventListener("click", clearResponse);
    $("prev-btn").addEventListener("click", () => goTo(state.currentIdx - 1));
    $("submit-btn").addEventListener("click", openSubmitConfirm);
    $("palette-submit-btn").addEventListener("click", openSubmitConfirm);
    $("instructions-btn").addEventListener("click", () => openModal("instructions-modal"));
    $("paper-btn").addEventListener("click", () => { renderPaperModal(); openModal("paper-modal"); });
    $("palette-toggle-btn").addEventListener("click", () => $("palette-pane").classList.toggle("open"));
    $("palette-close-btn").addEventListener("click", () => $("palette-pane").classList.remove("open"));
    $("confirm-submit-btn").addEventListener("click", () => { closeAllModals(); finishSession(false); });

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll(".modal-backdrop").forEach((bg) => {
      bg.addEventListener("click", (e) => { if (e.target === bg) bg.hidden = true; });
    });

    document.addEventListener("keydown", (e) => {
      if (!state || $("exam-screen").hidden) return;
      if (e.key === "Escape") { closeAllModals(); $("palette-pane").classList.remove("open"); return; }
      if (anyModalOpen()) return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") {
        if (e.key === "Enter" && $("num-answer") && e.target === $("num-answer")) {
          e.preventDefault(); saveAndNext();
        }
        return;
      }
      const q = currentQuestion();
      if (e.key >= "1" && e.key <= "4" && q && q.type === "mcq") {
        selectOption("ABCD"[Number(e.key) - 1]);
      } else if (e.key === "Enter") {
        e.preventDefault(); saveAndNext();
      } else if (e.key.toLowerCase() === "m") {
        markReviewNext();
      } else if (e.key.toLowerCase() === "c") {
        clearResponse();
      } else if (e.key === "ArrowRight") {
        saveAndNext();
      } else if (e.key === "ArrowLeft") {
        goTo(state.currentIdx - 1);
      }
    });

    window.addEventListener("beforeunload", (e) => {
      if (state && !$("exam-screen").hidden) { e.preventDefault(); e.returnValue = ""; }
    });
  }

  /* ---------------- Result events ---------------- */
  function initResultEvents() {
    $("filter-row").querySelectorAll(".filter").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("filter-row").querySelectorAll(".filter").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentFilter = btn.dataset.filter;
        const res = readStorage(RESULT_KEY);
        if (res) renderAnalysisList(res);
      });
    });
    $("print-btn").addEventListener("click", () => window.print());
    $("retake-btn").addEventListener("click", () => {
      const res = readStorage(RESULT_KEY);
      if (res) {
        const subset = res.rows.filter((r) => r.q.type === "mcq").length === res.rows.length ? "mcq"
          : res.rows.filter((r) => r.q.type === "numerical").length === res.rows.length ? "num" : "all";
        startSession({
          mode: res.mode, subset, duration: stateDurationFromResult(res),
          negative: res.negative, instantCheck: res.mode === "practice", candidate: res.candidate
        });
      }
    });
    $("back-setup-btn").addEventListener("click", () => {
      const saved = readStorage(SESSION_KEY);
      $("resume-btn").hidden = !(saved && saved.questions && saved.questions.length);
      showScreen("setup-screen");
    });
  }

  function stateDurationFromResult(res) {
    if (res.autoSubmitted && res.timeTaken > 0) return res.timeTaken;
    return res.timeTaken > 0 ? res.timeTaken : 45 * 60;
  }

  /* ---------------- Boot ---------------- */
  document.addEventListener("DOMContentLoaded", () => {
    initSetup();
    initExamEvents();
    initResultEvents();
    const last = readStorage(RESULT_KEY);
    if (last) renderResult(last);
  });
})();

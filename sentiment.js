// ─────────────────────────────────────────────────────────────
//  한국어 문맥 수집 + 감성 분석
//
//  1) 뉴스: data/news_contexts.js 에 미리 모아 둔 한국어 뉴스 헤드라인
//     (Google News RSS, 빌드 시점 스냅샷)
//  2) 온라인 문서: 한국어 위키백과 검색 API를 실시간 호출 (키 없음, CORS 허용)
//  3) 감성 분석: 브라우저에서 실행되는 한국어 ELECTRA 감성 분류 모델
//     (slwdcing/korean-sentiment-onnx-int8, int8 ONNX, Transformers.js)
//
//  단어 전체 문장의 감성이 아니라, 단어 주변 ±70자 문맥 창을 모델에 넣어
//  '그 단어가 쓰인 자리에서의 태도'를 읽습니다.
// ─────────────────────────────────────────────────────────────

const MODEL_ID = "slwdcing/korean-sentiment-onnx-int8";
const MODEL_URL = "https://huggingface.co/slwdcing/korean-sentiment-onnx-int8";
const MODEL_DESC = "한국어 ELECTRA 감성 분류 (2-class · int8 ONNX · Transformers.js)";
const WIKI_API = "https://ko.wikipedia.org/w/api.php";

const MAX_CONTEXTS = 12; // 한 번에 분석할 최대 문맥 수
const NEUTRAL_BAND = 0.5; // |긍정확률 - 부정확률| < 0.5 이면 중립으로 봄
const MIN_CONTEXTS = 3; // 점수를 내기 위한 최소 문맥 수
const MIN_POLARIZED = 3; // 긍정/부정으로 판단된 최소 문맥 수
const MIN_ABS_SCORE = 0.3; // 평균 점수의 최소 크기
const MIN_AGREEMENT = 0.6; // 긍정/부정 중 더 많은 쪽의 비율

const infoEl = document.getElementById("info");
let classifierPromise = null;
let progressHandler = null;

// ── 화면 표시 도우미 ──────────────────────────────────────────

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

function safeUrl(url) {
  return /^https?:\/\//i.test(String(url)) ? String(url) : "#";
}

function fmtSigned(value) {
  const n = Number(value) || 0;
  return (n >= 0 ? "+" : "") + n.toFixed(2);
}

function showStatus(title, detail) {
  infoEl.hidden = false;
  infoEl.innerHTML =
    '<div class="info-loading">' +
    '<span class="info-dot"></span>' +
    "<div><b>" + esc(title) + "</b><div>" + esc(detail || "") + "</div></div>" +
    "</div>";
}

function sourceTag(context) {
  const label =
    context.polarity === "positive" ? "긍정" :
    context.polarity === "negative" ? "부정" : "중립";
  const cls =
    context.polarity === "positive" ? "pos" :
    context.polarity === "negative" ? "neg" : "neu";
  return '<span class="ctx-tag ' + cls + '">' + label + " " +
    fmtSigned(context.signed) + "</span>";
}

function sourceList(contexts) {
  if (!contexts.length) return "";
  const items = contexts.map((c) => {
    const meta = [c.source, c.date].filter(Boolean).map(esc).join(" · ");
    const text = c.kind === "wiki"
      ? '<div class="ctx-text">' + esc(c.text) + "</div>"
      : "";
    return (
      "<li>" +
      sourceTag(c) +
      '<a href="' + esc(safeUrl(c.link)) + '" target="_blank" rel="noopener noreferrer">' +
      esc(c.title) + "</a>" +
      '<div class="ctx-meta">' + meta + "</div>" +
      text +
      "</li>"
    );
  });
  return '<ol class="info-sources">' + items.join("") + "</ol>";
}

// 결과 패널 (단어 파티클을 클릭해도 다시 볼 수 있음)
function showResult(result) {
  infoEl.hidden = false;

  if (result.status === "invalid") {
    infoEl.innerHTML =
      '<div class="info-head"><span class="badge neu">입력 오류</span></div>' +
      '<p class="info-reason">' + esc(result.reason) + "</p>";
    return;
  }

  if (result.status === "error") {
    infoEl.innerHTML =
      '<div class="info-head"><span class="badge neg">분석 실패</span></div>' +
      '<p class="info-reason">' + esc(result.reason) + "</p>" +
      '<p class="info-note">결과를 임의로 만들지 않았습니다. 잠시 후 다시 시도해 주세요.</p>';
    return;
  }

  const c = result.counts;
  const isOk = result.status === "ok";
  const isPositive = isOk && result.score > 0;
  const badge = isOk
    ? '<span class="badge ' + (isPositive ? "pos" : "neg") + '">' +
        (isPositive ? "긍정 " : "부정 ") + fmtSigned(result.score) +
        (isPositive ? " · 인력" : " · 척력") + "</span>"
    : '<span class="badge neu">판단 보류</span>';

  const reason = isOk ? "" :
    '<p class="info-reason">' + esc(result.reason) +
    "<br>불확실한 경우 점수와 파티클을 만들지 않습니다.</p>";

  const scoreLine = isOk
    ? "점수 " + fmtSigned(result.score) + " / −1.0 ~ +1.0"
    : "점수 산출 안 함";

  const sourcesLine = [
    "뉴스 " + c.news + "건",
    "위키백과 " + c.wiki + "건",
    "긍정 " + c.positive,
    "부정 " + c.negative,
    "중립 " + c.neutral,
  ].join(" · ");

  infoEl.innerHTML =
    '<button class="info-close" type="button" aria-label="닫기">×</button>' +
    '<div class="info-head">' +
      '<span class="info-word">' + esc(result.word) + "</span>" + badge +
    "</div>" +
    '<div class="info-meta">' + esc(scoreLine) + " · " + esc(sourcesLine) + "</div>" +
    '<div class="info-meta">모델 · <a href="' + esc(MODEL_URL) + '" target="_blank" rel="noopener noreferrer">' +
      esc(MODEL_ID) + "</a> · " + esc(MODEL_DESC) + "</div>" +
    '<div class="info-meta">뉴스 출처 · Google News RSS 한국어판 (' +
      esc(result.collectedAt || "수집 시점") + " 스냅샷)</div>" +
    '<div class="info-meta">온라인 문서 · 한국어 위키백과 실시간 검색' +
      (result.wikiError ? " (실패: " + esc(result.wikiError) + ")" : "") + "</div>" +
    reason +
    sourceList(result.contexts) +
    '<p class="info-note">점수는 긍정·부정으로 판단된 문맥들의 (긍정확률 − 부정확률) 평균입니다. ' +
      "자료가 3건 미만이거나, 판단이 갈리거나, 확신이 낮으면 점수를 만들지 않습니다.</p>";
}

// ── 데이터 수집 ───────────────────────────────────────────────

function newsContexts(word) {
  const all = (window.NEWS_CONTEXTS && window.NEWS_CONTEXTS.words) || {};
  const items = all[word] || [];
  return items.map((item) => ({
    kind: "news",
    title: item.title,
    text: item.title,
    source: item.source,
    date: item.date,
    link: item.link,
    focus: focusOnWord(item.title, word),
  }));
}

async function wikiContexts(word) {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: word,
    gsrlimit: "5",
    gsrnamespace: "0",
    prop: "extracts",
    explaintext: "1",
    exintro: "1",
    exlimit: "5",
    format: "json",
    origin: "*",
    redirects: "1",
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let data;
  try {
    const response = await fetch(WIKI_API + "?" + params.toString(), {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    data = await response.json();
  } finally {
    clearTimeout(timer);
  }

  const pages = Object.values((data.query && data.query.pages) || {});
  pages.sort((a, b) => (a.index || 0) - (b.index || 0));

  const contexts = [];
  const seen = new Set();
  for (const page of pages) {
    const sentences = splitSentences(page.extract || "");
    const sentence = sentences.find((s) => s.includes(word));
    if (!sentence) continue;
    const key = sentence.replace(/\s+/g, "");
    if (seen.has(key)) continue;
    seen.add(key);

    contexts.push({
      kind: "wiki",
      title: page.title,
      text: sentence,
      source: "한국어 위키백과",
      date: null,
      link: "https://ko.wikipedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_")),
      focus: focusOnWord(sentence, word),
    });
    if (contexts.length >= 4) break;
  }
  return contexts;
}

function splitSentences(text) {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?。！？])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
}

// 문장 전체가 아니라, 단어를 중심으로 한 ±70자 문맥만 모델에 넣는다.
function focusOnWord(text, word) {
  const i = text.indexOf(word);
  if (i < 0) return text;
  const start = Math.max(0, i - 70);
  const end = Math.min(text.length, i + word.length + 70);
  return text.slice(start, end).trim();
}

// ── 모델 ─────────────────────────────────────────────────────

async function getClassifier() {
  if (!classifierPromise) {
    classifierPromise = (async () => {
      const { pipeline, env } = await import(
        "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5"
      );
      env.allowLocalModels = false;
      return pipeline("text-classification", MODEL_ID, {
        dtype: "q8",
        model_file_name: "model",
        subfolder: "",
        progress_callback: (p) => {
          if (
            progressHandler &&
            p.status === "progress" &&
            typeof p.progress === "number" &&
            p.file &&
            p.file.endsWith(".onnx")
          ) {
            progressHandler(p.progress);
          }
        },
      });
    })();
    classifierPromise.catch(() => {
      classifierPromise = null;
    });
  }
  return classifierPromise;
}

function positiveLabel(label) {
  const l = String(label).toLowerCase();
  return l === "label_1" || l === "positive" || l === "pos" || l === "1";
}

async function classify(contexts, word) {
  progressHandler = (percent) => {
    showStatus(
      "한국어 감성 모델 준비 중",
      Math.round(percent) + "% · 첫 실행에는 모델(약 100MB)을 내려받습니다."
    );
  };
  let classifier;
  try {
    classifier = await getClassifier();
  } finally {
    progressHandler = null;
  }

  for (let i = 0; i < contexts.length; i++) {
    showStatus("문맥 분석 중", (i + 1) + " / " + contexts.length + ' · "' + word + '"에 대한 태도를 읽는 중');
    const output = await classifier(contexts[i].focus);
    const item = Array.isArray(output) ? output[0] : output;
    const pPos = positiveLabel(item.label) ? item.score : 1 - item.score;
    const signed = 2 * pPos - 1;

    contexts[i].pPos = pPos;
    contexts[i].pNeg = 1 - pPos;
    contexts[i].signed = signed;
    contexts[i].polarity =
      signed >= NEUTRAL_BAND ? "positive" :
      signed <= -NEUTRAL_BAND ? "negative" : "neutral";
  }
}

// ── 점수 종합 ─────────────────────────────────────────────────

function aggregate(word, contexts, extras) {
  const positive = contexts.filter((c) => c.polarity === "positive").length;
  const negative = contexts.filter((c) => c.polarity === "negative").length;
  const neutral = contexts.filter((c) => c.polarity === "neutral").length;
  const polarized = positive + negative;

  // 중립 문맥은 점수를 0 쪽으로 끌어내리지 않도록, 긍정/부정으로
  // 판단된 문맥만 모아 평균을 냅니다.
  const judged = contexts.filter((c) => c.polarity !== "neutral");
  const rawScore = judged.length
    ? judged.reduce((sum, c) => sum + c.signed, 0) / judged.length
    : 0;

  let status = "ok";
  let reason = "";
  if (contexts.length < MIN_CONTEXTS) {
    status = "insufficient";
    reason = "분석할 한국어 문맥이 " + contexts.length + "건뿐입니다. 최소 " + MIN_CONTEXTS + "건이 필요합니다.";
  } else if (polarized < MIN_POLARIZED) {
    status = "uncertain";
    reason = "긍정·부정으로 판단된 문맥이 " + polarized + "건뿐이라 판단이 불확실합니다.";
  } else if (Math.max(positive, negative) / polarized < MIN_AGREEMENT) {
    status = "uncertain";
    reason = "긍정과 부정 판단이 서로 갈려 한쪽으로 확정할 수 없습니다.";
  } else if (Math.abs(rawScore) < MIN_ABS_SCORE) {
    status = "uncertain";
    reason = "문맥들의 감성이 중립에 가까워 점수를 확정할 수 없습니다.";
  }

  return {
    word,
    status,
    reason,
    score: status === "ok" ? Number(rawScore.toFixed(3)) : null,
    rawScore,
    contexts,
    counts: {
      total: contexts.length,
      positive,
      negative,
      neutral,
      news: extras.newsCount,
      wiki: extras.wikiCount,
    },
    newsCount: extras.newsCount,
    wikiCount: extras.wikiCount,
    wikiError: extras.wikiError,
    model: MODEL_ID,
    collectedAt: window.NEWS_CONTEXTS && window.NEWS_CONTEXTS.collectedAt,
  };
}

// ── 전체 실행 ─────────────────────────────────────────────────

async function analyzeWord(raw) {
  const word = String(raw || "").trim();
  if (!/^[가-힣]{1,12}$/.test(word)) {
    const result = {
      word,
      status: "invalid",
      reason: "한국어 단어(한글 1~12자)만 입력할 수 있습니다.",
    };
    showResult(result);
    return result;
  }

  showStatus("한국어 문맥 수집 중", '"' + word + '" · 뉴스 스냅샷과 위키백과를 검색합니다');

  const news = newsContexts(word);
  let wiki = [];
  let wikiError = null;
  try {
    wiki = await wikiContexts(word);
  } catch (error) {
    wikiError = error.name === "AbortError" ? "시간 초과" : (error.message || "연결 실패");
  }

  const contexts = [];
  const seen = new Set();
  for (const context of [...news, ...wiki]) {
    const key = (context.focus || context.text).replace(/\s+/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    contexts.push(context);
    if (contexts.length >= MAX_CONTEXTS) break;
  }

  if (contexts.length === 0) {
    const result = {
      word,
      status: "insufficient",
      reason: "이 단어가 포함된 한국어 뉴스 문맥이나 위키백과 문장을 찾지 못했습니다.",
      contexts: [],
      counts: { total: 0, positive: 0, negative: 0, neutral: 0, news: 0, wiki: 0 },
      newsCount: 0,
      wikiCount: 0,
      wikiError,
      model: MODEL_ID,
      collectedAt: window.NEWS_CONTEXTS && window.NEWS_CONTEXTS.collectedAt,
    };
    showResult(result);
    return result;
  }

  try {
    await classify(contexts, word);
  } catch (error) {
    const result = {
      word,
      status: "error",
      reason: "한국어 감성 모델을 불러오지 못했습니다. (" + (error.message || "알 수 없는 오류") + ")",
    };
    showResult(result);
    return result;
  }

  const result = aggregate(word, contexts, {
    newsCount: news.length,
    wikiCount: wiki.length,
    wikiError,
  });
  showResult(result);
  return result;
}

// 패널 닫기 / ESC 로 닫기
infoEl.addEventListener("click", (event) => {
  if (event.target.closest(".info-close")) infoEl.hidden = true;
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") infoEl.hidden = true;
});

// sketch.js 에서 사용할 수 있도록 공개
window.RecognizeText = {
  analyzeWord,
  showResult,
};

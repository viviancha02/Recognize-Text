// ─────────────────────────────────────────────
//  Recognize-Text
//  단어 하나 = 파티클 하나.
//  감성 점수는 sentiment.js 가 한국어 문맥과 AI 모델로 계산한다.
//    · 긍정(흰색, +) → 인력(Attraction): 다른 단어를 끌어당김
//    · 부정(빨강, −) → 척력(Repulsion): 다른 단어를 밀어냄
// ─────────────────────────────────────────────

let words = []; // 화면을 떠다니는 단어 파티클들
let input; // 왼쪽 아래에 겹쳐 둔 투명한 <input>
let typing = false; // 검색창에 커서가 있는지 (포커스 상태)
let analyzing = false; // AI 분석 중복 실행 방지

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont("sans-serif");

  // 한글 입력(IME)을 위해 투명한 input을 왼쪽 아래 글자 위에 겹쳐 둡니다.
  input = createInput("");
  input.style("position", "absolute");
  input.style("background", "transparent");
  input.style("border", "none");
  input.style("outline", "none");
  input.style("color", "transparent");
  input.style("caret-color", "transparent"); // 기본 커서는 숨기고 직접 그려요
  input.style("font-size", "17px");
  input.style("padding", "0");
  input.style("box-sizing", "border-box");

  input.elt.addEventListener("focus", () => (typing = true));
  input.elt.addEventListener("blur", () => (typing = false));
  input.elt.addEventListener("keydown", (e) => {
    // 한글 조합 중이 아닐 때 엔터를 누르면 분석 시작
    if (e.key === "Enter" && !e.isComposing) submit();
  });

  placeInput();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  placeInput();
}

// 검색 텍스트 위치 (왼쪽 아래, 상자 없음)
function searchRect() {
  return { x: 36, y: height - 62, w: min(420, width - 72), h: 30 };
}

function placeInput() {
  const r = searchRect();
  input.position(r.x, r.y);
  input.size(r.w, r.h);
}

function draw() {
  background(10, 18, 41); // 어두운 남색

  for (let p of words) {
    p.update();
    p.show();
  }

  drawSearch();
}

// 파티클이나 바깥을 클릭했을 때
function mousePressed(event) {
  if (event && event.target && event.target.closest && event.target.closest("#info")) return;

  // 단어 파티클을 클릭하면 그 단어의 분석 근거를 다시 보여 줍니다.
  for (let i = words.length - 1; i >= 0; i--) {
    const p = words[i];
    if (dist(mouseX, mouseY, p.x, p.y) < 34 && window.RecognizeText) {
      window.RecognizeText.showResult(p.result);
      return;
    }
  }

  input.elt.blur(); // 바깥을 클릭하면 커서를 숨깁니다
}

// 검색창에 적은 단어를 한국어 문맥 + AI 모델로 분석
async function submit() {
  const word = input.value().trim();
  if (word.length === 0 || analyzing) return;

  input.value(""); // 검색창 비우기
  input.elt.focus(); // 이어서 입력할 수 있게 커서를 다시 둡니다

  if (!window.RecognizeText) {
    fill(255, 255, 255);
    text("분석 모듈을 불러오는 중입니다...", 36, height - 80);
    return;
  }

  analyzing = true;
  try {
    const result = await window.RecognizeText.analyzeWord(word);
    // 데이터가 충분하고 판단이 확실할 때만 파티클을 만듭니다.
    if (result && result.status === "ok") {
      words.push(new Word(result));
    }
  } finally {
    analyzing = false;
  }
}

// ── 단어 하나 = 파티클 하나 ──
class Word {
  constructor(result) {
    this.result = result;
    this.word = result.word;
    this.score = result.score; // -1.0 ~ +1.0
    this.negative = this.score < 0;

    // 글자 크기는 작고 얇게. 벽에 부딪힐 때 글자 전체가 화면 안에 있도록
    // 글자의 절반 너비를 미리 재 둡니다.
    textSize(18);
    this.halfW = textWidth(this.word) / 2 + 10;
    this.halfH = 16;

    this.x = width / 2 + random(-50, 50);
    this.y = height / 2 + random(-50, 50);
    this.vx = random(-0.6, 0.6);
    this.vy = random(-0.6, 0.6);
  }

  update() {
    // 다른 단어들에게서 받는 힘
    for (let other of words) {
      if (other === this) continue;

      const dx = other.x - this.x;
      const dy = other.y - this.y;
      const d = max(sqrt(dx * dx + dy * dy), 25); // 0으로 나누지 않게

      // 상대가 긍정(하양)이면 끌어당김(+), 부정(빨강)이면 밀어냄(-).
      // 감성 점수의 절댓값이 클수록 힘이 세집니다.
      const pull = other.score > 0 ? 1 : -1;
      const force = pull * 0.55 * abs(other.score);
      this.vx += (dx / d) * force * (40 / d);
      this.vy += (dy / d) * force * (40 / d);

      // 너무 가까우면 글자가 겹치지 않도록 서로 살짝 밀어내기
      if (d < 95) {
        const push = ((95 - d) / d) * 0.5;
        this.x -= dx * push;
        this.y -= dy * push;
      }
    }

    // 아주 약한 랜덤한 힘 + 감속 = 천천히 둥둥 떠다니는 느낌
    this.vx += random(-0.04, 0.04);
    this.vy += random(-0.04, 0.04);
    this.vx *= 0.99;
    this.vy *= 0.99;
    this.vx = constrain(this.vx, -1.5, 1.5);
    this.vy = constrain(this.vy, -1.5, 1.5);

    this.x += this.vx;
    this.y += this.vy;

    // 벽에 부딪히면 반대 방향으로 튕겨 돌아옵니다.
    const left = this.halfW + 6;
    const right = width - this.halfW - 6;
    const top = 24;
    const bottom = height - 24;

    if (this.x < left) {
      this.x = left;
      this.vx = max(abs(this.vx), 0.35);
    }
    if (this.x > right) {
      this.x = right;
      this.vx = -max(abs(this.vx), 0.35);
    }
    if (this.y < top) {
      this.y = top;
      this.vy = max(abs(this.vy), 0.35);
    }
    if (this.y > bottom) {
      this.y = bottom;
      this.vy = -max(abs(this.vy), 0.35);
    }
  }

  show() {
    noStroke();
    textAlign(CENTER, CENTER);
    textSize(18);
    textStyle(NORMAL); // 얇은 글씨
    fill(this.negative ? color(255, 96, 108) : color(242, 245, 252)); // 부정: 빨강 / 긍정: 하양
    text(this.word, this.x, this.y);
  }
}

// ── 왼쪽 아래 검색 텍스트 (상자·화살표 없이 문장만) ──
function drawSearch() {
  const r = searchRect();
  const value = input.value();

  textAlign(LEFT, CENTER);
  textSize(17);
  textStyle(NORMAL);
  const ty = r.y + r.h / 2;

  if (value.length === 0) {
    fill(145, 156, 182); // 회색 안내 문구
    text("Enter a word...", r.x, ty);
  } else {
    fill(238, 243, 252);
    text(value, r.x, ty);
  }

  // 깜빡이는 세로 커서 (0.5초마다 켜짐/꺼짐)
  if (typing && floor(millis() / 500) % 2 === 0) {
    const cx = min(r.x + textWidth(value) + 2, r.x + r.w - 2);
    stroke(238, 243, 252);
    strokeWeight(1.5);
    line(cx, ty - 10, cx, ty + 10);
  }

  textAlign(CENTER, CENTER);
}

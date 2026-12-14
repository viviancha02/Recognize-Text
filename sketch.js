// ─────────────────────────────────────────────
//  Recognize-Text : 단어 하나하나가 파티클(입자)!
//  · 하얀 단어(긍정) → 다른 단어를 밀어낸다
//  · 빨간 단어(부정) → 다른 단어를 끌어당긴다
// ─────────────────────────────────────────────

let words = []; // 화면을 떠다니는 단어 파티클들
let input; // 검색창에 글자를 받는 투명한 <input>
let arrowButton; // 오른쪽 화살표를 눌러도 검색되게 하는 투명한 버튼
let typing = false; // 검색창에 커서가 있는지 (포커스 상태)

// 부정적인 단어 목록 (여기에 단어를 추가하면 빨간색이 돼요)
const NEGATIVE = [
  "싫", "슬픔", "미움", "분노", "두려움", "아픔", "실패", "절망",
  "bad", "sad", "hate", "angry", "fear", "pain", "fail",
];

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont("sans-serif");

  // 한글 입력(IME)도 되도록, 검색창 위에 투명한 input을 겹쳐 둡니다.
  input = createInput("");
  input.style("position", "absolute");
  input.style("background", "transparent");
  input.style("border", "none");
  input.style("outline", "none");
  input.style("color", "transparent");
  input.style("caret-color", "transparent"); // 기본 커서는 숨기고 직접 그려요
  input.style("font-size", "20px");
  input.style("padding", "0 18px");
  input.style("box-sizing", "border-box");

  input.elt.addEventListener("focus", () => (typing = true));
  input.elt.addEventListener("blur", () => (typing = false));
  input.elt.addEventListener("keydown", (e) => {
    // 한글 조합 중이 아닐 때 엔터를 누르면 단어 등록
    if (e.key === "Enter" && !e.isComposing) submit();
  });

  // 화살표 위에 투명한 버튼을 겹쳐 둡니다 (클릭하면 검색)
  arrowButton = createButton("");
  arrowButton.style("position", "absolute");
  arrowButton.style("background", "transparent");
  arrowButton.style("border", "none");
  arrowButton.style("outline", "none");
  arrowButton.style("padding", "0");
  arrowButton.style("cursor", "pointer");
  arrowButton.attribute("aria-label", "Search");
  arrowButton.elt.addEventListener("click", () => {
    submit(); // 화살표를 누르면 검색
    input.elt.focus();
  });

  placeInput();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  placeInput();
}

// 검색창 위치와 크기 (오른쪽 아래)
function barRect() {
  const w = min(420, width - 60);
  const h = 54;
  return { x: width - w - 30, y: height - h - 30, w: w, h: h };
}

function placeInput() {
  const r = barRect();
  input.position(r.x, r.y);
  input.size(r.w - 50, r.h); // 오른쪽 화살표 자리는 비워 둡니다
  arrowButton.position(r.x + r.w - 50, r.y);
  arrowButton.size(50, r.h);
}

function draw() {
  background(10, 18, 41); // 어두운 남색

  // 파티클 업데이트 + 그리기
  for (let p of words) {
    p.update();
    p.show();
  }

  drawBar();
}

// 검색창 바깥을 클릭하면 커서를 없앱니다.
function mousePressed() {
  const r = barRect();
  const inBar = mouseX > r.x && mouseX < r.x + r.w && mouseY > r.y && mouseY < r.y + r.h;
  if (!inBar) input.elt.blur();
}

// 검색창에 적은 단어를 파티클로 만들기
function submit() {
  const word = input.value().trim();
  if (word.length === 0) return;

  words.push(new Word(word));
  input.value(""); // 검색창 비우기
  input.elt.focus(); // 이어서 입력할 수 있게 커서를 다시 둡니다
}

// 부정적인 단어인지 확인 (목록에 포함된 글자가 있으면 부정)
function isNegative(word) {
  const w = word.toLowerCase();
  return NEGATIVE.some((bad) => w.includes(bad));
}

// ── 단어 하나 = 파티클 하나 ──
class Word {
  constructor(word) {
    this.word = word;
    this.negative = isNegative(word);
    this.x = width / 2 + random(-120, 120);
    this.y = height / 2 + random(-120, 120);
    this.vx = random(-0.6, 0.6);
    this.vy = random(-0.6, 0.6);
  }

  update() {
    // 다른 단어들에게서 받는 힘
    for (let other of words) {
      if (other === this) continue;

      const dx = other.x - this.x;
      const dy = other.y - this.y;
      const d = max(sqrt(dx * dx + dy * dy), 25); // 너무 가까우면 0으로 나누지 않게

      // 상대가 부정(빨강)이면 끌어당김(+), 긍정(하양)이면 밀어냄(-)
      const force = other.negative ? 0.22 : -0.22;
      this.vx += (dx / d) * force * (40 / d);
      this.vy += (dy / d) * force * (40 / d);

      // 너무 가까우면 글자가 겹치지 않도록 서로 살짝 밀어내기
      if (d < 110) {
        const push = ((110 - d) / d) * 0.5;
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

    // 화면 밖으로 나가면 부드럽게 되돌아오기
    if (this.x < 40 || this.x > width - 40) this.vx *= -1;
    if (this.y < 40 || this.y > height - 40) this.vy *= -1;
    this.x = constrain(this.x, 40, width - 40);
    this.y = constrain(this.y, 40, height - 40);
  }

  show() {
    noStroke();
    textAlign(CENTER, CENTER);
    textSize(28);
    textStyle(BOLD);
    fill(this.negative ? color(255, 70, 80) : 245); // 부정: 빨강 / 긍정: 하양
    text(this.word, this.x, this.y);
  }
}

// ── 검색창 그리기 ──
function drawBar() {
  const r = barRect();
  const value = input.value();

  // 검색창 배경 (연한 회색 상자)
  noStroke();
  fill(typing ? color(247, 249, 255) : color(232, 236, 245));
  rect(r.x, r.y, r.w, r.h, 14);

  // 글자 또는 안내 문구
  textAlign(LEFT, CENTER);
  textSize(20);
  textStyle(NORMAL);
  const tx = r.x + 18;
  const ty = r.y + r.h / 2;

  if (value.length === 0) {
    fill(150, 155, 170); // 회색 안내 문구
    text("Enter a word...", tx, ty);
  } else {
    fill(15, 25, 55); // 입력한 글자는 진한 남색
    text(value, tx, ty);
  }

  // 깜빡이는 검은색 세로 커서 (0.5초마다 켜짐/꺼짐)
  if (typing && floor(millis() / 500) % 2 === 0) {
    const cx = min(tx + textWidth(value), r.x + r.w - 58);
    stroke(0);
    strokeWeight(2);
    line(cx + 2, r.y + 15, cx + 2, r.y + r.h - 15);
  }

  // 오른쪽 끝 위쪽 화살표
  const ax = r.x + r.w - 25;
  const ay = r.y + r.h / 2;
  stroke(40, 55, 105);
  strokeWeight(3);
  line(ax, ay + 9, ax, ay - 9);
  line(ax, ay - 9, ax - 7, ay - 1);
  line(ax, ay - 9, ax + 7, ay - 1);

  textAlign(CENTER, CENTER);
}

const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const timeEl = document.querySelector("#time");
const territoryEl = document.querySelector("#territory");
const scoreEl = document.querySelector("#score");
const comboEl = document.querySelector("#combo");
const recordAreaEl = document.querySelector("#recordArea");
const recordKillsEl = document.querySelector("#recordKills");
const recordSwingEl = document.querySelector("#recordSwing");
const sideRankScoreEl = document.querySelector("#sideRankScore");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlayTitle");
const overlayText = document.querySelector("#overlayText");
const startButton = document.querySelector("#startButton");
const pauseButton = document.querySelector("#pauseButton");
const restartButton = document.querySelector("#restartButton");
const boostButton = document.querySelector("#boostButton");
const shareButton = document.querySelector("#shareButton");
const loginButton = document.querySelector("#loginButton");
const claimButton = document.querySelector("#claimButton");
const eventButton = document.querySelector("#eventButton");
const mapSelect = document.querySelector("#mapSelect");
const skinSelect = document.querySelector("#skinSelect");
const touchButtons = document.querySelectorAll(".touch-pad button");
const toastEl = document.querySelector("#toast");

const size = 28;
const cell = canvas.width / size;
const roundSeconds = 30;
const tickMs = 115;
const totalCells = size * size;

const skins = {
  lime: { head: "#dfff6a", body: "#46f07e", trail: "rgba(70,240,126,0.42)", land: "rgba(70,240,126,0.28)" },
  bubble: { head: "#e8f7ff", body: "#49c8ff", trail: "rgba(73,200,255,0.42)", land: "rgba(73,200,255,0.28)" },
  ember: { head: "#ffe27a", body: "#ff7847", trail: "rgba(255,120,71,0.42)", land: "rgba(255,120,71,0.28)" },
};
const enemySkin = { head: "#ffe0e7", body: "#ff5a75", trail: "rgba(255,90,117,0.38)", land: "rgba(255,90,117,0.25)" };
const dirs = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

let territory;
let trails;
let obstacles;
let foods;
let powerups;
let player;
let enemy;
let running = false;
let paused = false;
let ended = false;
let lastTick = 0;
let startTime = 0;
let pausedAt = 0;
let score = 0;
let combo = 0;
let kills = 0;
let bestSwing = 0;
let lastPlayerPct = 0;
let touchStart = null;
let rushSpawned = false;

resetGame();
draw();

function resetGame() {
  territory = makeGrid(0);
  trails = makeGrid(0);
  obstacles = makeGrid(false);
  foods = [];
  powerups = [];
  score = 0;
  combo = 0;
  kills = 0;
  bestSwing = 0;
  lastPlayerPct = 0;
  rushSpawned = false;
  running = false;
  paused = false;
  ended = false;
  lastTick = 0;
  buildMap(mapSelect.value);
  player = makeSnake(1, 6, 20, "right");
  enemy = makeSnake(2, 21, 7, "left");
  seedHome(player, 5, 19);
  seedHome(enemy, 20, 6);
  for (let i = 0; i < 18; i += 1) spawnFood();
  for (let i = 0; i < 3; i += 1) spawnPowerup();
  pauseButton.textContent = "暂停";
  boostButton.textContent = "加速";
  updateHud(roundSeconds * 1000);
  renderRecords();
  showIntro();
}

function makeSnake(id, x, y, dirName) {
  return {
    id,
    body: [{ x, y }],
    dir: dirs[dirName],
    nextDir: dirs[dirName],
    desiredLength: 5,
    trail: [],
    boostUntil: 0,
    shieldUntil: 0,
    cutUntil: 0,
    lastTurn: 0,
  };
}

function startGame() {
  if (ended) resetGame();
  running = true;
  paused = false;
  ended = false;
  startTime = performance.now();
  lastTick = 0;
  hideOverlay();
  requestAnimationFrame(loop);
}

function loop(now) {
  if (!running || paused) return;
  const elapsed = now - startTime;
  const left = Math.max(0, roundSeconds * 1000 - elapsed);
  const interval = player.boostUntil > now ? tickMs * 0.68 : tickMs;

  if (now - lastTick >= interval) {
    step(now, left);
    draw();
    updateHud(left);
    lastTick = now;
  }

  if (left <= 0) {
    finishRound();
    return;
  }
  requestAnimationFrame(loop);
}

function step(now, leftMs) {
  if (leftMs <= 10000 && !rushSpawned) {
    rushSpawned = true;
    spawnRushFoods();
    toast("冲刺阶段：高价值能量点刷新");
  }
  moveEnemy(now);
  moveSnake(player, now);
  moveSnake(enemy, now);
  fadeOldItems(now);
  if (foods.length < 18) spawnFood();
  if (powerups.length < 3 && Math.random() < 0.08) spawnPowerup();
}

function moveSnake(snake, now) {
  snake.dir = snake.nextDir;
  const head = snake.body[0];
  const next = wrap({ x: head.x + snake.dir.x, y: head.y + snake.dir.y });

  if (obstacles[next.y][next.x]) {
    punish(snake, snake.id === 1 ? "撞上街障，掉了一段地盘" : "");
    return;
  }

  const rival = snake.id === 1 ? enemy : player;
  if (touchesSnake(next, rival)) {
    if (snake.shieldUntil > now) {
      trimSnake(rival, 2);
      if (snake.id === 1) {
        kills += 1;
        score += 120;
        toast("护盾反杀 +120");
      }
    } else {
      punish(snake, snake.id === 1 ? "撞到对手，损失身体和地盘" : "");
      if (rival.id === 1) score += 60;
      return;
    }
  }

  snake.body.unshift(next);
  while (snake.body.length > snake.desiredLength) snake.body.pop();

  collectFood(snake, next);
  collectPowerup(snake, next, now);
  paintTrail(snake, next);
}

function paintTrail(snake, point) {
  const owned = territory[point.y][point.x] === snake.id;
  if (!owned && trails[point.y][point.x] !== snake.id) {
    trails[point.y][point.x] = snake.id;
    snake.trail.push({ ...point });
  }

  if (owned && snake.trail.length >= 4) {
    closeLoop(snake);
  }
}

function closeLoop(snake) {
  const before = countTerritory(snake.id);
  const blocked = makeGrid(false);
  forEachCell((x, y) => {
    blocked[y][x] = obstacles[y][x] || territory[y][x] === snake.id || trails[y][x] === snake.id;
  });

  const outside = makeGrid(false);
  const queue = [];
  for (let i = 0; i < size; i += 1) {
    queueBorder(i, 0, blocked, outside, queue);
    queueBorder(i, size - 1, blocked, outside, queue);
    queueBorder(0, i, blocked, outside, queue);
    queueBorder(size - 1, i, blocked, outside, queue);
  }

  while (queue.length) {
    const p = queue.shift();
    for (const d of Object.values(dirs)) {
      const n = { x: p.x + d.x, y: p.y + d.y };
      if (inside(n) && !blocked[n.y][n.x] && !outside[n.y][n.x]) {
        outside[n.y][n.x] = true;
        queue.push(n);
      }
    }
  }

  snake.trail.forEach((p) => {
    territory[p.y][p.x] = snake.id;
    trails[p.y][p.x] = 0;
  });
  forEachCell((x, y) => {
    if (!outside[y][x] && !obstacles[y][x] && territory[y][x] !== snake.id) {
      territory[y][x] = snake.id;
      trails[y][x] = 0;
    }
  });

  snake.trail = [];
  const gained = Math.max(0, countTerritory(snake.id) - before);
  if (gained > 0 && snake.id === 1) {
    combo += 1;
    const gainScore = gained * 8 + combo * 45;
    score += gainScore;
    const pct = territoryPercent(1);
    bestSwing = Math.max(bestSwing, pct - lastPlayerPct);
    lastPlayerPct = pct;
    toast(`圈地 +${gained} 格，连圈 x${combo}`);
  }
}

function moveEnemy(now) {
  if (now - enemy.lastTurn < 260) return;
  enemy.lastTurn = now;
  const head = enemy.body[0];
  const options = Object.values(dirs)
    .filter((d) => !(d.x + enemy.dir.x === 0 && d.y + enemy.dir.y === 0))
    .map((d) => {
      const n = wrap({ x: head.x + d.x, y: head.y + d.y });
      let value = 0;
      if (obstacles[n.y][n.x]) value -= 999;
      if (territory[n.y][n.x] !== 2) value += 6;
      if (trails[n.y][n.x] === 1) value += 9;
      value += nearestValue(n, foods, 10);
      value += nearestValue(n, player.trail, 7);
      value += Math.random() * 6;
      return { d, value };
    })
    .sort((a, b) => b.value - a.value);
  enemy.nextDir = options[0]?.d || enemy.dir;
}

function collectFood(snake, point) {
  const index = foods.findIndex((food) => food.x === point.x && food.y === point.y);
  if (index === -1) return;
  const food = foods.splice(index, 1)[0];
  snake.desiredLength = Math.min(20, snake.desiredLength + (food.value > 15 ? 2 : 1));
  if (snake.id === 1) score += food.value || 15;
  spawnFood();
}

function collectPowerup(snake, point, now) {
  const index = powerups.findIndex((item) => item.x === point.x && item.y === point.y);
  if (index === -1) return;
  const item = powerups.splice(index, 1)[0];
  if (item.type === "boost") snake.boostUntil = now + 3600;
  if (item.type === "shield") snake.shieldUntil = now + 5200;
  if (item.type === "cut") {
    snake.cutUntil = now + 4200;
    if (snake.id === 1) trimSnake(enemy, 3);
  }
  if (snake.id === 1) {
    score += 40;
    toast({ boost: "加速喷漆已启动", shield: "护盾上线", cut: "切割对手 +40" }[item.type]);
  }
}

function punish(snake, message) {
  trimSnake(snake, 3);
  snake.trail.forEach((p) => (trails[p.y][p.x] = 0));
  snake.trail = [];
  erodeTerritory(snake.id, snake.id === 1 ? 18 : 12);
  if (snake.id === 1) {
    combo = 0;
    score = Math.max(0, score - 80);
    if (message) toast(message);
  }
}

function trimSnake(snake, amount) {
  snake.desiredLength = Math.max(3, snake.desiredLength - amount);
  while (snake.body.length > snake.desiredLength) snake.body.pop();
}

function erodeTerritory(id, amount) {
  const cells = [];
  forEachCell((x, y) => {
    if (territory[y][x] === id) cells.push({ x, y });
  });
  for (let i = 0; i < amount && cells.length; i += 1) {
    const index = Math.floor(Math.random() * cells.length);
    const [p] = cells.splice(index, 1);
    territory[p.y][p.x] = 0;
  }
}

function buildMap(name) {
  if (name === "maze") {
    for (let y = 5; y < 23; y += 1) {
      if (y !== 9 && y !== 18) obstacles[y][11] = true;
      if (y !== 7 && y !== 20) obstacles[y][17] = true;
    }
    for (let x = 6; x < 22; x += 1) {
      if (x !== 9 && x !== 19) obstacles[13][x] = true;
    }
  }
  if (name === "pool") {
    for (let y = 11; y <= 16; y += 1) {
      for (let x = 11; x <= 16; x += 1) {
        if ((x === 11 || x === 16 || y === 11 || y === 16) && !(x === 13 || x === 14 || y === 13 || y === 14)) {
          obstacles[y][x] = true;
        }
      }
    }
  }
}

function seedHome(snake, startX, startY) {
  for (let y = startY; y < startY + 3; y += 1) {
    for (let x = startX; x < startX + 3; x += 1) territory[y][x] = snake.id;
  }
}

function spawnFood() {
  const p = randomFreeCell();
  if (p) foods.push({ ...p, value: 15 });
}

function spawnRushFoods() {
  for (let i = 0; i < 6; i += 1) {
    const p = randomFreeCell();
    if (p) foods.push({ ...p, value: 45 });
  }
}

function spawnPowerup() {
  const p = randomFreeCell();
  if (!p) return;
  const type = ["boost", "shield", "cut"][Math.floor(Math.random() * 3)];
  powerups.push({ ...p, type, born: performance.now() });
}

function randomFreeCell() {
  for (let tries = 0; tries < 400; tries += 1) {
    const p = { x: Math.floor(Math.random() * size), y: Math.floor(Math.random() * size) };
    if (
      !obstacles[p.y][p.x] &&
      !foods.some((f) => f.x === p.x && f.y === p.y) &&
      !powerups.some((u) => u.x === p.x && u.y === p.y) &&
      !touchesSnake(p, player) &&
      !touchesSnake(p, enemy)
    ) {
      return p;
    }
  }
  return null;
}

function fadeOldItems(now) {
  powerups = powerups.filter((item) => now - item.born < 9000);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBoard();
  drawCells();
  drawItems();
  drawSnake(enemy, enemySkin);
  drawSnake(player, skins[skinSelect.value]);
}

function drawBoard() {
  ctx.fillStyle = "#2d2924";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "rgba(255,255,255,0.055)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += 1) {
    const p = i * cell + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, canvas.height);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(canvas.width, p);
    ctx.stroke();
  }
}

function drawCells() {
  const playerSkin = skins[skinSelect.value];
  forEachCell((x, y) => {
    const px = x * cell;
    const py = y * cell;
    if (territory[y][x] === 1) fillCell(px, py, playerSkin.land);
    if (territory[y][x] === 2) fillCell(px, py, enemySkin.land);
    if (trails[y][x] === 1) fillCell(px, py, playerSkin.trail);
    if (trails[y][x] === 2) fillCell(px, py, enemySkin.trail);
    if (obstacles[y][x]) {
      ctx.fillStyle = "#161310";
      roundRect(px + 2, py + 2, cell - 4, cell - 4, 4);
      ctx.fill();
    }
  });
}

function fillCell(x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
}

function drawItems() {
  foods.forEach((food) => {
    drawCircle(food.x, food.y, food.value > 15 ? "#fff06a" : "#ffd45c", food.value > 15 ? 0.34 : 0.25);
  });
  powerups.forEach((item) => {
    const colors = { boost: "#48bfff", shield: "#8cf6ff", cut: "#ff8b45" };
    drawCircle(item.x, item.y, colors[item.type], 0.34);
    ctx.fillStyle = "#1b1713";
    ctx.font = "900 11px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText({ boost: "速", shield: "盾", cut: "切" }[item.type], item.x * cell + cell / 2, item.y * cell + cell / 2);
  });
}

function drawSnake(snake, skin) {
  snake.body.forEach((part, index) => {
    ctx.fillStyle = index === 0 ? skin.head : skin.body;
    roundRect(part.x * cell + 3, part.y * cell + 3, cell - 6, cell - 6, 6);
    ctx.fill();
  });
}

function drawCircle(x, y, color, scale) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x * cell + cell / 2, y * cell + cell / 2, cell * scale, 0, Math.PI * 2);
  ctx.fill();
}

function changeDirection(name) {
  const wanted = dirs[name];
  if (!wanted) return;
  const reverse = wanted.x + player.dir.x === 0 && wanted.y + player.dir.y === 0;
  if (!reverse) player.nextDir = wanted;
}

function togglePause() {
  if (!running || ended) return;
  paused = !paused;
  pauseButton.textContent = paused ? "继续" : "暂停";
  if (paused) {
    pausedAt = performance.now();
    showOverlay("暂停中", "休息一下，继续后倒计时接着跑。", "继续抢地");
  } else {
    startTime += performance.now() - pausedAt;
    hideOverlay();
    requestAnimationFrame(loop);
  }
}

function finishRound() {
  running = false;
  ended = true;
  const pct = territoryPercent(1);
  const enemyPct = territoryPercent(2);
  const finalScore = Math.round(score + pct * 20 + kills * 120 + combo * 60);
  score = finalScore;
  saveRecords(pct);
  renderRecords();
  updateHud(0);
  showOverlay(
    pct >= enemyPct ? "街区拿下！" : "差一点翻盘",
    `你占了 ${pct.toFixed(1)}% 地盘，击败 ${kills} 次，最大翻盘 ${bestSwing.toFixed(1)}%。`,
    "再来 30 秒"
  );
}

function saveRecords(pct) {
  const old = readRecords();
  const next = {
    area: Math.max(old.area, pct),
    kills: Math.max(old.kills, kills),
    swing: Math.max(old.swing, bestSwing),
  };
  localStorage.setItem(recordKey(), JSON.stringify(next));
}

function readRecords() {
  return JSON.parse(localStorage.getItem(recordKey()) || "{\"area\":0,\"kills\":0,\"swing\":0}");
}

function recordKey() {
  const today = new Date().toISOString().slice(0, 10);
  return `snake-area-${today}`;
}

function renderRecords() {
  const records = readRecords();
  recordAreaEl.textContent = `${records.area.toFixed(0)}%`;
  recordKillsEl.textContent = records.kills;
  recordSwingEl.textContent = `${records.swing.toFixed(0)}%`;
}

function shareRecord() {
  const text = `我在《蛇蛇抢地盘》30 秒占了 ${territoryPercent(1).toFixed(1)}% 地图，分数 ${score}。`;
  navigator.clipboard?.writeText(text);
  toast("战绩已复制");
}

function updateHud(leftMs) {
  const pct = territoryPercent(1);
  timeEl.textContent = (leftMs / 1000).toFixed(1);
  territoryEl.textContent = `${pct.toFixed(0)}%`;
  scoreEl.textContent = score;
  comboEl.textContent = combo;
  if (sideRankScoreEl) sideRankScoreEl.textContent = `${pct.toFixed(0)}%`;
  boostButton.textContent = player.boostUntil > performance.now() ? "加速中" : "加速";
}

function showIntro() {
  showOverlay("圈地，抢分，最后 5 秒翻盘", "吃能量点变长，绕回自己的颜色即可圈地。撞到对手会掉身体和地盘，但不会立刻出局。", "开始抢地");
}

function showOverlay(title, text, buttonText) {
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  startButton.textContent = buttonText;
  overlay.classList.remove("hidden");
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toastEl.classList.remove("show"), 1400);
}

function makeGrid(value) {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => value));
}

function forEachCell(callback) {
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) callback(x, y);
  }
}

function countTerritory(id) {
  let count = 0;
  forEachCell((x, y) => {
    if (territory[y][x] === id) count += 1;
  });
  return count;
}

function territoryPercent(id) {
  return (countTerritory(id) / totalCells) * 100;
}

function touchesSnake(point, snake) {
  return snake.body.some((part) => part.x === point.x && part.y === point.y);
}

function wrap(point) {
  return { x: (point.x + size) % size, y: (point.y + size) % size };
}

function inside(point) {
  return point.x >= 0 && point.x < size && point.y >= 0 && point.y < size;
}

function queueBorder(x, y, blocked, outside, queue) {
  if (!blocked[y][x] && !outside[y][x]) {
    outside[y][x] = true;
    queue.push({ x, y });
  }
}

function nearestValue(point, list, maxValue) {
  if (!list.length) return 0;
  let best = Infinity;
  list.forEach((item) => {
    best = Math.min(best, Math.abs(point.x - item.x) + Math.abs(point.y - item.y));
  });
  return Math.max(0, maxValue - best);
}

function roundRect(x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

document.addEventListener("keydown", (event) => {
  const keys = {
    ArrowUp: "up",
    KeyW: "up",
    ArrowDown: "down",
    KeyS: "down",
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
  };
  if (event.code === "Space") {
    event.preventDefault();
    running && !ended ? togglePause() : startGame();
  }
  if (keys[event.code]) {
    event.preventDefault();
    changeDirection(keys[event.code]);
    if (!running && !ended) startGame();
  }
});

startButton.addEventListener("click", () => {
  paused ? togglePause() : startGame();
});
pauseButton.addEventListener("click", togglePause);
restartButton.addEventListener("click", () => {
  resetGame();
  startGame();
});
boostButton.addEventListener("click", () => {
  if (!running || ended) return;
  player.boostUntil = performance.now() + 1600;
  toast("短喷加速");
});
shareButton.addEventListener("click", shareRecord);
loginButton?.addEventListener("click", () => toast("账号中心接入位已预留"));
claimButton?.addEventListener("click", () => toast("任务奖励结算位已预留"));
eventButton?.addEventListener("click", () => toast("主题赛入口已预留"));
mapSelect.addEventListener("change", () => {
  resetGame();
  draw();
});
skinSelect.addEventListener("change", draw);

touchButtons.forEach((button) => {
  button.addEventListener("click", () => {
    changeDirection(button.dataset.dir);
    if (!running && !ended) startGame();
  });
});

canvas.addEventListener("touchstart", (event) => {
  const touch = event.changedTouches[0];
  touchStart = { x: touch.clientX, y: touch.clientY };
});

canvas.addEventListener("touchend", (event) => {
  if (!touchStart) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStart.x;
  const dy = touch.clientY - touchStart.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > 22) {
    changeDirection(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
    if (!running && !ended) startGame();
  }
  touchStart = null;
});

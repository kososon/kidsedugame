import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";
import { THEMES, DECO, pick, M, mk, BX, SP, G } from "./scenes.js";

import { FALL_TIME, initLook, applySky, addFace, makeDizzy, animateFall, burst, hitFlash, sound, updateFx, shadowAll } from "./fx.js";

import { playMusic, pauseMusic, stopMusic, say } from "./audio.js";
import { groundTexture, scrollGround } from "./fx.js";

const $ = id => document.getElementById(id);
const video = $("cam");
const NAMES = ["Pemain 1", "Pemain 2", "Pemain 3", "Pemain 4"];
const COLORS = ["#ff4d6d", "#4dabf7", "#ffd43b", "#69db7c"];
const HEX = [0xff4d6d, 0x4dabf7, 0xffd43b, 0x69db7c];
const GAME_SECONDS = 300;
const LANE_GAP = 2.4;

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $("game"), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const cam3 = new THREE.PerspectiveCamera(55, 1, 0.1, 300);
cam3.position.set(0, 4, 13);
cam3.lookAt(0, 0.2, -4);
const sun = new THREE.DirectionalLight(0xffffff, 1);
sun.position.set(5, 10, 5);
scene.add(sun, new THREE.AmbientLight(0xffffff, 0.35));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 400), new THREE.MeshStandardMaterial({ color: 0x333333 }));
ground.rotation.x = -Math.PI / 2;
ground.position.z = -180;
scene.add(ground);
const celestial = SP(8, 0, 30, -160, new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
scene.add(celestial);
initLook(renderer, scene, sun, ground);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  cam3.aspect = innerWidth / innerHeight;
  cam3.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ---------- State ----------
let mode = "menu";                   // menu | calib | play | pause | end
let count = 2, themeKey = "neon", theme = THEMES.neon, obsMat = null;
let patternIdx = 0, patternPos = 0;
const PATTERNS = [
  ["jump", "duck", "side", "jump", "side", "duck"],
  ["side", "side", "duck", "jump", "duck", "side", "jump"],
  ["duck", "jump", "jump", "side", "duck", "side", "jump", "duck"]
];
let detections = [], baselines = [], slotPose = [];
let players = [], scores = [], attempts = [];
let obstacles = [], decos = [], spawnCd = 0, decoCd = 0;
let elapsed = 0, timeLeft = GAME_SECONDS, speed = 9;
let calibT = 0, calibSamples = [], bigTimer = 0;
let lastCmd = 0, lastVid = -1, lastFrame = performance.now(), landmarker = null;

let extras = null;   // objek latar bergerak milik dunia aktif

function laneX(i) { return (i - (count - 1) / 2) * LANE_GAP; }

function applyTheme() {
  theme = THEMES[themeKey];
  applySky(scene, theme);
  groundTexture(themeKey, ground);
  scene.fog = new THREE.FogExp2(theme.fog, theme.density);
  ground.material.color.setHex(theme.ground);
  sun.color.setHex(theme.sun);
  celestial.material.color.setHex(theme.moon);
  sun.intensity = theme.sunI || 1;
  if (extras) extras.objs.forEach(o => scene.remove(o));
  ground.visible = true;
  extras = theme.extras ? theme.extras(scene, ground) : null;
  if (extras) extras.objs.forEach(o => { if (o.isMesh) o.receiveShadow = true; });
  obsMat = new THREE.MeshStandardMaterial({ color: theme.obs, emissive: theme.glow ? theme.obs : 0, emissiveIntensity: theme.glow ? 0.6 : 0 });
  decos.forEach(d => scene.remove(d.g));
  decos = [];
  for (let z = -70; z < 0; z += 5) spawnDeco(z);
}

function spawnDeco(z) {
  const g = DECO[pick(theme.decos)]();
  shadowAll(g);
  g.position.set((Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 12), 0, z);
  scene.add(g);
  decos.push({ g, z });
}

// ---------- Karakter ----------
// Gaya chibi: kepala besar, badan dan kaki pendek, bahan mengkilap seperti mainan
const TOY = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.0 });
function makePlayer(hex) {
  const skin = TOY(0xffd2a0), shirt = TOY(hex), pants = TOY(0x3a3d8f);
  const body = BX(0.6, 0.5, 0.4, 0, 0.95, 0, shirt);
  const head = G(SP(0.6, 0, 0, 0, skin)); head.position.set(0, 1.55, 0);
  const armL = G(BX(0.18, 0.5, 0.18, 0, -0.25, 0, skin)); armL.position.set(-0.38, 1.15, 0);
  const armR = G(BX(0.18, 0.5, 0.18, 0, -0.25, 0, skin)); armR.position.set(0.38, 1.15, 0);
  const legL = G(BX(0.24, 0.45, 0.24, 0, -0.22, 0, pants)); legL.position.set(-0.18, 0.45, 0);
  const legR = G(BX(0.24, 0.45, 0.24, 0, -0.22, 0, pants)); legR.position.set(0.18, 0.45, 0);
  const board = BX(0.9, 0.06, 1.8, 0, -0.03, 0.1, M(0xffb703));
  board.visible = theme.board;
  addFace(head);
  const dizzy = makeDizzy();
  const g = G(body, head, armL, armR, legL, legR, board, dizzy);
  head.add(SP(0.58, 0, 0.06, -0.08, M(0x6b3a22)));      // rambut belakang
  g.add(BX(0.42, 0.4, 0.2, 0, 0.95, -0.3, M(hex)));   // tas punggung, warnanya sama dengan baju
  g.rotation.y = Math.PI;
  shadowAll(g);
  return { g, head, armL, armR, legL, legR, board, dizzy, fall: 0 };
}

function buildScene() {
  players.forEach(p => scene.remove(p.g));
  obstacles.forEach(o => scene.remove(o.g));
  players = []; obstacles = []; scores = []; attempts = []; slotPose = [];
  for (let s = 0; s < count; s++) {
    const p = makePlayer(HEX[s]);
    p.g.position.set(laneX(s), 0, 6);
    scene.add(p.g);
    players.push(p);
    scores.push(0);
    attempts.push(0);
  }
}

// Menggerakkan karakter sesuai pose: lengan, kaki, kepala, lompat, tunduk, dan geser
function animatePlayer(s, dt) {
  const P = players[s], q = slotPose[s];
  if (animateFall(P, dt)) return;   // sedang jatuh: gerakan kamera diabaikan
  const act = q ? q.act : "stand";
  const tx = laneX(s) + (act === "right" ? 0.9 : act === "left" ? -0.9 : 0);
  P.g.position.x += (tx - P.g.position.x) * Math.min(1, dt * 10);
  P.g.position.y += ((act === "jump" ? 1.1 : 0) - P.g.position.y) * Math.min(1, dt * 15);
  P.g.scale.y += ((act === "duck" ? 0.6 : 1) - P.g.scale.y) * Math.min(1, dt * 12);

  const sw = Math.sin(elapsed * 9);
  const running = act !== "jump" && act !== "duck";
  // Sisi layar: tangan dan kaki kanan orang tampil di sisi kiri layar (cermin)
  const armUpL = q && q.rightUp, armUpR = q && q.leftUp;
  const kneeL = q && q.liftR, kneeR = q && q.liftL;
  P.armL.rotation.x += ((armUpL ? -2.9 : running ? -sw * 0.5 : 0) - P.armL.rotation.x) * Math.min(1, dt * 14);
  P.armR.rotation.x += ((armUpR ? -2.9 : running ? sw * 0.5 : 0) - P.armR.rotation.x) * Math.min(1, dt * 14);
  P.legL.rotation.x += ((kneeL ? -1.1 : running ? sw * 0.5 : 0) - P.legL.rotation.x) * Math.min(1, dt * 14);
  P.legR.rotation.x += ((kneeR ? -1.1 : running ? -sw * 0.5 : 0) - P.legR.rotation.x) * Math.min(1, dt * 14);

  const tilt = q ? Math.max(-0.5, Math.min(0.5, q.tilt * 6)) : 0;
  P.head.rotation.z += (tilt - P.head.rotation.z) * Math.min(1, dt * 8);

  // Tema laut: karakter berselancar, ikut bergoyang di atas papan
  P.board.visible = theme.board;
  P.g.rotation.z = theme.board ? Math.sin(elapsed * 2) * 0.08 : 0;
}

// ---------- Pose ----------
async function initPose() {
  try {
    $("status").textContent = "Memuat pengenal gerakan...";
    const fs = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
    landmarker = await PoseLandmarker.createFromOptions(fs, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
        delegate: "GPU"
      },
      runningMode: "VIDEO",
      numPoses: 4
    });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: "user" } });
    video.srcObject = stream;
    await video.play();
    $("status").textContent = "Siap! Pilih jumlah pemain dan dunia, lalu ucapkan start atau klik Mulai.";
  } catch (e) {
    $("status").textContent = "Kamera atau pengenal gerakan gagal dimuat. Pastikan akses kamera diizinkan dan membuka lewat HTTPS.";
    console.error(e);
  }
}

function readPoses() {
  if (!landmarker || video.readyState < 2 || video.currentTime === lastVid) return;
  lastVid = video.currentTime;
  const res = landmarker.detectForVideo(video, performance.now());
  detections = res.landmarks.map(lm => ({
    cx: 1 - (lm[11].x + lm[12].x) / 2,      // dibalik agar sesuai cermin layar
    hipY: (lm[23].y + lm[24].y) / 2,
    headY: lm[0].y,
    ankL: lm[27].y,
    ankR: lm[28].y,
    tilt: lm[8].y - lm[7].y,                // kemiringan kepala
    rightUp: lm[16].y < lm[12].y - 0.08,    // tangan kanan orang diangkat
    leftUp: lm[15].y < lm[11].y - 0.08      // tangan kiri orang diangkat
  }));
}

// Setiap pemain dikunci ke posisi kalibrasinya
function assignSlots() {
  const used = new Set();
  for (let s = 0; s < count; s++) {
    const b = baselines[s];
    let best = -1, bestDist = 0.3;
    detections.forEach((d, i) => {
      const dist = Math.abs(d.cx - b.cx);
      if (!used.has(i) && dist < bestDist) { bestDist = dist; best = i; }
    });
    if (best < 0) { slotPose[s] = null; continue; }
    used.add(best);
    const d = detections[best];
    b.hipY += (d.hipY - b.hipY) * 0.012;
    b.headY += (d.headY - b.headY) * 0.012;
    let act = "stand";
    if (d.hipY < b.hipY - 0.05) act = "jump";
    else if (d.headY > b.headY + 0.07) act = "duck";
    else if (d.cx - b.cx > 0.08) act = "right";
    else if (d.cx - b.cx < -0.08) act = "left";
    slotPose[s] = {
      act,
      rightUp: d.rightUp, leftUp: d.leftUp,
      liftR: d.ankR < b.ankR - 0.05, liftL: d.ankL < b.ankL - 0.05,
      tilt: d.tilt
    };
  }
}

function calibFrame(dt) {
  calibT += dt;
  if (detections.length === count) {
    calibSamples.push([...detections].sort((a, b) => a.cx - b.cx));
    $("cSub").textContent = "Tetap berdiri, sebentar lagi...";
  } else {
    $("cSub").textContent = `Berdiri di depan kamera. Terlihat ${detections.length} dari ${count} orang.`;
  }
  if (calibT >= 3 && calibSamples.length > 0) finishCalib();
}

function finishCalib() {
  baselines = [];
  const n = calibSamples.length;
  for (let s = 0; s < count; s++) {
    const b = { cx: 0, hipY: 0, headY: 0, ankL: 0, ankR: 0 };
    calibSamples.forEach(f => { for (const k in b) b[k] += f[s][k]; });
    for (const k in b) b[k] /= n;
    baselines.push(b);
  }
  startNewGame();
  stopMusic();
  $("calib").classList.add("hidden");
  showPlayUI();
  startCountdown();
}

// ---------- Hitung mundur ----------
const COUNT = [["1", "One"], ["2", "Two"], ["3", "Three"], ["GO!", "Go!"]];
let countStep = 0, countT = 0;
function startCountdown() { mode = "count"; countStep = 0; countT = 0; }
function countFrame(dt) {
  countT -= dt;
  if (countT > 0) return;
  if (countStep >= COUNT.length) { mode = "play"; playMusic(); return; }
  flash(COUNT[countStep][0], 900);
  say(COUNT[countStep][1]);
  countStep++;
  countT = 1;
}

// ---------- Rintangan ----------
function barM(h, x1, x2, y) { return BX(x2 - x1, h, 0.6, (x1 + x2) / 2, y, 0, obsMat); }

function buildObstacle(type, dir) {
  const g = new THREE.Group();
  if (type === "jump") g.add(barM(0.6, -6.5, 6.5, 0.5));
  else if (type === "duck") g.add(barM(0.4, -6.5, 6.5, 1.55));
  else {
    const gx = dir * 2.4;   // celah dinding di sisi "dir"
    g.add(barM(2.5, -6.5, gx - 1.1, 1.25), barM(2.5, gx + 1.1, 6.5, 1.25));
  }
  if (type !== "side") {
    const y = type === "jump" ? 0.95 : 1.9;
    for (const x of [-6.3, 6.3]) g.add(mk(theme.endGeo(), new THREE.MeshStandardMaterial({ color: theme.endColor }), x, y, 0));
  }
  return g;
}

function spawnObstacle() {
  const pat = PATTERNS[patternIdx];
  const type = pat[patternPos % pat.length];
  patternPos++;
  const dir = Math.random() < 0.5 ? -1 : 1;
  const g = buildObstacle(type, dir);
  shadowAll(g);
  g.position.z = -60;
  scene.add(g);
  obstacles.push({ g, type, dir, z: -60, ok: new Set(), seen: new Set(), done: false });
}

function satisfied(o, s) {
  const q = slotPose[s];
  if (!q) return false;
  if (o.type === "jump") return q.act === "jump";
  if (o.type === "duck") return q.act === "duck";
  return q.act === (o.dir > 0 ? "right" : "left");
}

// ---------- Loop permainan ----------
function update(dt) {
  elapsed += dt;
  timeLeft -= dt;
  speed = 9 + Math.min(elapsed / 30, 6) * 0.5;

  spawnCd -= dt;
  if (spawnCd <= 0) { spawnObstacle(); spawnCd = Math.max(1.4, 2.6 - elapsed / 200); }
  decoCd -= dt;
  if (decoCd <= 0) { spawnDeco(-70); decoCd = 0.45; }

  for (const d of decos) {
    d.z += speed * dt;
    d.g.position.z = d.z;
    if (d.g.userData.walk) d.g.rotation.z = Math.sin(elapsed * 4 + d.z) * 0.03;
  }
  decos = decos.filter(d => { if (d.z > 20) { scene.remove(d.g); return false; } return true; });

  for (const o of obstacles) {
    o.z += speed * dt;
    o.g.position.z = o.z;
    if (o.z >= 2.5 && o.z <= 5.8) {   // toleransi sebelum rintangan mengenai badan
      for (let s = 0; s < count; s++) {
        if (slotPose[s]) o.seen.add(s);
        if (satisfied(o, s)) o.ok.add(s);
      }
    }
    if (o.z > 5.8 && !o.done) {
      o.done = true;
      for (let s = 0; s < count; s++) {
        const p = players[s];
        if (p.fall > 0) continue;
        if (o.seen.has(s)) attempts[s]++;
        if (o.ok.has(s)) {
          scores[s]++;
          burst(scene, p.g.position.x, 2.4);
          sound(true);
        } else {
          p.fall = FALL_TIME;
          o.z = 99;            // hancurkan rintangan agar jatuhnya terlihat
          hitFlash();
          sound(false);
          flash("Ups!", 700);
        }
      }
    }
  }
  obstacles = obstacles.filter(o => { if (o.z > 8) { scene.remove(o.g); return false; } return true; });

  for (let s = 0; s < count; s++) animatePlayer(s, dt);

  if (timeLeft <= 0) endGame();
  updateHud();
}

function updateHud() {
  const t = Math.max(0, Math.ceil(timeLeft));
  $("timer").textContent = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  $("chips").innerHTML = Array.from({ length: count }, (_, s) =>
    `<div class="chip" style="background:${COLORS[s]}">${NAMES[s]} ⭐ ${scores[s]}${slotPose[s] ? "" : " (tidak terlihat)"}</div>`
  ).join("");
}

function flash(text, ms = 1200) {
  $("big").textContent = text;
  $("big").classList.remove("hidden");
  bigTimer = ms / 1000;
}

function showPlayUI() {
  $("menu").classList.add("hidden");
  $("pause").classList.add("hidden");
  $("hud").classList.remove("hidden");
  $("bar").classList.remove("hidden");
}

function beginCalib() {
  applyTheme();
  buildScene();
  mode = "calib";
  calibT = 0;
  calibSamples = [];
  $("menu").classList.add("hidden");
  $("end").classList.add("hidden");
  $("pause").classList.add("hidden");
  $("cText").textContent = count === 1 ? "Kalibrasi 1 pemain" : `Kalibrasi ${count} pemain`;
  $("cSub").textContent = "Berdiri di depan kamera...";
  $("calib").classList.remove("hidden");
}

function startNewGame() {
  timeLeft = GAME_SECONDS;
  elapsed = 0;
  spawnCd = 1.5;
  obstacles.forEach(o => scene.remove(o.g));
  obstacles = [];
  patternPos = 0;
  scores = scores.map(() => 0);
  attempts = attempts.map(() => 0);
}

function nextPattern() {
  patternIdx = (patternIdx + 1) % PATTERNS.length;
  patternPos = 0;
  flash("Rintangan baru!");
}

function toMenu() {
  mode = "menu";
  stopMusic();
  obstacles.forEach(o => scene.remove(o.g));
  obstacles = [];
  ["hud", "bar", "pause", "calib", "end"].forEach(id => $(id).classList.add("hidden"));
  $("menu").classList.remove("hidden");
}

function endGame() {
  mode = "end";
  stopMusic();
  const total = attempts.reduce((a, b) => a + b, 0);
  const got = scores.reduce((a, b) => a + b, 0);
  const r = total ? got / total : 0;
  const stars = r >= 0.8 ? 3 : r >= 0.5 ? 2 : 1;
  $("stars").textContent = "⭐".repeat(stars);
  $("endInfo").textContent = Array.from({ length: count }, (_, s) => `${NAMES[s]}: ${scores[s]} rintangan`).join("  •  ");
  ["hud", "bar"].forEach(id => $(id).classList.add("hidden"));
  $("end").classList.remove("hidden");
}

// ---------- Perintah suara dan tombol ----------
function cmd(c) {
  const now = performance.now();
  if (now - lastCmd < 1200) return;
  lastCmd = now;
  if (c === "start") {
    if (mode === "menu") beginCalib();
    else if (mode === "pause") { $("pause").classList.add("hidden"); startCountdown(); }
    else if (mode === "end") { toMenu(); beginCalib(); }
  } else if (c === "pause") {
    if (mode === "play" || mode === "count") { pauseMusic(); mode = "pause"; $("pause").classList.remove("hidden"); }
  } else if (c === "stop") {
    if (mode !== "menu") toMenu();
  } else if (c === "next") {
    if (mode === "play" || mode === "pause") nextPattern();
  }
}

function setupVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $("voice").textContent = "Suara tidak didukung di browser ini. Pakai Chrome atau tombol."; return; }
  const rec = new SR();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = "en-US";
  rec.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript.toLowerCase();
      const hit = ["start", "pause", "stop", "next"].find(w => t.includes(w));
      if (hit) { cmd(hit); break; }
    }
  };
  rec.onerror = ev => {
    if (ev.error === "not-allowed") $("voice").textContent = "Mikrofon tidak diizinkan. Pakai tombol klik.";
  };
  rec.onend = () => { if (!$("voice").textContent.startsWith("Mikrofon")) rec.start(); };
  try { rec.start(); $("voice").textContent = "Suara aktif: start, pause, stop, next"; } catch (e) {}
}

function buildMenu() {
  const mark = () => {
    document.querySelectorAll("#counts button").forEach(b => b.classList.toggle("on", +b.dataset.n === count));
    document.querySelectorAll("#styles button").forEach(b => b.classList.toggle("on", b.dataset.k === themeKey));
  };
  for (let n = 1; n <= 4; n++) {
    const b = document.createElement("button");
    b.textContent = `${n} pemain`;
    b.dataset.n = n;
    b.onclick = () => { count = n; mark(); };
    $("counts").append(b);
  }
  for (const k in THEMES) {
    const b = document.createElement("button");
    b.textContent = THEMES[k].name;
    b.dataset.k = k;
    b.onclick = () => { themeKey = k; mark(); };
    $("styles").append(b);
  }
  mark();
}

$("bStart").onclick = () => cmd("start");
$("bAgain").onclick = () => cmd("start");
$("bPause").onclick = () => cmd("pause");
$("bNext").onclick = () => cmd("next");
$("bStop").onclick = () => cmd("stop");
addEventListener("keydown", e => { if (e.key === "Enter" && mode === "menu") cmd("start"); });

// ---------- Loop utama ----------
function loop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  readPoses();
  if (extras) extras.update(dt, mode === "play" ? speed : 0, now / 1000);
  if (mode === "calib") calibFrame(dt);
  if (mode === "count") {
    assignSlots();
    for (let s = 0; s < count; s++) animatePlayer(s, dt);
    updateHud();
    countFrame(dt);
  }
  if (mode === "play") scrollGround(ground, speed * dt);
  if (mode === "play") {
    assignSlots();
    update(dt);
  }
  if (bigTimer > 0) {
    bigTimer -= dt;
    if (bigTimer <= 0) $("big").classList.add("hidden");
  }
  updateFx(scene, cam3, dt);
  renderer.render(scene, cam3);
  requestAnimationFrame(loop);
}

buildMenu();
applyTheme();
initPose();
setupVoice();
requestAnimationFrame(loop);

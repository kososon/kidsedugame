import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";

const $ = id => document.getElementById(id);
const video = $("cam");
const NAMES = ["Pemain 1", "Pemain 2", "Pemain 3", "Pemain 4"];
const COLORS = ["#ff4d6d", "#4dabf7", "#ffd43b", "#69db7c"];
const HEX = [0xff4d6d, 0x4dabf7, 0xffd43b, 0x69db7c];
const GAME_SECONDS = 300;
const LANE_GAP = 2.4;

// 5 gaya visual: warna langit/kabut, tanah, dan cahaya
const STYLES = {
  neon:   { name: "Neon", bg: 0x080818, fog: 0x080818, ground: 0x1a0033, light: 0xff66ff, obs: 0x00ffff, glow: true, density: 0.02 },
  waves:  { name: "Crashing Waves", bg: 0x6fc3df, fog: 0x6fc3df, ground: 0x1f6fa3, light: 0xffffff, obs: 0xf4a261, glow: false, density: 0.015 },
  mist:   { name: "Mist", bg: 0xaab4bb, fog: 0xaab4bb, ground: 0x6b7780, light: 0xdfe6ea, obs: 0x8d99ae, glow: false, density: 0.05 },
  ue5:    { name: "Unreal Engine 5", bg: 0x2b3a4a, fog: 0x2b3a4a, ground: 0x3d4b3a, light: 0xfff1d0, obs: 0xb08968, glow: false, density: 0.01 },
  cine:   { name: "Cinematic", bg: 0x1b1412, fog: 0x1b1412, ground: 0x2e1f17, light: 0xff9d4d, obs: 0x7f5539, glow: false, density: 0.025 }
};

// Pola rintangan: "jump" = lompat, "duck" = menunduk, "side" = menghindar ke sisi
const PATTERNS = [
  ["jump", "duck", "side", "jump", "side", "duck"],
  ["side", "side", "duck", "jump", "duck", "side", "jump"],
  ["duck", "jump", "jump", "side", "duck", "side", "jump", "duck"]
];

let mode = "menu";            // menu | calib | play | pause | end
let count = 2, styleKey = "neon";
let patternIdx = 0, patternPos = 0;
let detections = [];          // pose yang terlihat di frame ini
let baselines = [];           // posisi berdiri tiap pemain (hasil kalibrasi, dikunci)
let slotAct = [];             // aksi tiap pemain: jump | duck | left | right | stand | null
let players = [], scores = [], attempts = [];
let obstacles = [], spawnCd = 0, elapsed = 0, timeLeft = GAME_SECONDS, speed = 9;
let calibT = 0, calibSamples = [], bigTimer = 0;
let lastCmd = 0, lastVid = -1, lastFrame = performance.now(), landmarker = null;

// ---------- 3D ----------
const renderer = new THREE.WebGLRenderer({ canvas: $("game"), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera3 = new THREE.PerspectiveCamera(55, 1, 0.1, 300);
camera3.position.set(0, 4, 14);
camera3.lookAt(0, 1.2, -10);

// Pencahayaan 3 titik: key light + hemisphere fill + rim light agar volume 3D tegas
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(6, 12, 8);
const hemi = new THREE.HemisphereLight(0xffffff, 0x222233, 0.45);
const rim = new THREE.DirectionalLight(0xff66ff, 0.8);
rim.position.set(-6, 5, -10);
scene.add(sun, hemi, rim);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 400),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.z = -180;
scene.add(ground);

// Material bersama (color diset 0xffffff karena warna asli dibentuk di CanvasTexture)
const obsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.35 });
const capMat = new THREE.MeshStandardMaterial({ color: 0x262a3f, roughness: 0.4, metalness: 0.65 });
const edgeMat = new THREE.LineBasicMaterial({ color: 0xbffcff });
const gapMat = new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.28, depthWrite: false });
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false });

let obsTex = null;
let groundTex = null;

function makeObsTexture(s) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");

  const base = new THREE.Color(s.obs);
  const dark = base.clone().multiplyScalar(0.38);

  ctx.fillStyle = "#" + base.getHexString();
  ctx.fillRect(0, 0, 256, 256);

  // Garis diagonal peringatan (seamless horizontal & vertikal)
  ctx.fillStyle = "#" + dark.getHexString();
  for (let i = -256; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 28, 0);
    ctx.lineTo(i + 28 - 256, 256);
    ctx.lineTo(i - 256, 256);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeGroundTexture(s) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");

  const base = new THREE.Color(s.ground);
  const alt = base.clone().multiplyScalar(0.8);
  const line = base.clone().lerp(
    new THREE.Color(s.glow ? s.light : 0xffffff),
    s.glow ? 0.45 : 0.18
  );

  ctx.fillStyle = "#" + base.getHexString();
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = "#" + alt.getHexString();
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillRect(128, 128, 128, 128);

  ctx.strokeStyle = "#" + line.getHexString();
  ctx.lineWidth = s.glow ? 4 : 3;
  ctx.strokeRect(0, 0, 128, 128);
  ctx.strokeRect(128, 0, 128, 128);
  ctx.strokeRect(0, 128, 128, 128);
  ctx.strokeRect(128, 128, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(15, 100); // 1 kotak repeat = 4x4 unit dunia
  tex.anisotropy = 4;
  return tex;
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera3.aspect = w / h;
  camera3.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

function applyStyle() {
  const s = STYLES[styleKey];
  scene.background = new THREE.Color(s.bg);
  scene.fog = new THREE.FogExp2(s.fog, s.density);

  // Di mode Neon, key light dibuat putih-cyan supaya tidak meredam warna rintangan cyan;
  // warna magenta (s.light) dipindahkan ke rim light belakang
  sun.color.setHex(s.glow ? 0xdff8ff : s.light);
  sun.intensity = s.glow ? 1.15 : 1.1;
  hemi.color.setHex(s.glow ? 0x66ccff : s.light);
  hemi.groundColor.setHex(s.ground);
  rim.color.setHex(s.light);
  rim.intensity = s.glow ? 0.9 : 0.4;

  if (obsTex) obsTex.dispose();
  obsTex = makeObsTexture(s);
  obsMat.map = obsTex;
  obsMat.color.setHex(0xffffff);
  obsMat.roughness = s.glow ? 0.28 : 0.55;
  obsMat.metalness = s.glow ? 0.45 : 0.15;
  obsMat.emissive.setHex(s.glow ? s.obs : 0x000000);
  obsMat.emissiveIntensity = s.glow ? 0.22 : 0; // Jaga rendah agar shading gelap-terang tetap terlihat
  obsMat.needsUpdate = true;

  if (groundTex) groundTex.dispose();
  groundTex = makeGroundTexture(s);
  ground.material.map = groundTex;
  ground.material.roughness = styleKey === "waves" ? 0.35 : s.glow ? 0.55 : 0.85;
  ground.material.needsUpdate = true;

  edgeMat.color.copy(new THREE.Color(s.obs).lerp(new THREE.Color(0xffffff), 0.55));
  capMat.color.copy(new THREE.Color(s.ground).lerp(new THREE.Color(0x1f2937), 0.7));
  gapMat.color.setHex(s.obs);
  gapMat.opacity = s.glow ? 0.28 : 0.2;
}

function laneX(i) { return (i - (count - 1) / 2) * LANE_GAP; }

function removeObsGroup(g) {
  g.traverse(obj => { if (obj.geometry) obj.geometry.dispose(); });
  scene.remove(g);
}

function makePlayer(shirtHex) {
  const g = new THREE.Group();
  const m = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 });
  const skin = m(0xf1c27d), shirt = m(shirtHex), pants = m(0x33335a);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), skin); head.position.y = 1.75;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.4), shirt); body.position.y = 1.1;
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.2), skin); armL.position.set(-0.5, 1.1, 0);
  const armR = armL.clone(); armR.position.x = 0.5;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.8, 0.25), pants); legL.position.set(-0.2, 0.4, 0);
  const legR = legL.clone(); legR.position.x = 0.2;

  // Bayangan di bawah kaki agar karakter tidak terlihat melayang
  const pShadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), shadowMat);
  pShadow.rotation.x = -Math.PI / 2;
  pShadow.position.y = 0.02;
  g.userData.shadow = pShadow;

  g.add(head, body, armL, armR, legL, legR, pShadow);
  return g;
}

function buildScene() {
  players.forEach(p => scene.remove(p));
  obstacles.forEach(o => removeObsGroup(o.g));
  players = []; obstacles = []; scores = []; attempts = []; slotAct = [];
  for (let s = 0; s < count; s++) {
    const p = makePlayer(HEX[s]);
    p.position.set(laneX(s), 0, 6);
    scene.add(p);
    players.push(p);
    scores.push(0);
    attempts.push(0);
  }
}

function box(h, x1, x2, y) {
  const w = x2 - x1;
  const d = 0.65;
  const geo = new THREE.BoxGeometry(w, h, d);

  // Skala UV supaya motif garis diagonal tidak melar di palang lebar vs dinding tinggi
  const uv = geo.attributes.uv;
  const n = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const uScale = nx > 0.5 ? d / 2 : w / 2;
    const vScale = ny > 0.5 ? d / 2 : h / 1.2;
    uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
  }

  const m = new THREE.Mesh(geo, obsMat);
  m.position.set((x1 + x2) / 2, y, 0);
  m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
  return m;
}

function post(w, h, d, x, y) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geo, capMat);
  m.position.set(x, y, 0);
  m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
  return m;
}

function obsShadow(w, d, x) {
  const s = new THREE.Mesh(new THREE.PlaneGeometry(w, d), shadowMat);
  s.rotation.x = -Math.PI / 2;
  s.position.set(x, 0.02, 0);
  return s;
}

function spawnObstacle() {
  const pat = PATTERNS[patternIdx];
  const type = pat[patternPos % pat.length];
  patternPos++;
  const dir = Math.random() < 0.5 ? -1 : 1;
  const g = new THREE.Group();

  if (type === "jump") {
    // Palang rendah + penyangga kiri/kanan + bayangan lantai
    g.add(box(0.6, -6.5, 6.5, 0.5));
    g.add(post(0.32, 0.95, 0.9, -6.5, 0.475), post(0.32, 0.95, 0.9, 6.5, 0.475));
    g.add(obsShadow(13.6, 1.5, 0));
  } else if (type === "duck") {
    // Palang tinggi dengan tiang gerbang penuh sampai tanah agar jelas harus ditunduki
    g.add(box(0.4, -6.5, 6.5, 1.55));
    g.add(post(0.35, 2.0, 0.9, -6.5, 1.0), post(0.35, 2.0, 0.9, 6.5, 1.0));
    g.add(obsShadow(13.6, 1.8, 0));
  } else {
    // Dinding dengan kusen tiang di tepi celah + jalur cahaya pemandu di lantai
    const gx = dir * 2.4;
    const lw1 = -6.5, lw2 = gx - 1.1;
    const rw1 = gx + 1.1, rw2 = 6.5;
    g.add(box(2.5, lw1, lw2, 1.25), box(2.5, rw1, rw2, 1.25));
    g.add(post(0.26, 2.65, 0.85, lw2, 1.325), post(0.26, 2.65, 0.85, rw1, 1.325));
    g.add(obsShadow(lw2 - lw1 + 0.4, 1.5, (lw1 + lw2) / 2));
    g.add(obsShadow(rw2 - rw1 + 0.4, 1.5, (rw1 + rw2) / 2));

    const lane = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 3.2), gapMat);
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(gx, 0.03, 0);
    g.add(lane);
  }

  g.position.z = -60;
  scene.add(g);
  obstacles.push({ g, type, dir, z: -60, ok: new Set(), seen: new Set(), done: false });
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
    $("status").textContent = "Siap! Pilih jumlah pemain lalu ucapkan start atau klik Mulai.";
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
    cx: 1 - (lm[11].x + lm[12].x) / 2,   // dibalik agar sesuai arah cermin layar
    hipY: (lm[23].y + lm[24].y) / 2,
    headY: lm[0].y
  }));
}

// Setiap pemain dikunci ke posisi kalibrasinya (cx terdekat)
function assignSlots() {
  const used = new Set();
  for (let s = 0; s < count; s++) {
    const b = baselines[s];
    let best = -1, bestDist = 0.3;
    detections.forEach((d, i) => {
      const dist = Math.abs(d.cx - b.cx);
      if (!used.has(i) && dist < bestDist) { bestDist = dist; best = i; }
    });
    if (best < 0) { slotAct[s] = null; continue; }
    used.add(best);
    const d = detections[best];
    let a = "stand";
    if (d.hipY < b.hipY - 0.05) a = "jump";
    else if (d.headY > b.headY + 0.07) a = "duck";
    else if (d.cx - b.cx > 0.08) a = "right";
    else if (d.cx - b.cx < -0.08) a = "left";
    slotAct[s] = a;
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
  for (let s = 0; s < count; s++) {
    let cx = 0, hipY = 0, headY = 0;
    calibSamples.forEach(frame => { cx += frame[s].cx; hipY += frame[s].hipY; headY += frame[s].headY; });
    const n = calibSamples.length;
    baselines.push({ cx: cx / n, hipY: hipY / n, headY: headY / n });
  }
  mode = "play";
  startNewGame();
  $("calib").classList.add("hidden");
  showPlayUI();
  flash("Ayo!");
}

// ---------- Game loop ----------
function satisfied(o, s) {
  const a = slotAct[s];
  if (o.type === "jump") return a === "jump";
  if (o.type === "duck") return a === "duck";
  return a === (o.dir > 0 ? "right" : "left");
}

function update(dt) {
  elapsed += dt;
  timeLeft -= dt;
  speed = 9 + Math.min(elapsed / 30, 6) * 0.5;
  if (groundTex) groundTex.offset.y = (groundTex.offset.y + (speed * dt) / 4) % 1;

  spawnCd -= dt;
  if (spawnCd <= 0) {
    spawnObstacle();
    spawnCd = Math.max(1.4, 2.6 - elapsed / 200);
  }

  for (const o of obstacles) {
    o.z += speed * dt;
    o.g.position.z = o.z;
    if (o.z >= 4.5 && o.z <= 7.5) {
      for (let s = 0; s < count; s++) {
        if (slotAct[s] !== null) o.seen.add(s);
        if (satisfied(o, s)) o.ok.add(s);
      }
    }
    if (o.z > 7.5 && !o.done) {
      o.done = true;
      for (let s = 0; s < count; s++) {
        if (o.seen.has(s)) attempts[s]++;
        if (o.ok.has(s)) scores[s]++;
      }
    }
  }
  obstacles = obstacles.filter(o => {
    if (o.z > 14) { removeObsGroup(o.g); return false; }
    return true;
  });

  for (let s = 0; s < count; s++) {
    const p = players[s], a = slotAct[s];
    const tx = laneX(s) + (a === "right" ? 0.9 : a === "left" ? -0.9 : 0);
    p.position.x += (tx - p.position.x) * Math.min(1, dt * 10);
    const ty = a === "jump" ? 1.1 : 0;
    p.position.y += (ty - p.position.y) * Math.min(1, dt * 15);
    p.scale.y += ((a === "duck" ? 0.6 : 1) - p.scale.y) * Math.min(1, dt * 12);
    if (p.userData.shadow) {
      const sy = Math.max(0.01, p.scale.y);
      p.userData.shadow.position.y = (0.02 - p.position.y) / sy;
      const shrink = Math.max(0.55, 1 - p.position.y * 0.35);
      p.userData.shadow.scale.set(shrink, shrink, 1);
    }
  }

  if (timeLeft <= 0) endGame();
  updateHud();
}

function updateHud() {
  const t = Math.max(0, Math.ceil(timeLeft));
  $("timer").textContent = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  $("chips").innerHTML = players.length
    ? Array.from({ length: count }, (_, s) =>
        `<div class="chip" style="background:${COLORS[s]}">${NAMES[s]} ⭐ ${scores[s]}${slotAct[s] === null ? " (tidak terlihat)" : ""}</div>`
      ).join("")
    : "";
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
  buildScene();
  applyStyle();
  mode = "calib";
  calibT = 0;
  calibSamples = [];
  $("menu").classList.add("hidden");
  $("end").classList.add("hidden");
  $("pause").classList.add("hidden");
  $("cText").textContent = count === 1 ? "Kalibrasi 1 pemain" : `Kalibrasi ${count} pemain`;
  $("calib").classList.remove("hidden");
  $("cSub").textContent = "Berdiri di depan kamera...";
}

function startNewGame() {
  timeLeft = GAME_SECONDS;
  elapsed = 0;
  spawnCd = 1.5;
  obstacles.forEach(o => removeObsGroup(o.g));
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
  obstacles.forEach(o => removeObsGroup(o.g));
  obstacles = [];
  $("hud").classList.add("hidden");
  $("bar").classList.add("hidden");
  $("pause").classList.add("hidden");
  $("calib").classList.add("hidden");
  $("end").classList.add("hidden");
  $("menu").classList.remove("hidden");
}

function endGame() {
  mode = "end";
  const total = attempts.reduce((a, b) => a + b, 0);
  const got = scores.reduce((a, b) => a + b, 0);
  const r = total ? got / total : 0;
  const stars = r >= 0.8 ? 3 : r >= 0.5 ? 2 : 1;
  $("stars").textContent = "⭐".repeat(stars);
  $("endInfo").textContent = Array.from({ length: count }, (_, s) => `${NAMES[s]}: ${scores[s]} rintangan`).join("  •  ");
  $("hud").classList.add("hidden");
  $("bar").classList.add("hidden");
  $("end").classList.remove("hidden");
}

// ---------- Perintah (suara + tombol) ----------
function cmd(c) {
  const now = performance.now();
  if (now - lastCmd < 1200) return;
  lastCmd = now;
  if (c === "start") {
    if (mode === "menu") beginCalib();
    else if (mode === "pause") { mode = "play"; $("pause").classList.add("hidden"); }
    else if (mode === "end") { toMenu(); beginCalib(); }
  } else if (c === "pause") {
    if (mode === "play") { mode = "pause"; $("pause").classList.remove("hidden"); }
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
    document.querySelectorAll("#styles button").forEach(b => b.classList.toggle("on", b.dataset.k === styleKey));
  };
  for (let n = 1; n <= 4; n++) {
    const b = document.createElement("button");
    b.textContent = `${n} pemain`;
    b.dataset.n = n;
    b.onclick = () => { count = n; mark(); };
    $("counts").append(b);
  }
  for (const k in STYLES) {
    const b = document.createElement("button");
    b.textContent = STYLES[k].name;
    b.dataset.k = k;
    b.onclick = () => { styleKey = k; applyStyle(); mark(); };
    $("styles").append(b);
  }
  mark();
}

$("bStart").onclick = () => cmd("start");
$("bAgain").onclick = () => cmd("start");
$("bPause").onclick = () => cmd("pause");
$("bNext").onclick = () => cmd("next");
$("bStop").onclick = () => cmd("stop");
addEventListener("keydown", e => {
  if (e.key === "Enter" && mode === "menu") cmd("start");
});

// ---------- Loop utama ----------
function loop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  readPoses();
  if (mode === "calib") calibFrame(dt);
  if (mode === "play") {
    assignSlots();
    update(dt);
  }
  if (bigTimer > 0) {
    bigTimer -= dt;
    if (bigTimer <= 0) $("big").classList.add("hidden");
  }
  renderer.render(scene, camera3);
  requestAnimationFrame(loop);
}

buildMenu();
applyStyle();
initPose();
setupVoice();
requestAnimationFrame(loop);

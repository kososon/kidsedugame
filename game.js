import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";

const $ = id => document.getElementById(id);
const video = $("cam");
const camOverlay = $("camOverlay");
const camCtx = camOverlay.getContext("2d");

const NAMES = ["Pemain 1", "Pemain 2", "Pemain 3", "Pemain 4"];
const COLORS = ["#ff4d6d", "#4dabf7", "#ffd43b", "#69db7c"];
const HEX = [0xff4d6d, 0x4dabf7, 0xffd43b, 0x69db7c];
const GAME_SECONDS = 300;
const TRACK_HALF = 6.8;
const TILE_LEN = 12;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const pick = a => a[Math.floor(Math.random() * a.length)];
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

// ---------- Audio efek sederhana (Web Audio API, tanpa file eksternal) ----------
const SFX = {
  ctx: null,
  enabled: true,
  unlock() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch {}
  },
  tone(freq, freqEnd, dur, type = "sine", vol = 0.12, delay = 0) {
    if (!this.enabled || !this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freqEnd !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch {}
  },
  noise(dur, filterFreq, vol = 0.14) {
    if (!this.enabled || !this.ctx) return;
    try {
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, Math.floor(sr * dur), sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = "bandpass";
      flt.frequency.setValueAtTime(filterFreq, this.ctx.currentTime);
      flt.frequency.exponentialRampToValueAtTime(Math.max(120, filterFreq * 0.25), this.ctx.currentTime + dur);
      flt.Q.value = 1.2;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
      src.connect(flt).connect(gain).connect(this.ctx.destination);
      src.start();
    } catch {}
  },
  pass() {
    this.tone(523, 523, 0.12, "triangle", 0.09, 0);
    this.tone(659, 659, 0.12, "triangle", 0.09, 0.07);
    this.tone(784, 880, 0.18, "triangle", 0.1, 0.14);
  },
  fall(kind) {
    if (kind === "splash") {
      this.noise(0.55, 1600, 0.2);
      this.tone(360, 110, 0.22, "sine", 0.12, 0.05);
      this.tone(240, 80, 0.24, "sine", 0.1, 0.18);
    } else if (kind === "glitch") {
      this.tone(520, 140, 0.18, "sawtooth", 0.08, 0);
      this.tone(260, 720, 0.14, "square", 0.05, 0.1);
      this.tone(390, 90, 0.22, "sawtooth", 0.07, 0.19);
    } else {
      this.tone(220, 72, 0.22, "triangle", 0.15, 0);
      this.tone(330, 180, 0.14, "sine", 0.09, 0.11);
      this.noise(0.18, 520, 0.09);
    }
  },
  calibDone() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, f, 0.18, "triangle", 0.1, i * 0.07));
  },
  end() {
    [523, 659, 784, 659, 1046].forEach((f, i) => this.tone(f, f, 0.22, "triangle", 0.11, i * 0.1));
  }
};

// ---------- Helper bentuk & tekstur 3D ----------
function mat(c, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color: c,
    roughness: opts.r !== undefined ? opts.r : 0.65,
    metalness: opts.m !== undefined ? opts.m : 0.08,
    emissive: opts.em !== undefined ? opts.em : (opts.glow ? c : 0x000000),
    emissiveIntensity: opts.ei !== undefined ? opts.ei : (opts.glow ? 1.15 : 0),
    transparent: Boolean(opts.tr),
    opacity: opts.op !== undefined ? opts.op : 1,
    side: opts.ds ? THREE.DoubleSide : THREE.FrontSide
  });
}
function mk(geo, m, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  return o;
}
const BX = (w, h, d, x, y, z, m) => mk(new THREE.BoxGeometry(w, h, d), m, x, y, z);
const SP = (r, x, y, z, m, seg = 12) => mk(new THREE.SphereGeometry(r, seg, Math.max(8, seg - 2)), m, x, y, z);
const CY = (rt, rb, h, x, y, z, m, seg = 10) => mk(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z);
const CO = (r, h, x, y, z, m, seg = 8) => mk(new THREE.ConeGeometry(r, h, seg), m, x, y, z);
const GR = (...kids) => { const g = new THREE.Group(); kids.forEach(k => g.add(k)); return g; };

function disposeGroup(g) {
  const seenGeo = new Set();
  const seenMat = new Set();
  g.traverse(obj => {
    if (obj.geometry && !obj.userData.sharedGeo && !seenGeo.has(obj.geometry)) {
      seenGeo.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (obj.material && !obj.userData.sharedMat && !seenMat.has(obj.material)) {
      seenMat.add(obj.material);
      if (typeof obj.material.dispose === "function") obj.material.dispose();
    }
  });
  if (g.parent) g.parent.remove(g);
}

// ---------- Tekstur prosedural Canvas ----------
function makeRadialShadowTex() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0, "rgba(0,0,0,0.58)");
  g.addColorStop(0.6, "rgba(0,0,0,0.28)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeSkyTex(key) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 0, 256);

  if (key === "neon") {
    g.addColorStop(0, "#050114");
    g.addColorStop(0.35, "#190642");
    g.addColorStop(0.52, "#4a0c6e");
    g.addColorStop(0.60, "#ff2ca8");
    g.addColorStop(0.75, "#180436");
    g.addColorStop(1, "#09021a");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = pick(["#ffffff", "#00f6ff", "#ff66ff", "#ffe53b"]);
      ctx.globalAlpha = rand(0.35, 0.95);
      ctx.beginPath(); ctx.arc(rand(0, 512), rand(0, 125), rand(0.8, 2.1), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (key === "laut") {
    g.addColorStop(0, "#1d8fd4");
    g.addColorStop(0.36, "#58c4ef");
    g.addColorStop(0.54, "#c5f1ff");
    g.addColorStop(0.66, "#2ca8dc");
    g.addColorStop(1, "#126398");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    for (let i = 0; i < 20; i++) {
      const cx = rand(0, 512), cy = rand(40, 118), rx = rand(18, 42);
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, rx * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + rx * 0.4, cy + 3, rx * 0.7, rx * 0.34, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (key === "gunung") {
    g.addColorStop(0, "#4f728f");
    g.addColorStop(0.32, "#89a8ba");
    g.addColorStop(0.54, "#d3e0e6");
    g.addColorStop(0.70, "#8fa899");
    g.addColorStop(1, "#415944");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "rgba(255,255,255,0.38)";
    for (let i = 0; i < 24; i++) {
      ctx.beginPath(); ctx.ellipse(rand(0, 512), rand(65, 138), rand(28, 70), rand(8, 18), 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (key === "kota") {
    g.addColorStop(0, "#050918");
    g.addColorStop(0.34, "#101b3d");
    g.addColorStop(0.52, "#24315e");
    g.addColorStop(0.62, "#3a2e5c");
    g.addColorStop(1, "#0d1222");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = pick(["#ffffff", "#ffe6a8", "#a8dcff"]);
      ctx.globalAlpha = rand(0.3, 0.9);
      ctx.beginPath(); ctx.arc(rand(0, 512), rand(0, 120), rand(0.7, 1.8), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    g.addColorStop(0, "#4e2259");
    g.addColorStop(0.24, "#a83e56");
    g.addColorStop(0.45, "#f07c3e");
    g.addColorStop(0.58, "#ffd166");
    g.addColorStop(0.75, "#c47d3b");
    g.addColorStop(1, "#6b4120");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "rgba(255,214,160,0.42)";
    for (let i = 0; i < 18; i++) {
      ctx.beginPath(); ctx.ellipse(rand(0, 512), rand(60, 130), rand(26, 68), rand(6, 14), 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function makeSunDiscTex(key) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const ctx = c.getContext("2d");

  if (key === "neon") {
    const halo = ctx.createRadialGradient(128, 128, 52, 128, 128, 126);
    halo.addColorStop(0, "rgba(255,70,220,0.75)");
    halo.addColorStop(1, "rgba(255,70,220,0)");
    ctx.fillStyle = halo; ctx.fillRect(0, 0, 256, 256);
    ctx.save();
    ctx.beginPath(); ctx.arc(128, 128, 86, 0, Math.PI * 2); ctx.clip();
    const sg = ctx.createLinearGradient(0, 42, 0, 214);
    sg.addColorStop(0, "#fff466");
    sg.addColorStop(0.45, "#ff6ec7");
    sg.addColorStop(1, "#7b2cff");
    ctx.fillStyle = sg; ctx.fillRect(42, 42, 172, 172);
    ctx.globalCompositeOperation = "destination-out";
    for (let y = 128; y < 220; y += 15) ctx.fillRect(30, y, 196, (y - 120) * 0.1 + 3);
    ctx.restore();
  } else if (key === "laut") {
    const g = ctx.createRadialGradient(128, 128, 22, 128, 128, 126);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.32, "#fff5a8");
    g.addColorStop(0.6, "rgba(255,220,110,0.45)");
    g.addColorStop(1, "rgba(255,220,110,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  } else if (key === "kota") {
    const g = ctx.createRadialGradient(128, 128, 30, 128, 128, 126);
    g.addColorStop(0, "#f5f8ff");
    g.addColorStop(0.38, "#dce8ff");
    g.addColorStop(0.55, "rgba(180,210,255,0.28)");
    g.addColorStop(1, "rgba(180,210,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  } else if (key === "gunung") {
    const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
    g.addColorStop(0, "rgba(255,255,255,0.95)");
    g.addColorStop(0.45, "rgba(235,244,250,0.42)");
    g.addColorStop(1, "rgba(235,244,250,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  } else {
    const g = ctx.createRadialGradient(128, 128, 34, 128, 128, 126);
    g.addColorStop(0, "#fff8cf");
    g.addColorStop(0.45, "#ffb948");
    g.addColorStop(0.7, "rgba(255,120,40,0.45)");
    g.addColorStop(1, "rgba(255,100,40,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(c);
}

function makeGroundTex(key) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 512;
  const ctx = c.getContext("2d");

  if (key === "neon") {
    ctx.fillStyle = "#12042b"; ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 64) {
      for (let x = 0; x < 512; x += 64) {
        ctx.fillStyle = ((x / 64 + y / 64) % 2 === 0) ? "#1b063d" : "#140430";
        ctx.fillRect(x, y, 64, 64);
      }
    }
    ctx.lineWidth = 5;
    for (let y = 0; y <= 512; y += 64) {
      ctx.strokeStyle = y % 128 === 0 ? "#00f6ff" : "#ff3df2";
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }
    for (let x = 0; x <= 512; x += 64) {
      ctx.strokeStyle = x % 128 === 0 ? "#ff3df2" : "#7b4dff";
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
    }
    ctx.fillStyle = "rgba(0,246,255,0.14)";
    ctx.fillRect(156, 0, 200, 512);
    ctx.fillStyle = "#ffe53b";
    ctx.fillRect(150, 0, 8, 512);
    ctx.fillRect(354, 0, 8, 512);
  } else if (key === "laut") {
    ctx.fillStyle = "#1377b0"; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 48; i++) {
      ctx.fillStyle = pick(["rgba(32,162,214,0.38)", "rgba(10,88,145,0.34)", "rgba(72,202,228,0.30)"]);
      ctx.beginPath();
      ctx.ellipse(rand(0, 512), rand(0, 512), rand(35, 90), rand(14, 34), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.58)";
    ctx.lineWidth = 4;
    for (let y = 24; y < 512; y += 64) {
      ctx.beginPath();
      for (let x = 0; x <= 512; x += 32) {
        const wy = y + Math.sin((x / 512) * Math.PI * 4 + y) * 10;
        if (x === 0) ctx.moveTo(x, wy); else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(195,245,255,0.6)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      ctx.beginPath(); ctx.arc(rand(0, 512), rand(0, 512), rand(8, 22), 0.1, Math.PI - 0.1); ctx.stroke();
    }
  } else if (key === "gunung") {
    ctx.fillStyle = "#3f6a3e"; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = pick(["#4f7e44", "#2f5731", "#658d46"]);
      ctx.fillRect(rand(0, 512), rand(0, 512), rand(4, 14), rand(4, 14));
    }
    const tg = ctx.createLinearGradient(156, 0, 356, 0);
    tg.addColorStop(0, "#4f6838");
    tg.addColorStop(0.1, "#876342");
    tg.addColorStop(0.5, "#9c744f");
    tg.addColorStop(0.9, "#876342");
    tg.addColorStop(1, "#4f6838");
    ctx.fillStyle = tg; ctx.fillRect(156, 0, 200, 512);
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = pick(["#6c4d32", "#b38d68", "#7a7d75"]);
      ctx.beginPath(); ctx.arc(rand(170, 342), rand(0, 512), rand(2, 6), 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = pick(["#fff3b0", "#ffd6e0", "#ffffff"]);
      const fx = Math.random() < 0.5 ? rand(10, 150) : rand(362, 502);
      ctx.beginPath(); ctx.arc(fx, rand(0, 512), 2.8, 0, Math.PI * 2); ctx.fill();
    }
  } else if (key === "kota") {
    ctx.fillStyle = "#484e5c"; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#363b47"; ctx.lineWidth = 3;
    for (let y = 0; y < 512; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke(); }
    ctx.fillStyle = "#222630"; ctx.fillRect(156, 0, 200, 512);
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = Math.random() < 0.5 ? "#2d323f" : "#1a1e26";
      ctx.fillRect(rand(160, 352), rand(0, 512), 3, 3);
    }
    for (let y = 0; y < 512; y += 32) {
      ctx.fillStyle = (y / 32) % 2 === 0 ? "#d8dde6" : "#5e6472";
      ctx.fillRect(148, y, 10, 32);
      ctx.fillRect(354, y, 10, 32);
    }
    ctx.fillStyle = "#edf2f4";
    ctx.fillRect(166, 0, 6, 512);
    ctx.fillRect(340, 0, 6, 512);
    ctx.fillStyle = "#ffd166";
    for (let y = 16; y < 512; y += 64) ctx.fillRect(253, y, 6, 36);
  } else {
    ctx.fillStyle = "#c99f45"; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = pick(["#d8b45c", "#aa7e31", "#987c2d"]);
      ctx.fillRect(rand(0, 512), rand(0, 512), rand(4, 14), rand(3, 10));
    }
    const tg = ctx.createLinearGradient(156, 0, 356, 0);
    tg.addColorStop(0, "#b8843e");
    tg.addColorStop(0.12, "#b36b3c");
    tg.addColorStop(0.5, "#cc8650");
    tg.addColorStop(0.88, "#b36b3c");
    tg.addColorStop(1, "#b8843e");
    ctx.fillStyle = tg; ctx.fillRect(156, 0, 200, 512);
    for (let i = 0; i < 150; i++) {
      ctx.fillStyle = pick(["#91522b", "#e3a76f", "#a36c3e"]);
      ctx.beginPath(); ctx.arc(rand(170, 342), rand(0, 512), rand(1.5, 4.5), 0, Math.PI * 2); ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  tex.anisotropy = 4;
  return tex;
}

function makeBuildingTex() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = pick(["#1f2940", "#27314d", "#1c2233", "#2b2f45"]);
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 12; y < 248; y += 22) {
    for (let x = 10; x < 118; x += 22) {
      if (Math.random() < 0.72) {
        ctx.fillStyle = pick(["#ffe49b", "#ffd06b", "#9be7ff", "#ffffff", "#ffadc9"]);
        ctx.globalAlpha = rand(0.55, 1);
      } else {
        ctx.fillStyle = "#0e1320";
        ctx.globalAlpha = 0.85;
      }
      ctx.fillRect(x, y, 14, 14);
    }
  }
  ctx.globalAlpha = 1;
  return new THREE.CanvasTexture(c);
}

function makeHazardTex(c1, c2) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = c1; ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = c2;
  for (let i = -128; i < 384; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0); ctx.lineTo(i + 24, 0);
    ctx.lineTo(i - 40, 128); ctx.lineTo(i - 64, 128);
    ctx.closePath(); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function makeBarkTex(base, dark) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = dark; ctx.lineWidth = 4;
  for (let y = 8; y < 128; y += 12) {
    ctx.beginPath(); ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, y + rand(-4, 4));
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function makeArrowTex(hexColor) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 128, 256);
  ctx.strokeStyle = hexColor;
  ctx.lineWidth = 14;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const oy of [78, 148, 218]) {
    ctx.beginPath();
    ctx.moveTo(22, oy); ctx.lineTo(64, oy - 40); ctx.lineTo(106, oy);
    ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
}

// ---------- Tekstur & geometri global ----------
const shadowTex = makeRadialShadowTex();
const buildingTextures = [makeBuildingTex(), makeBuildingTex(), makeBuildingTex()];
const sharedBallGeo = new THREE.SphereGeometry(0.11, 6, 5);
const sharedStarGeo = new THREE.OctahedronGeometry(0.14, 0);
const sharedRingGeo = new THREE.RingGeometry(0.55, 0.85, 24);
const sharedShadowGeo = new THREE.PlaneGeometry(1, 1);

const hazardTexNeon = makeHazardTex("#00f0ff", "#5c0099");
const hazardTexKota = makeHazardTex("#ffd166", "#1d2029");
const hazardTexLaut = makeHazardTex("#ff7a18", "#fff7ed");
const barkTexGunung = makeBarkTex("#6e472b", "#452916");
const barkTexSabana = makeBarkTex("#8c5530", "#593218");

const arrowTexs = {
  neon: makeArrowTex("#7cff6b"),
  laut: makeArrowTex("#d9ffff"),
  gunung: makeArrowTex("#a8ff78"),
  kota: makeArrowTex("#4dff9a"),
  sabana: makeArrowTex("#fff3a0")
};

// ---------- 5 Dunia Lengkap ----------
const NEON_COLS = [0xff3df2, 0x00f6ff, 0xffe53b, 0x7cff6b, 0xff7b29, 0x9b5de5];
const THEMES = {
  neon: {
    name: "Dunia Neon", icon: "🌈",
    fog: 0x160535, density: 0.0082, outerCol: 0x12042b,
    sunCol: 0xdff6ff, sunInt: 1.05, hemiSky: 0x80d4ff, hemiGnd: 0x45096b, rimCol: 0xff3df2, rimInt: 1.1,
    moveStyle: "neon", fallType: "glitch", fallLabel: "Tersengat!",
    board: false, speedMult: 1.05, railCol: 0xff3df2,
    decos: ["neonArch", "neonPillar", "neonPillar", "neonOrbs", "neonCrystal"], decoRate: 0.44
  },
  laut: {
    name: "Laut Berombak", icon: "🏄",
    fog: 0x9ee0f5, density: 0.0068, outerCol: 0x1377b0,
    sunCol: 0xfff8e6, sunInt: 1.25, hemiSky: 0x8be0ff, hemiGnd: 0x126699, rimCol: 0xfff2a6, rimInt: 0.45,
    moveStyle: "surf", fallType: "splash", fallLabel: "Tercemplung!",
    board: true, speedMult: 0.96, railCol: null,
    decos: ["sailboat", "fishingBoat", "crashingWave", "dolphin", "buoy", "seagull"], decoRate: 0.55
  },
  gunung: {
    name: "Gunung Berkabut", icon: "⛰️",
    fog: 0xb7c9cc, density: 0.014, outerCol: 0x3f6a3e,
    sunCol: 0xf4f8fc, sunInt: 1.0, hemiSky: 0xd2e6eb, hemiGnd: 0x3b593c, rimCol: 0xc2d6db, rimInt: 0.4,
    moveStyle: "trail", fallType: "trip", fallLabel: "Tersandung!",
    board: false, speedMult: 0.98, railCol: null,
    decos: ["pineCluster", "pineCluster", "broadTree", "deerWalk", "foxWalk", "mossRock", "trailSign"], decoRate: 0.36
  },
  kota: {
    name: "Kota Malam", icon: "🌃",
    fog: 0x161f3b, density: 0.0082, outerCol: 0x262b38,
    sunCol: 0xdce8ff, sunInt: 0.85, hemiSky: 0x5c75b5, hemiGnd: 0x2a2433, rimCol: 0xffb347, rimInt: 0.85,
    moveStyle: "urban", fallType: "slip", fallLabel: "Terpeleset!",
    board: false, speedMult: 1.08, railCol: null,
    decos: ["skyscraper", "skyscraper", "streetLamp", "cityCar", "cityTree", "neonBillboard"], decoRate: 0.36
  },
  sabana: {
    name: "Sabana Senja", icon: "🌅",
    fog: 0xe89c5d, density: 0.0066, outerCol: 0xc99f45,
    sunCol: 0xffdd9c, sunInt: 1.25, hemiSky: 0xffad69, hemiGnd: 0x704220, rimCol: 0xff6b35, rimInt: 0.8,
    moveStyle: "safari", fallType: "tumble", fallLabel: "Terjungkal!",
    board: false, speedMult: 1.02, railCol: null,
    decos: ["acaciaTree", "acaciaTree", "giraffeWalk", "zebraWalk", "elephantWalk", "termiteMound", "savanaGrass", "sunsetBird"], decoRate: 0.44
  }
};
const THEME_KEYS = Object.keys(THEMES);

// ---------- Dekorasi Latar Kaya per Dunia ----------
function makeAnimalLegs(c, h, r, xF, xB, zW) {
  const m = mat(c, { r: 0.8 });
  const l1 = CY(r, r * 0.82, h, 0, -h / 2, 0, m, 6);
  const g1 = GR(l1); g1.position.set(xF, h, zW);
  const g2 = GR(l1.clone()); g2.position.set(xF, h, -zW);
  const g3 = GR(l1.clone()); g3.position.set(xB, h, zW);
  const g4 = GR(l1.clone()); g4.position.set(xB, h, -zW);
  return [g1, g2, g3, g4];
}

const DECO = {
  neonArch: () => {
    const col = pick(NEON_COLS), col2 = pick(NEON_COLS);
    const g = GR(
      mk(new THREE.TorusGeometry(9.2, 0.24, 10, 40, Math.PI), mat(col, { glow: true, ei: 1.4 }), 0, 0, 0),
      mk(new THREE.TorusGeometry(8.5, 0.11, 8, 36, Math.PI), mat(col2, { glow: true, ei: 1.6 }), 0, 0, 0)
    );
    g.userData.centered = true;
    return g;
  },
  neonPillar: () => {
    const c1 = pick(NEON_COLS), c2 = pick(NEON_COLS);
    return GR(
      BX(0.65, 6.8, 0.65, 0, 3.4, 0, mat(0x1f1940, { m: 0.6, r: 0.3 })),
      BX(0.76, 0.32, 0.76, 0, 2.0, 0, mat(c1, { glow: true, ei: 1.5 })),
      BX(0.76, 0.32, 0.76, 0, 4.0, 0, mat(c2, { glow: true, ei: 1.5 })),
      BX(2.2, 0.42, 0.28, 0, 6.6, 0, mat(c1, { glow: true, ei: 1.6 }))
    );
  },
  neonOrbs: () => {
    const g = GR(
      SP(0.65, 0, 3.2, 0, mat(pick(NEON_COLS), { glow: true, ei: 1.4 })),
      SP(0.42, 1.3, 5.1, 0.6, mat(pick(NEON_COLS), { glow: true, ei: 1.5 })),
      SP(0.32, -1.0, 6.2, -0.3, mat(pick(NEON_COLS), { glow: true, ei: 1.5 }))
    );
    g.userData.float = true;
    return g;
  },
  neonCrystal: () => {
    const col = pick(NEON_COLS);
    const g = GR(
      mk(new THREE.OctahedronGeometry(0.95, 0), mat(col, { glow: true, ei: 1.2, r: 0.1, m: 0.7 }), 0, 3.6, 0),
      mk(new THREE.TorusGeometry(1.4, 0.08, 8, 24), mat(pick(NEON_COLS), { glow: true, ei: 1.4 }), 0, 3.6, 0)
    );
    g.userData.spin = true;
    g.userData.float = true;
    return g;
  },

  sailboat: () => {
    const hull = mat(pick([0x9c522b, 0x264653, 0xd62828]), { r: 0.55 });
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0); sailShape.lineTo(0, 3.6); sailShape.lineTo(2.0, 0.35); sailShape.closePath();
    const sailGeo = new THREE.ShapeGeometry(sailShape);
    const sail = mk(sailGeo, mat(0xfffdf5, { ds: true, r: 0.6 }), 0.08, 1.35, 0);
    const jib = mk(sailGeo, mat(pick([0xffb703, 0xff595e, 0x4cc9f0]), { ds: true, r: 0.6 }), -0.05, 1.35, 0);
    jib.scale.set(-0.62, 0.78, 1);
    const g = GR(
      BX(3.6, 0.72, 1.4, 0, 0.38, 0, hull),
      BX(1.2, 0.42, 1.05, -0.8, 0.85, 0, mat(0xf4f1de)),
      CY(0.07, 0.09, 4.4, 0, 2.75, 0, mat(0x6b3a1f)),
      sail, jib,
      BX(0.7, 0.25, 0.04, -0.35, 4.9, 0, mat(0xff4d6d, { ds: true }))
    );
    g.rotation.y = Math.random() < 0.5 ? 0.35 : -0.35;
    g.userData.bob = true;
    return g;
  },
  fishingBoat: () => {
    const rod = CY(0.025, 0.04, 2.7, 1.65, 2.15, 0, mat(0x5a3821), 6);
    rod.rotation.z = -0.82;
    const boat = GR(
      BX(3.8, 0.72, 1.5, 0, 0.36, 0, mat(0x2a6f97, { r: 0.5 })),
      BX(3.9, 0.16, 1.58, 0, 0.72, 0, mat(0xf4a261)),
      BX(1.3, 1.1, 1.2, -0.95, 1.25, 0, mat(0xedf6f9)),
      BX(1.35, 0.18, 1.28, -0.95, 1.85, 0, mat(0xe76f51)),
      BX(0.46, 0.75, 0.34, 0.75, 1.08, 0, mat(0x1d3557)),
      SP(0.24, 0.75, 1.66, 0, mat(0xf1c27d)),
      CO(0.48, 0.22, 0.75, 1.92, 0, mat(0xe9c46a), 10),
      rod,
      CY(0.012, 0.012, 2.15, 2.65, 1.35, 0, mat(0xffffff), 4),
      SP(0.11, 2.65, 0.18, 0, mat(0xe63946))
    );
    boat.rotation.y = Math.random() < 0.5 ? 0.2 : Math.PI - 0.2;
    boat.userData.bob = true;
    return boat;
  },
  crashingWave: () => {
    const g = GR(
      mk(new THREE.TorusGeometry(1.5, 0.62, 8, 16, Math.PI * 0.9), mat(0x1fa2cf, { r: 0.25 }), 0, 0.15, 0),
      SP(0.58, -1.0, 0.95, 0.25, mat(0xf4fcff, { r: 0.4 })),
      SP(0.66, 0.0, 1.45, 0.35, mat(0xffffff, { r: 0.4 })),
      SP(0.52, 0.95, 0.92, 0.2, mat(0xf4fcff, { r: 0.4 }))
    );
    g.rotation.y = Math.random() * 0.6 - 0.3;
    g.userData.bob = true;
    return g;
  },
  dolphin: () => {
    const m = mat(0x4f7f9e, { r: 0.25, m: 0.2 });
    const body = SP(0.55, 0, 0, 0, m);
    body.scale.set(0.62, 0.72, 2.1);
    const g = GR(body, CO(0.18, 0.55, 0, 0.55, 0.1, m), BX(0.95, 0.08, 0.4, 0, -0.05, 1.1, m));
    g.userData.dolphin = true;
    g.userData.phase = Math.random() * Math.PI * 2;
    return g;
  },
  buoy: () => {
    const g = GR(
      CY(0.32, 0.5, 0.85, 0, 0.42, 0, mat(0xe63946)),
      CY(0.34, 0.38, 0.22, 0, 0.62, 0, mat(0xffffff)),
      SP(0.16, 0, 1.0, 0, mat(0xffd166, { glow: true, ei: 1.0 }))
    );
    g.userData.bob = true;
    return g;
  },
  seagull: () => {
    const wm = mat(0xffffff, { r: 0.5, ds: true });
    const wL = BX(1.1, 0.06, 0.32, -0.55, 0, 0, wm);
    const wR = BX(1.1, 0.06, 0.32, 0.55, 0, 0, wm);
    const g = GR(SP(0.18, 0, 0, 0, wm), wL, wR);
    g.userData.bird = true; g.userData.wL = wL; g.userData.wR = wR;
    g.userData.skyY = rand(7.5, 13.5); g.userData.phase = Math.random() * 6.28;
    return g;
  },

  pineCluster: () => {
    const makePine = (sc, ox, oz) => {
      const f = mat(pick([0x245534, 0x2f6840, 0x1e4a2d]), { r: 0.85 });
      const p = GR(
        CY(0.16, 0.25, 1.4, 0, 0.7, 0, mat(0x5c3a21)),
        CO(1.35, 2.2, 0, 2.2, 0, f),
        CO(1.05, 1.9, 0, 3.4, 0, f),
        CO(0.72, 1.6, 0, 4.45, 0, f)
      );
      p.scale.setScalar(sc); p.position.set(ox, 0, oz);
      return p;
    };
    return GR(makePine(rand(0.9, 1.35), 0, 0), makePine(rand(0.65, 1.0), rand(-1.8, 1.8), rand(-1.2, 1.2)));
  },
  broadTree: () => GR(
    CY(0.24, 0.36, 2.4, 0, 1.2, 0, mat(0x6c4829)),
    SP(1.5, 0, 3.0, 0, mat(pick([0x5a8c42, 0x6ea046, 0x89a845]), { r: 0.85 })),
    SP(1.05, 0.9, 2.6, 0.4, mat(0x4b7a38, { r: 0.85 })),
    SP(0.95, -0.8, 2.5, -0.3, mat(0x6c9c43, { r: 0.85 }))
  ),
  deerWalk: () => {
    const c = 0xa06a3b;
    const legs = makeAnimalLegs(0x6d4727, 0.92, 0.09, 0.5, -0.5, 0.18);
    const ant = mat(0xdcc3a1);
    const g = GR(
      BX(1.55, 0.65, 0.55, 0, 1.18, 0, mat(c)),
      SP(0.14, -0.85, 1.38, 0, mat(0xffffff)),
      BX(0.32, 0.68, 0.3, 0.72, 1.62, 0, mat(c)),
      BX(0.55, 0.35, 0.34, 0.95, 1.95, 0, mat(c)),
      CY(0.03, 0.04, 0.55, 0.88, 2.32, 0.14, ant, 5),
      CY(0.03, 0.04, 0.55, 0.88, 2.32, -0.14, ant, 5),
      ...legs
    );
    g.rotation.y = Math.random() < 0.5 ? Math.PI * 0.42 : -Math.PI * 0.42;
    g.userData.legs = legs; g.userData.walkSpeed = 5.5;
    return g;
  },
  foxWalk: () => {
    const legs = makeAnimalLegs(0x30221c, 0.45, 0.06, 0.32, -0.32, 0.12);
    const tail = BX(0.58, 0.18, 0.18, -0.68, 0.72, 0, mat(0xd96828));
    tail.rotation.z = 0.35;
    const g = GR(
      BX(0.95, 0.38, 0.34, 0, 0.62, 0, mat(0xd96828)),
      BX(0.36, 0.28, 0.28, 0.55, 0.82, 0, mat(0xd96828)),
      CO(0.09, 0.22, 0.52, 1.05, 0.1, mat(0x30221c)),
      CO(0.09, 0.22, 0.52, 1.05, -0.1, mat(0x30221c)),
      tail,
      ...legs
    );
    g.rotation.y = Math.random() < 0.5 ? 0.8 : -0.8;
    g.userData.legs = legs; g.userData.walkSpeed = 8;
    return g;
  },
  mossRock: () => GR(
    mk(new THREE.DodecahedronGeometry(rand(0.9, 1.5)), mat(0x7c8287, { r: 0.9 }), 0, 0.65, 0),
    SP(0.75, 0.2, 1.1, 0.1, mat(0x527a44, { r: 0.9 }))
  ),
  trailSign: () => GR(
    CY(0.11, 0.13, 2.5, 0, 1.25, 0, mat(0x6c4829)),
    BX(1.4, 0.42, 0.12, 0.2, 2.15, 0, mat(0x9c6e44)),
    BX(1.1, 0.36, 0.12, -0.15, 1.65, 0, mat(0xb08968))
  ),

  skyscraper: () => {
    const h = rand(9, 20), w = rand(3.5, 5.2), d = rand(3.5, 5.2);
    const bodyMat = new THREE.MeshStandardMaterial({ map: pick(buildingTextures), roughness: 0.38, metalness: 0.45, emissive: 0x333c55, emissiveIntensity: 0.3 });
    return GR(
      BX(w, h, d, 0, h / 2, 0, bodyMat),
      BX(w + 0.35, 0.5, d + 0.35, 0, h + 0.25, 0, mat(0x283044)),
      CY(0.06, 0.08, 3.0, 0, h + 1.8, 0, mat(0x7a8499)),
      SP(0.22, 0, h + 3.3, 0, mat(0xff3b3b, { glow: true, ei: 2.0 }))
    );
  },
  streetLamp: () => {
    const pole = mat(0x5c6473, { m: 0.7, r: 0.3 });
    return GR(
      CY(0.1, 0.14, 5.0, 0, 2.5, 0, pole),
      BX(1.6, 0.12, 0.12, 0.7, 4.95, 0, pole),
      SP(0.32, 1.4, 4.78, 0, mat(0xffe699, { glow: true, ei: 1.8 }))
    );
  },
  cityCar: () => {
    // Mobil melaju searah pemain (-Z) lebih lambat sehingga pemain menyalipnya: lampu merah (+Z) menghadap pemain, lampu depan kuning (-Z) ke depan
    const body = mat(pick([0xe63946, 0x2a9d8f, 0xf4a261, 0x457b9d, 0xfefae0]), { r: 0.28, m: 0.55 });
    const g = GR(
      BX(1.5, 0.65, 3.1, 0, 0.55, 0, body),
      BX(1.3, 0.55, 1.7, 0, 1.12, 0.1, mat(0x1f2836, { r: 0.15, m: 0.7 })),
      SP(0.15, -0.5, 0.58, 1.56, mat(0xff3333, { glow: true, ei: 2.2 })),
      SP(0.15, 0.5, 0.58, 1.56, mat(0xff3333, { glow: true, ei: 2.2 })),
      SP(0.16, -0.5, 0.58, -1.56, mat(0xfff1a8, { glow: true, ei: 2.0 })),
      SP(0.16, 0.5, 0.58, -1.56, mat(0xfff1a8, { glow: true, ei: 2.0 })),
      CY(0.32, 0.32, 0.22, -0.76, 0.32, 0.95, mat(0x111111)),
      CY(0.32, 0.32, 0.22, 0.76, 0.32, 0.95, mat(0x111111)),
      CY(0.32, 0.32, 0.22, -0.76, 0.32, -0.95, mat(0x111111)),
      CY(0.32, 0.32, 0.22, 0.76, 0.32, -0.95, mat(0x111111))
    );
    g.children.slice(6).forEach(w => { w.rotation.z = Math.PI / 2; });
    g.userData.carSpeed = -rand(2.5, 4.5);
    return g;
  },
  cityTree: () => GR(
    BX(1.6, 0.5, 1.6, 0, 0.25, 0, mat(0x6d7482)),
    CY(0.18, 0.24, 2.2, 0, 1.35, 0, mat(0x5c3d2e)),
    SP(1.1, 0, 3.0, 0, mat(0x3a6b48, { r: 0.8 }))
  ),
  neonBillboard: () => {
    const col = pick([0xff4d94, 0x00e5ff, 0xffd43b, 0x69db7c]);
    return GR(
      CY(0.16, 0.2, 4.5, 0, 2.25, 0, mat(0x3b4254)),
      BX(3.2, 1.7, 0.22, 0, 5.2, 0, mat(0x181c2e)),
      BX(2.8, 1.3, 0.26, 0, 5.2, 0, mat(col, { glow: true, ei: 1.3 }))
    );
  },

  acaciaTree: () => {
    const trunk = mat(0x5c3a21, { r: 0.9 });
    const leaf = mat(pick([0x5a732a, 0x6c8734, 0x4b6324]), { r: 0.9 });
    const b1 = CY(0.12, 0.2, 2.0, 0.75, 3.6, 0.1, trunk); b1.rotation.z = -0.6;
    const b2 = CY(0.12, 0.2, 1.8, -0.7, 3.5, -0.1, trunk); b2.rotation.z = 0.55;
    return GR(
      CY(0.24, 0.42, 4.2, 0, 2.1, 0, trunk),
      b1, b2,
      CY(2.7, 2.1, 0.58, 0, 4.3, 0, leaf, 12),
      CY(1.8, 1.2, 0.45, 0.9, 4.75, 0.2, leaf, 10)
    );
  },
  giraffeWalk: () => {
    const c = 0xe8b44c, spot = 0x8a5123;
    const legs = makeAnimalLegs(0xcf9b3a, 1.9, 0.12, 0.55, -0.55, 0.24);
    const neck = BX(0.34, 2.25, 0.34, 0.95, 3.6, 0, mat(c)); neck.rotation.z = -0.25;
    const g = GR(
      BX(1.7, 0.92, 0.65, 0, 2.25, 0, mat(c)),
      BX(0.38, 0.32, 0.68, -0.35, 2.35, 0, mat(spot)),
      BX(0.34, 0.3, 0.68, 0.35, 2.15, 0, mat(spot)),
      neck,
      BX(0.68, 0.38, 0.38, 1.38, 4.68, 0, mat(c)),
      CY(0.04, 0.04, 0.3, 1.24, 5.0, 0.1, mat(spot)),
      CY(0.04, 0.04, 0.3, 1.24, 5.0, -0.1, mat(spot)),
      ...legs
    );
    g.rotation.y = Math.random() < 0.5 ? Math.PI * 0.45 : -Math.PI * 0.45;
    g.userData.legs = legs; g.userData.walkSpeed = 4.2;
    return g;
  },
  zebraWalk: () => {
    const legs = makeAnimalLegs(0xeee8d5, 0.88, 0.09, 0.52, -0.52, 0.18);
    const g = GR(
      BX(1.5, 0.68, 0.54, 0, 1.2, 0, mat(0xf7f5eb)),
      BX(0.18, 0.7, 0.56, -0.32, 1.2, 0, mat(0x1f1f1f)),
      BX(0.18, 0.7, 0.56, 0.05, 1.2, 0, mat(0x1f1f1f)),
      BX(0.18, 0.7, 0.56, 0.42, 1.2, 0, mat(0x1f1f1f)),
      BX(0.38, 0.62, 0.34, 0.78, 1.65, 0, mat(0xf7f5eb)),
      BX(0.55, 0.35, 0.35, 1.02, 1.9, 0, mat(0x1f1f1f)),
      ...legs
    );
    g.rotation.y = Math.random() < 0.5 ? 1.1 : -1.1;
    g.userData.legs = legs; g.userData.walkSpeed = 6.2;
    return g;
  },
  elephantWalk: () => {
    const c = 0x7c7a78;
    const legs = makeAnimalLegs(c, 1.15, 0.25, 0.72, -0.72, 0.45);
    const tr = CY(0.16, 0.11, 1.25, 1.92, 1.5, 0, mat(c)); tr.rotation.z = 0.25;
    const g = GR(
      BX(2.35, 1.38, 1.35, 0, 1.75, 0, mat(c)),
      SP(0.68, 1.25, 2.05, 0, mat(c)),
      BX(0.14, 0.95, 0.72, 1.1, 2.15, 0.78, mat(0x6e6c6a)),
      BX(0.14, 0.95, 0.72, 1.1, 2.15, -0.78, mat(0x6e6c6a)),
      tr,
      ...legs
    );
    g.rotation.y = Math.random() < 0.5 ? Math.PI * 0.4 : -Math.PI * 0.4;
    g.userData.legs = legs; g.userData.walkSpeed = 3.0;
    return g;
  },
  termiteMound: () => GR(
    CO(1.1, 2.6, 0, 1.3, 0, mat(0xa85632, { r: 0.95 }), 9),
    CO(0.65, 1.8, 0.55, 0.9, 0.2, mat(0x914627, { r: 0.95 }), 8)
  ),
  savanaGrass: () => {
    const gm = mat(0xc7a338, { r: 0.9 });
    const g = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const b = CO(0.14, rand(0.9, 1.6), rand(-0.6, 0.6), 0.55, rand(-0.6, 0.6), gm, 5);
      b.rotation.z = rand(-0.22, 0.22);
      g.add(b);
    }
    return g;
  },
  sunsetBird: () => {
    const bm = mat(0x2a1418, { ds: true });
    const wL = BX(1.2, 0.05, 0.25, -0.6, 0, 0, bm);
    const wR = BX(1.2, 0.05, 0.25, 0.6, 0, 0, bm);
    const g = GR(SP(0.14, 0, 0, 0, bm), wL, wR);
    g.userData.bird = true; g.userData.wL = wL; g.userData.wR = wR;
    g.userData.skyY = rand(8.5, 15); g.userData.phase = Math.random() * 6.28;
    return g;
  }
};

// ---------- Setup Scene Three.js ----------
const renderer = new THREE.WebGLRenderer({ canvas: $("game"), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const cam3 = new THREE.PerspectiveCamera(56, 1, 0.1, 360);
const camBasePos = new THREE.Vector3(0, 4.1, 13.8);
cam3.position.copy(camBasePos);
cam3.lookAt(0, 1.35, -14);

const sun = new THREE.DirectionalLight(0xffffff, 1.15);
sun.position.set(8, 16, 10);
const hemi = new THREE.HemisphereLight(0xffffff, 0x333344, 0.6);
const rim = new THREE.DirectionalLight(0xff3df2, 0.8);
rim.position.set(-10, 7, -14);
scene.add(sun, hemi, rim);

const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(220, 32, 20),
  new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false })
);
scene.add(skyDome);

const sunDisc = new THREE.Mesh(
  new THREE.PlaneGeometry(46, 46),
  new THREE.MeshBasicMaterial({ transparent: true, fog: false, depthWrite: false })
);
sunDisc.position.set(0, 19, -155);
scene.add(sunDisc);

const horizonGroup = new THREE.Group();
scene.add(horizonGroup);

// Hamparan dasar luas sampai cakrawala agar tidak ada tepian kosong
const outerGround = new THREE.Mesh(
  new THREE.PlaneGeometry(340, 340),
  new THREE.MeshStandardMaterial({ color: 0x12042b, roughness: 0.88, metalness: 0.05 })
);
outerGround.rotation.x = -Math.PI / 2;
outerGround.position.set(0, -0.06, -90);
scene.add(outerGround);

// Lintasan tengah bertekstur presisi (36 * 200/512 = 14.06 unit -> pas dengan TRACK_HALF=6.8!)
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(36, TILE_LEN * 24),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.12 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.z = -120;
scene.add(ground);

const railGroup = new THREE.Group();
railGroup.add(
  BX(0.28, 0.35, 220, -TRACK_HALF - 0.35, 0.22, -95, mat(0xff3df2, { glow: true, ei: 1.5 })),
  BX(0.28, 0.35, 220, TRACK_HALF + 0.35, 0.22, -95, mat(0x00f6ff, { glow: true, ei: 1.5 }))
);
scene.add(railGroup);

let skyTex = null, sunDiscTex = null, groundTex = null;

function buildHorizon(key) {
  while (horizonGroup.children.length) disposeGroup(horizonGroup.children[0]);
  const N = 32;
  for (let i = 0; i < N; i++) {
    const ang = (i / N) * Math.PI * 2;
    const rad = 135;
    const x = Math.sin(ang) * rad;
    const z = Math.cos(ang) * rad;

    if (key === "neon") {
      const h = rand(18, 44);
      const geo = new THREE.ConeGeometry(rand(12, 22), h, 4);
      const peak = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x160538, fog: true }));
      peak.position.set(x, h / 2 - 2, z);
      peak.lookAt(0, peak.position.y, 0);
      const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: i % 2 === 0 ? 0xff3df2 : 0x00f6ff })
      );
      peak.add(edge);
      horizonGroup.add(peak);
    } else if (key === "laut") {
      if (i % 2 === 0) {
        const h = rand(7, 19), r = rand(12, 24);
        const isl = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), mat(pick([0x2d7a4f, 0x388557]), { r: 0.9 }));
        isl.position.set(x, h / 2 - 1, z);
        const sand = CY(r * 0.92, r * 1.12, 1.4, x, 0.3, z, mat(0xf3dfa2, { r: 0.95 }), 10);
        horizonGroup.add(isl, sand);
      }
    } else if (key === "gunung") {
      const h = rand(26, 56), r = rand(18, 30);
      const mtn = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mat(pick([0x5a6e75, 0x4f6369]), { r: 0.95 }));
      mtn.position.set(x, h / 2 - 3, z);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, h * 0.36, 6), mat(0xf2f7fa, { r: 0.9 }));
      cap.position.set(x, h * 0.82 - 3, z);
      horizonGroup.add(mtn, cap);
    } else if (key === "kota") {
      const h = rand(16, 48), w = rand(9, 16), d = rand(9, 16);
      const bm = new THREE.MeshStandardMaterial({ map: pick(buildingTextures), roughness: 0.5, emissive: 0x22293d, emissiveIntensity: 0.45 });
      const b = BX(w, h, d, x, h / 2 - 1, z, bm);
      b.lookAt(0, b.position.y, 0);
      horizonGroup.add(b);
    } else {
      const h = rand(8, 18), r = rand(16, 28);
      horizonGroup.add(CY(r * 0.65, r, h, x, h / 2 - 1, z, mat(pick([0x8f5130, 0x7d4528]), { r: 0.95 }), 7));
    }
  }
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  cam3.aspect = innerWidth / innerHeight;
  cam3.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ---------- State ----------
let mode = "menu"; // menu | calib | play | pause | end
let count = 2, themeKey = "neon", theme = THEMES.neon;
let patternIdx = 0, patternPos = 0;
const PATTERNS = [
  ["jump", "duck", "side", "jump", "side", "duck"],
  ["side", "side", "duck", "jump", "duck", "side", "jump"],
  ["duck", "jump", "jump", "side", "duck", "side", "jump", "duck"]
];
let detections = [], baselines = [], slotPose = [];
let players = [], scores = [], attempts = [];
let obstacles = [], decos = [], particles = [];
let spawnCd = 0, decoCd = 0, wakeCd = 0, shakeT = 0;
let elapsed = 0, timeLeft = GAME_SECONDS, speed = 9;
let calibT = 0, calibSamples = [], bigTimer = 0;
let lastCmd = 0, lastVid = -1, lastFrame = performance.now(), landmarker = null;

function laneGap() { return count <= 2 ? 2.5 : 2.15; }
function laneX(i) { return (i - (count - 1) / 2) * laneGap(); }

// ---------- Terapkan Tema ----------
function applyTheme(rebuildObs = false) {
  theme = THEMES[themeKey];
  scene.fog = new THREE.FogExp2(theme.fog, theme.density);

  sun.color.setHex(theme.sunCol);
  sun.intensity = theme.sunInt;
  hemi.color.setHex(theme.hemiSky);
  hemi.groundColor.setHex(theme.hemiGnd);
  rim.color.setHex(theme.rimCol);
  rim.intensity = theme.rimInt;

  if (skyTex) skyTex.dispose();
  skyTex = makeSkyTex(themeKey);
  skyDome.material.map = skyTex;
  skyDome.material.needsUpdate = true;

  if (sunDiscTex) sunDiscTex.dispose();
  sunDiscTex = makeSunDiscTex(themeKey);
  sunDisc.material.map = sunDiscTex;
  sunDisc.material.needsUpdate = true;
  sunDisc.position.set(themeKey === "laut" ? -28 : 0, themeKey === "sabana" ? 13 : themeKey === "neon" ? 15 : 22, -155);
  sunDisc.scale.setScalar(themeKey === "sabana" ? 1.35 : themeKey === "neon" ? 1.25 : 1.0);

  if (groundTex) groundTex.dispose();
  groundTex = makeGroundTex(themeKey);
  ground.material.map = groundTex;
  ground.material.roughness = themeKey === "laut" ? 0.25 : themeKey === "neon" ? 0.35 : 0.85;
  ground.material.metalness = themeKey === "neon" ? 0.45 : themeKey === "laut" ? 0.25 : 0.05;
  ground.material.needsUpdate = true;

  outerGround.material.color.setHex(theme.outerCol);
  outerGround.material.roughness = themeKey === "laut" ? 0.3 : 0.92;

  railGroup.visible = Boolean(theme.railCol);
  buildHorizon(themeKey);

  decos.forEach(d => disposeGroup(d.g));
  decos = [];
  for (let z = -105; z <= 8; z += 5.5) spawnDeco(z);

  players.forEach(p => {
    p.board.visible = theme.board;
    if (p.fallT > 0) p.fallKind = theme.fallType;
    p.shadow.visible = true;
  });

  if (rebuildObs && obstacles.length) {
    const keep = obstacles.map(o => ({ type: o.type, dir: o.dir, z: o.z, ok: o.ok, seen: o.seen, hit: o.hit, done: o.done }));
    obstacles.forEach(o => disposeGroup(o.g));
    obstacles = keep.map(o => {
      const g = buildObstacle(o.type, o.dir);
      g.position.z = o.z;
      scene.add(g);
      return { ...o, g };
    });
  }

  $("worldBadge").textContent = `${theme.icon} ${theme.name}`;
}

function spawnDeco(z) {
  const decoName = pick(theme.decos);
  const g = DECO[decoName]();
  const side = Math.random() < 0.5 ? -1 : 1;

  if (g.userData.centered) g.position.set(0, 0, z);
  else if (g.userData.bird) g.position.set(rand(-22, 22), g.userData.skyY, z);
  else if (decoName === "cityCar") g.position.set(side * rand(8.6, 11.2), 0, z);
  else if (decoName === "skyscraper") g.position.set(side * rand(15, 28), 0, z);
  else if (decoName === "streetLamp") {
    g.position.set(side * 7.6, 0, z);
    if (side > 0) g.rotation.y = Math.PI;
  } else if (decoName === "sailboat" || decoName === "fishingBoat") g.position.set(side * rand(10.5, 26), 0, z);
  else g.position.set(side * rand(8.0, 22), 0, z);

  scene.add(g);
  decos.push({ g, z, name: decoName });
}

// ---------- Rintangan Spesifik Tiap Dunia ----------
function makeContactShadow(w, d, x = 0, y = 0.025, op = 0.45) {
  const m = new THREE.Mesh(
    sharedShadowGeo,
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: op, depthWrite: false })
  );
  m.userData.sharedGeo = true;
  m.scale.set(w, d, 1);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, 0);
  return m;
}

function makeGuideArrow(gx) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 4.4),
    new THREE.MeshBasicMaterial({ map: arrowTexs[themeKey], transparent: true, opacity: 0.92, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(gx, 0.04, 1.4);
  return m;
}

function buildObstacle(type, dir) {
  const g = new THREE.Group();
  const gx = dir * 2.4;
  const gapW = 2.6;
  const lw1 = -TRACK_HALF, lw2 = gx - gapW / 2;
  const rw1 = gx + gapW / 2, rw2 = TRACK_HALF;

  if (themeKey === "neon") {
    const beamMatJump = mat(0x00f6ff, { glow: true, ei: 1.0, r: 0.2 });
    const beamMatDuck = mat(0xff3df2, { glow: true, ei: 1.0, r: 0.2 });
    const wallMat = new THREE.MeshStandardMaterial({ map: hazardTexNeon, roughness: 0.25, metalness: 0.5, emissive: 0x0088cc, emissiveIntensity: 0.35 });
    const pylonMat = mat(0x1f1940, { m: 0.75, r: 0.25 });
    const trim = mat(0xffe53b, { glow: true, ei: 1.4 });
    if (type === "jump") {
      g.add(
        BX(TRACK_HALF * 2 - 0.6, 0.42, 0.42, 0, 0.46, 0, beamMatJump),
        BX(0.65, 1.15, 0.9, -TRACK_HALF, 0.57, 0, pylonMat),
        BX(0.65, 1.15, 0.9, TRACK_HALF, 0.57, 0, pylonMat),
        SP(0.28, -TRACK_HALF, 1.25, 0, trim), SP(0.28, TRACK_HALF, 1.25, 0, trim),
        makeContactShadow(TRACK_HALF * 2 + 0.8, 1.5)
      );
    } else if (type === "duck") {
      const c1 = CO(0.28, 0.45, -3.2, 1.22, 0, trim); c1.rotation.z = Math.PI;
      const c2 = CO(0.28, 0.45, 0, 1.22, 0, trim); c2.rotation.z = Math.PI;
      const c3 = CO(0.28, 0.45, 3.2, 1.22, 0, trim); c3.rotation.z = Math.PI;
      g.add(
        BX(TRACK_HALF * 2, 0.52, 0.55, 0, 1.66, 0, beamMatDuck),
        BX(0.65, 2.35, 0.9, -TRACK_HALF, 1.17, 0, pylonMat),
        BX(0.65, 2.35, 0.9, TRACK_HALF, 1.17, 0, pylonMat),
        c1, c2, c3,
        makeContactShadow(TRACK_HALF * 2 + 0.8, 1.8)
      );
    } else {
      g.add(
        BX(lw2 - lw1, 2.6, 0.72, (lw1 + lw2) / 2, 1.3, 0, wallMat),
        BX(rw2 - rw1, 2.6, 0.72, (rw1 + rw2) / 2, 1.3, 0, wallMat),
        BX(0.32, 2.8, 0.92, lw2, 1.4, 0, mat(0x7cff6b, { glow: true, ei: 1.4 })),
        BX(0.32, 2.8, 0.92, rw1, 1.4, 0, mat(0x7cff6b, { glow: true, ei: 1.4 })),
        makeContactShadow(lw2 - lw1 + 0.6, 1.6, (lw1 + lw2) / 2),
        makeContactShadow(rw2 - rw1 + 0.6, 1.6, (rw1 + rw2) / 2),
        makeGuideArrow(gx)
      );
    }
  } else if (themeKey === "laut") {
    const buoyMat = new THREE.MeshStandardMaterial({ map: hazardTexLaut, roughness: 0.45 });
    const woodMat = mat(0x8d5524, { r: 0.85 });
    const foamMat = mat(0xf4fcff, { r: 0.4 });
    const reefMat = mat(0x526b73, { r: 0.9 });
    if (type === "jump") {
      const log = CY(0.28, 0.28, TRACK_HALF * 2 - 0.6, 0, 0.36, 0, buoyMat, 12);
      log.rotation.z = Math.PI / 2;
      g.add(log, makeContactShadow(TRACK_HALF * 2, 1.4, 0, 0.02, 0.3));
      const xs = [-5.8, -2.9, 0, 2.9, 5.8];
      xs.forEach((x, idx) => {
        g.add(SP(0.38, x, 0.36, 0, mat(idx % 2 === 0 ? 0xff7a18 : 0xffffff)));
        g.add(SP(0.22, x + 0.55, 0.08, 0.35, foamMat));
      });
    } else if (type === "duck") {
      const beam = CY(0.24, 0.24, TRACK_HALF * 2 + 0.2, 0, 1.68, 0, woodMat, 10);
      beam.rotation.z = Math.PI / 2;
      g.add(
        beam,
        CY(0.34, 0.4, 2.6, -TRACK_HALF, 1.3, 0, woodMat),
        CY(0.34, 0.4, 2.6, TRACK_HALF, 1.3, 0, woodMat),
        BX(TRACK_HALF * 2 - 0.4, 0.14, 0.56, 0, 1.45, 0, mat(0xff7a18))
      );
      for (let x = -4.5; x <= 4.5; x += 3) {
        g.add(BX(0.38, 0.34, 0.08, x, 1.34, 0.28, mat(0xe63946, { ds: true })));
      }
    } else {
      g.add(
        BX(lw2 - lw1, 2.4, 1.1, (lw1 + lw2) / 2, 1.2, 0, reefMat),
        BX(rw2 - rw1, 2.4, 1.1, (rw1 + rw2) / 2, 1.2, 0, reefMat),
        CY(0.3, 0.36, 2.9, lw2, 1.45, 0, woodMat),
        CY(0.3, 0.36, 2.9, rw1, 1.45, 0, woodMat),
        SP(0.55, lw2, 2.95, 0, mat(0xff7a18)),
        SP(0.55, rw1, 2.95, 0, mat(0xff7a18)),
        SP(0.7, (lw1 + lw2) / 2, 2.4, 0, foamMat),
        SP(0.7, (rw1 + rw2) / 2, 2.4, 0, foamMat),
        makeGuideArrow(gx)
      );
    }
  } else if (themeKey === "gunung") {
    const barkMat = new THREE.MeshStandardMaterial({ map: barkTexGunung, roughness: 0.92 });
    const stoneMat = mat(0x6e757a, { r: 0.9 });
    const mossMat = mat(0x4f7d3e, { r: 0.9 });
    if (type === "jump") {
      const log = CY(0.33, 0.36, TRACK_HALF * 2 - 0.5, 0, 0.36, 0, barkMat, 12);
      log.rotation.z = Math.PI / 2;
      g.add(
        log,
        mk(new THREE.DodecahedronGeometry(0.6), stoneMat, -TRACK_HALF, 0.45, 0),
        mk(new THREE.DodecahedronGeometry(0.6), stoneMat, TRACK_HALF, 0.45, 0),
        SP(0.28, -2.5, 0.68, 0.1, mossMat), SP(0.32, 2.2, 0.68, -0.1, mossMat),
        CY(0.06, 0.08, 0.2, 0.3, 0.72, 0, mat(0xf4efe6)),
        CO(0.22, 0.16, 0.3, 0.86, 0, mat(0xd62828)),
        makeContactShadow(TRACK_HALF * 2 + 0.6, 1.5)
      );
    } else if (type === "duck") {
      const log = CY(0.3, 0.32, TRACK_HALF * 2 + 0.4, 0, 1.72, 0, barkMat, 10);
      log.rotation.z = Math.PI / 2;
      g.add(
        log,
        BX(0.95, 2.65, 1.0, -TRACK_HALF, 1.32, 0, stoneMat),
        BX(0.95, 2.65, 1.0, TRACK_HALF, 1.32, 0, stoneMat),
        SP(0.55, -3.4, 1.92, 0.15, mossMat), SP(0.6, 0.8, 1.92, 0.1, mossMat), SP(0.55, 4.1, 1.92, 0.1, mossMat),
        makeContactShadow(TRACK_HALF * 2 + 0.8, 1.7)
      );
      for (let x = -4; x <= 4; x += 2.6) g.add(BX(0.12, 0.42, 0.12, x, 1.36, 0.28, mossMat));
    } else {
      g.add(
        BX(lw2 - lw1, 2.55, 1.15, (lw1 + lw2) / 2, 1.27, 0, stoneMat),
        BX(rw2 - rw1, 2.55, 1.15, (rw1 + rw2) / 2, 1.27, 0, stoneMat),
        SP(0.85, (lw1 + lw2) / 2, 2.55, 0, mossMat),
        SP(0.85, (rw1 + rw2) / 2, 2.55, 0, mossMat),
        CY(0.28, 0.36, 2.9, lw2, 1.45, 0, barkMat),
        CY(0.28, 0.36, 2.9, rw1, 1.45, 0, barkMat),
        makeContactShadow(lw2 - lw1 + 0.6, 1.6, (lw1 + lw2) / 2),
        makeContactShadow(rw2 - rw1 + 0.6, 1.6, (rw1 + rw2) / 2),
        makeGuideArrow(gx)
      );
    }
  } else if (themeKey === "kota") {
    const hazMat = new THREE.MeshStandardMaterial({ map: hazardTexKota, roughness: 0.4, metalness: 0.35 });
    const steelMat = mat(0x3a4152, { m: 0.72, r: 0.32 });
    const beacon = mat(0xffa600, { glow: true, ei: 1.9 });
    if (type === "jump") {
      g.add(
        BX(TRACK_HALF * 2 - 0.6, 0.56, 0.55, 0, 0.46, 0, hazMat),
        BX(0.6, 0.9, 1.0, -TRACK_HALF, 0.45, 0, steelMat),
        BX(0.6, 0.9, 1.0, TRACK_HALF, 0.45, 0, steelMat),
        SP(0.22, -TRACK_HALF, 1.05, 0, beacon),
        SP(0.22, 0, 0.88, 0, beacon),
        SP(0.22, TRACK_HALF, 1.05, 0, beacon),
        makeContactShadow(TRACK_HALF * 2 + 0.8, 1.5)
      );
    } else if (type === "duck") {
      g.add(
        BX(TRACK_HALF * 2 + 0.3, 0.62, 0.65, 0, 1.72, 0, hazMat),
        BX(0.55, 2.75, 0.85, -TRACK_HALF, 1.37, 0, steelMat),
        BX(0.55, 2.75, 0.85, TRACK_HALF, 1.37, 0, steelMat),
        SP(0.2, -3.5, 1.34, 0.32, beacon), SP(0.2, 3.5, 1.34, 0.32, beacon),
        makeContactShadow(TRACK_HALF * 2 + 0.8, 1.8)
      );
    } else {
      g.add(
        BX(lw2 - lw1, 2.6, 1.05, (lw1 + lw2) / 2, 1.3, 0, mat(0x415a77, { m: 0.4, r: 0.45 })),
        BX(rw2 - rw1, 2.6, 1.05, (rw1 + rw2) / 2, 1.3, 0, mat(0xc13b2b, { m: 0.3, r: 0.5 })),
        BX(lw2 - lw1 + 0.05, 0.38, 1.1, (lw1 + lw2) / 2, 0.35, 0, hazMat),
        BX(rw2 - rw1 + 0.05, 0.38, 1.1, (rw1 + rw2) / 2, 0.35, 0, hazMat),
        CO(0.32, 0.82, lw2 - 0.15, 0.41, 0.82, mat(0xff6b00)),
        CO(0.32, 0.82, rw1 + 0.15, 0.41, 0.82, mat(0xff6b00)),
        makeContactShadow(lw2 - lw1 + 0.6, 1.7, (lw1 + lw2) / 2),
        makeContactShadow(rw2 - rw1 + 0.6, 1.7, (rw1 + rw2) / 2),
        makeGuideArrow(gx)
      );
    }
  } else {
    const barkMat = new THREE.MeshStandardMaterial({ map: barkTexSabana, roughness: 0.92 });
    const clayMat = mat(0xa85632, { r: 0.94 });
    const leafMat = mat(0x5a732a, { r: 0.9 });
    const ropeMat = mat(0xe3c28d, { r: 0.9 });
    if (type === "jump") {
      const log = CY(0.3, 0.33, TRACK_HALF * 2 - 0.5, 0, 0.4, 0, barkMat, 10);
      log.rotation.z = Math.PI / 2;
      g.add(log, makeContactShadow(TRACK_HALF * 2 + 0.6, 1.5));
      for (const x of [-5.8, -2, 2, 5.8]) {
        g.add(CY(0.14, 0.18, 0.95, x, 0.47, 0.25, barkMat));
        g.add(BX(0.38, 0.38, 0.38, x, 0.42, 0, ropeMat));
      }
    } else if (type === "duck") {
      const beam = CY(0.28, 0.3, TRACK_HALF * 2 + 0.3, 0, 1.7, 0, barkMat, 10);
      beam.rotation.z = Math.PI / 2;
      g.add(
        beam,
        CY(0.34, 0.42, 2.7, -TRACK_HALF, 1.35, 0, barkMat),
        CY(0.34, 0.42, 2.7, TRACK_HALF, 1.35, 0, barkMat),
        CY(1.5, 1.1, 0.42, -3.5, 2.08, 0, leafMat, 9),
        CY(1.5, 1.1, 0.42, 3.5, 2.08, 0, leafMat, 9),
        makeContactShadow(TRACK_HALF * 2 + 0.8, 1.8)
      );
    } else {
      g.add(
        BX(lw2 - lw1, 2.6, 1.15, (lw1 + lw2) / 2, 1.3, 0, clayMat),
        BX(rw2 - rw1, 2.6, 1.15, (rw1 + rw2) / 2, 1.3, 0, clayMat),
        CO(0.95, 1.2, (lw1 + lw2) / 2, 3.1, 0, clayMat, 8),
        CO(0.95, 1.2, (rw1 + rw2) / 2, 3.1, 0, clayMat, 8),
        CY(0.24, 0.32, 2.8, lw2, 1.4, 0, barkMat),
        CY(0.24, 0.32, 2.8, rw1, 1.4, 0, barkMat),
        makeContactShadow(lw2 - lw1 + 0.6, 1.7, (lw1 + lw2) / 2),
        makeContactShadow(rw2 - rw1 + 0.6, 1.7, (rw1 + rw2) / 2),
        makeGuideArrow(gx)
      );
    }
  }
  return g;
}

function spawnObstacle() {
  const pat = PATTERNS[patternIdx];
  const type = pat[patternPos % pat.length];
  patternPos++;
  const dir = Math.random() < 0.5 ? -1 : 1;
  const g = buildObstacle(type, dir);
  g.position.z = -78;
  scene.add(g);
  obstacles.push({ g, type, dir, z: -78, ok: new Set(), seen: new Set(), hit: new Set(), done: false });
}

// ---------- Sistem Partikel ----------
function removeParticle(p) {
  scene.remove(p.m);
  p.m.material.dispose();
}

function spawnParticle(pos, vel, colorHex, life, size = 1, grav = 14, kind = "ball") {
  if (particles.length > 140) removeParticle(particles.shift());
  const geo = kind === "ring" ? sharedRingGeo : kind === "star" ? sharedStarGeo : sharedBallGeo;
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: kind === "ring" ? 0.9 : 0.95, side: THREE.DoubleSide, depthWrite: false })
  );
  m.userData.sharedGeo = true;
  m.position.copy(pos);
  if (kind === "ring") m.rotation.x = -Math.PI / 2;
  m.scale.setScalar(size);
  scene.add(m);
  particles.push({ m, vel, life, maxLife: life, grav, kind, baseSize: size });
}

function spawnWake(x, z, style) {
  if (style === "surf") {
    spawnParticle(
      new THREE.Vector3(x + rand(-0.35, 0.35), 0.12, z + 0.95),
      new THREE.Vector3(rand(-1.8, 1.8), rand(0.9, 2.2), speed * 0.3),
      Math.random() < 0.6 ? 0xffffff : 0x90e0ef,
      0.42, rand(0.7, 1.25), 7
    );
  } else if (style === "neon") {
    spawnParticle(
      new THREE.Vector3(x + rand(-0.25, 0.25), 0.12, z + 0.35),
      new THREE.Vector3(rand(-0.5, 0.5), rand(0.3, 1.1), speed * 0.25),
      pick(NEON_COLS),
      0.32, rand(0.55, 0.9), 1.5
    );
  } else if (style === "safari" || style === "trail") {
    spawnParticle(
      new THREE.Vector3(x + rand(-0.28, 0.28), 0.1, z + 0.3),
      new THREE.Vector3(rand(-0.8, 0.8), rand(0.4, 1.2), speed * 0.2),
      style === "safari" ? 0xd9a05b : 0x9b7a57,
      0.45, rand(0.8, 1.5), 1.5
    );
  }
}

function spawnFallBurst(x, z, fallKind) {
  const base = new THREE.Vector3(x, 0.4, z);
  if (fallKind === "splash") {
    spawnParticle(new THREE.Vector3(x, 0.05, z), new THREE.Vector3(0, 0, 0), 0xffffff, 0.75, 0.8, 0, "ring");
    spawnParticle(new THREE.Vector3(x, 0.06, z), new THREE.Vector3(0, 0, 0), 0xa8e8ff, 0.95, 1.1, 0, "ring");
    for (let i = 0; i < 24; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1.6, 4.8);
      spawnParticle(
        new THREE.Vector3(x + Math.cos(a) * 0.3, 0.15, z + Math.sin(a) * 0.3),
        new THREE.Vector3(Math.cos(a) * sp, rand(3.5, 7.2), Math.sin(a) * sp),
        i % 3 === 0 ? 0x62d2ff : 0xffffff,
        rand(0.5, 0.85), rand(0.9, 1.8), 14
      );
    }
  } else if (fallKind === "glitch") {
    spawnParticle(new THREE.Vector3(x, 0.08, z), new THREE.Vector3(0, 0, 0), 0x00f6ff, 0.55, 0.9, 0, "ring");
    for (let i = 0; i < 22; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(2, 6);
      spawnParticle(base.clone(), new THREE.Vector3(Math.cos(a) * sp, rand(1.5, 5.5), Math.sin(a) * sp), pick(NEON_COLS), rand(0.35, 0.68), rand(0.7, 1.3), 6, "star");
    }
  } else if (fallKind === "trip") {
    for (let i = 0; i < 18; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1.2, 3.8);
      spawnParticle(base.clone(), new THREE.Vector3(Math.cos(a) * sp, rand(1.2, 4.0), Math.sin(a) * sp), pick([0x7c5a38, 0x5c8c42, 0xb59b6d]), rand(0.45, 0.75), rand(0.8, 1.6), 9);
    }
  } else if (fallKind === "slip") {
    for (let i = 0; i < 18; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1.5, 4.2);
      spawnParticle(base.clone(), new THREE.Vector3(Math.cos(a) * sp, rand(1.5, 4.4), Math.sin(a) * sp), pick([0xffd166, 0x9aa2b0, 0xffffff]), rand(0.4, 0.7), rand(0.7, 1.4), 10, i % 3 === 0 ? "star" : "ball");
    }
  } else {
    for (let i = 0; i < 22; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1.4, 4.4);
      spawnParticle(new THREE.Vector3(x, 0.25, z), new THREE.Vector3(Math.cos(a) * sp, rand(1.0, 3.6), Math.sin(a) * sp), pick([0xd99b52, 0xe8b976, 0xa86432]), rand(0.55, 0.9), rand(1.3, 2.3), 3.5);
    }
  }
}

function spawnCelebrate(x, z) {
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    spawnParticle(
      new THREE.Vector3(x, 1.9, z),
      new THREE.Vector3(Math.cos(a) * 2.2, rand(2.5, 4.5), Math.sin(a) * 2.2),
      pick([0xffd43b, 0xffffff, 0x69db7c, 0x4dabf7]),
      0.55, rand(0.8, 1.25), 5, "star"
    );
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      removeParticle(p);
      particles.splice(i, 1);
      continue;
    }
    const r = p.life / p.maxLife;
    if (p.kind === "ring") {
      p.m.scale.setScalar(p.baseSize + (1 - r) * 3.8);
      p.m.material.opacity = r * 0.85;
    } else {
      p.vel.y -= p.grav * dt;
      p.m.position.addScaledVector(p.vel, dt);
      if (p.m.position.y < 0.05) p.m.position.y = 0.05;
      if (p.kind === "star") p.m.rotation.y += dt * 7;
      p.m.scale.setScalar(p.baseSize * (0.35 + r * 0.65));
      p.m.material.opacity = r;
    }
  }
}

// ---------- Pembuatan Karakter Berartikulasi Penuh ----------
function makeSurfboard(stripeHex) {
  const sh = new THREE.Shape();
  sh.moveTo(0, 1.05);
  sh.quadraticCurveTo(0.46, 0.55, 0.44, -0.35);
  sh.quadraticCurveTo(0.38, -0.95, 0, -1.05);
  sh.quadraticCurveTo(-0.38, -0.95, -0.44, -0.35);
  sh.quadraticCurveTo(-0.46, 0.55, 0, 1.05);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.09, 0);
  return GR(
    mk(geo, mat(0xfffdf7, { r: 0.25 })),
    BX(0.18, 0.02, 1.85, 0, 0.115, 0, mat(stripeHex, { r: 0.25 })),
    BX(0.06, 0.2, 0.34, 0, -0.04, 0.72, mat(stripeHex))
  );
}

function makePlayer(hex) {
  const skin = mat(0xf1c27d, { r: 0.55 });
  const shirt = mat(hex, { r: 0.5 });
  const pants = mat(0x2a2e52, { r: 0.68 });
  const shoeM = mat(0xffffff, { r: 0.45 });
  const hairM = mat(0x2b1d14, { r: 0.85 });

  const torso = GR(
    BX(0.66, 0.62, 0.36, 0, 0.31, 0, shirt),
    BX(0.42, 0.34, 0.14, 0, 0.35, 0.2, mat(0xffffff, { r: 0.5 })),
    BX(0.32, 0.18, 0.04, 0, 0.38, 0.28, mat(hex))
  );

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.305, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairM
  );
  hairCap.position.set(0, 0.26, 0.01);
  const headPivot = GR(
    SP(0.29, 0, 0.24, 0, skin, 16),
    hairCap,
    BX(0.60, 0.08, 0.56, 0, 0.30, 0, shirt),
    SP(0.075, -0.29, 0.23, 0, skin),
    SP(0.075, 0.29, 0.23, 0, skin),
    SP(0.04, -0.1, 0.27, -0.25, mat(0x1f1f1f)),
    SP(0.04, 0.1, 0.27, -0.25, mat(0x1f1f1f))
  );
  headPivot.position.set(0, 0.64, 0);
  torso.add(headPivot);

  const makeArm = (side) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.44, 0.56, 0);
    arm.add(SP(0.115, 0, 0, 0, shirt), CY(0.095, 0.085, 0.30, 0, -0.15, 0, shirt));
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.30, 0);
    elbow.add(SP(0.085, 0, 0, 0, skin), CY(0.08, 0.07, 0.27, 0, -0.135, 0, skin), SP(0.095, 0, -0.29, 0, skin));
    arm.add(elbow);
    torso.add(arm);
    return { arm, elbow };
  };
  const { arm: armL, elbow: elbowL } = makeArm(-1);
  const { arm: armR, elbow: elbowR } = makeArm(1);

  const makeLeg = (side) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.18, 0, 0);
    leg.add(CY(0.115, 0.1, 0.36, 0, -0.18, 0, pants));
    const knee = new THREE.Group();
    knee.position.set(0, -0.36, 0);
    knee.add(
      SP(0.095, 0, 0, 0, pants),
      CY(0.095, 0.082, 0.34, 0, -0.17, 0, pants),
      BX(0.2, 0.12, 0.34, 0, -0.36, -0.07, shoeM),
      BX(0.21, 0.04, 0.35, 0, -0.41, -0.07, shirt)
    );
    leg.add(knee);
    return { leg, knee };
  };
  const { leg: legL, knee: kneeL } = makeLeg(-1);
  const { leg: legR, knee: kneeR } = makeLeg(1);

  const dizzy = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const st = new THREE.Mesh(sharedStarGeo, mat(i % 2 === 0 ? 0xffd43b : 0xffffff, { glow: true, ei: 1.5 }));
    st.userData.sharedGeo = true;
    st.position.set(Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48);
    dizzy.add(st);
  }
  dizzy.position.set(0, 1.38, 0);
  dizzy.visible = false;
  torso.add(dizzy);

  const bodyPivot = GR(torso, legL, legR);
  bodyPivot.position.set(0, 0.78, 0);

  const board = makeSurfboard(hex);
  board.visible = theme.board;

  const shadow = makeContactShadow(1.35, 1.35, 0, 0.025, 0.48);
  const g = GR(bodyPivot, board, shadow);

  return {
    g, bodyPivot, torso, headPivot, armL, elbowL, armR, elbowR, legL, kneeL, legR, kneeR,
    board, shadow, dizzy,
    fallT: 0, fallDur: 1.15, fallKind: theme.fallType, splashFired: false
  };
}

function buildPlayers() {
  players.forEach(p => disposeGroup(p.g));
  players = []; scores = []; attempts = []; slotPose = [];
  for (let s = 0; s < count; s++) {
    const p = makePlayer(HEX[s]);
    p.g.position.set(laneX(s), 0, 6);
    scene.add(p.g);
    players.push(p);
    scores.push(0);
    attempts.push(0);
  }
}

function triggerFall(s) {
  const P = players[s];
  if (!P || P.fallT > 0.25) return;
  P.fallKind = theme.fallType;
  P.fallDur = theme.fallType === "splash" ? 1.35 : 1.15;
  P.fallT = P.fallDur;
  P.splashFired = false;
  shakeT = Math.max(shakeT, 0.22);
  SFX.fall(P.fallKind);
  if (P.fallKind !== "splash") spawnFallBurst(P.g.position.x, P.g.position.z, P.fallKind);
}

// ---------- Animasi Karakter: Gaya Lari Tema + Pose Tubuh Asli + Animasi Jatuh ----------
function animatePlayer(s, dt) {
  const P = players[s];
  const q = mode === "play" ? slotPose[s] : null;
  const act = q ? q.act : "stand";
  const k = Math.min(1, dt * 13);

  const tx = laneX(s) + (act === "right" ? 1.15 : act === "left" ? -1.15 : 0);
  P.g.position.x = lerp(P.g.position.x, tx, Math.min(1, dt * 10));

  if (P.fallT > 0) {
    P.fallT = Math.max(0, P.fallT - dt);
    const pr = 1 - P.fallT / P.fallDur;
    P.dizzy.rotation.y += dt * 7;

    if (P.fallKind === "splash") {
      P.dizzy.visible = false;
      if (pr < 0.25) {
        const t = pr / 0.25;
        P.bodyPivot.position.y = 0.86 + Math.sin(t * Math.PI) * 0.55 - t * 0.4;
        P.bodyPivot.rotation.set(t * 0.9, 0, t * 1.1);
        P.board.rotation.set(-0.3 * t, t * 0.5, 0.7 * t);
      } else if (pr < 0.62) {
        if (!P.splashFired) {
          P.splashFired = true;
          spawnFallBurst(P.g.position.x, P.g.position.z, "splash");
        }
        const t = (pr - 0.25) / 0.37;
        P.bodyPivot.position.y = -1.35 + Math.sin(t * Math.PI) * -0.15;
        P.bodyPivot.rotation.set(0.5, t * 1.5, 0.4);
        P.board.rotation.set(-0.15, 0.4, 0.55 * (1 - t));
        P.shadow.visible = false;
      } else {
        const t = (pr - 0.62) / 0.38;
        P.bodyPivot.position.y = lerp(-1.2, 0.86, t);
        P.bodyPivot.rotation.set(lerp(0.4, 0, t), 0, lerp(0.3, 0, t));
        P.board.rotation.set(0, lerp(0.4, 0, t), 0);
        P.shadow.visible = t > 0.5;
      }
      P.armL.rotation.z = lerp(P.armL.rotation.z, -2.4, k);
      P.armR.rotation.z = lerp(P.armR.rotation.z, 2.4, k);
    } else if (P.fallKind === "glitch") {
      P.dizzy.visible = true;
      P.bodyPivot.position.y = 0.78 + Math.sin(pr * Math.PI) * 1.25;
      P.bodyPivot.rotation.set(Math.sin(pr * Math.PI) * 0.8, pr * Math.PI * 4, Math.sin(pr * Math.PI * 2) * 0.45);
      P.armL.rotation.z = -2.2; P.armR.rotation.z = 2.2;
      P.g.visible = Math.floor(P.fallT * 24) % 2 === 0 || pr > 0.75;
    } else if (P.fallKind === "trip") {
      P.dizzy.visible = true;
      const amt = pr < 0.18 ? pr / 0.18 : pr < 0.7 ? 1 : (1 - pr) / 0.3;
      P.bodyPivot.position.y = lerp(0.78, 0.25, amt);
      P.bodyPivot.rotation.set(amt * 1.48, 0, 0);
      P.armL.rotation.z = lerp(P.armL.rotation.z, -2.0 * amt, k);
      P.armR.rotation.z = lerp(P.armR.rotation.z, 2.0 * amt, k);
    } else if (P.fallKind === "slip") {
      P.dizzy.visible = true;
      const amt = pr < 0.18 ? pr / 0.18 : pr < 0.7 ? 1 : (1 - pr) / 0.3;
      P.bodyPivot.position.y = lerp(0.78, 0.30, amt);
      P.bodyPivot.rotation.set(-amt * 1.42, 0, Math.sin(pr * 8) * 0.08);
      P.legL.rotation.x = amt * 0.8; P.legR.rotation.x = amt * 0.8;
      P.armL.rotation.z = -1.8 * amt; P.armR.rotation.z = 1.8 * amt;
    } else {
      P.dizzy.visible = true;
      const amt = pr < 0.22 ? pr / 0.22 : pr < 0.72 ? 1 : (1 - pr) / 0.28;
      const rollAng = pr < 0.72 ? (pr / 0.72) * Math.PI * 2 : Math.PI * 2;
      P.bodyPivot.position.y = lerp(0.78, 0.32, amt);
      P.bodyPivot.rotation.set(amt * 0.9, 0, rollAng);
      P.armL.rotation.z = -2.1 * amt; P.armR.rotation.z = 2.1 * amt;
    }

    if (P.fallT === 0) {
      P.g.visible = true;
      P.dizzy.visible = false;
      P.shadow.visible = true;
      P.bodyPivot.rotation.set(0, 0, 0);
      P.board.rotation.set(0, 0, 0);
    }
    return;
  }

  P.g.visible = true;
  P.dizzy.visible = false;
  P.shadow.visible = true;
  const boardLift = theme.board ? 0.11 : 0;
  const style = theme.moveStyle;

  const jumpY = act === "jump" ? 1.15 : 0;
  const isDuck = act === "duck";
  const swaySpeed = style === "urban" ? 12 : style === "neon" ? 11 : style === "safari" ? 10 : 9;
  const sw = Math.sin(elapsed * swaySpeed + s * 1.4);
  const runBounce = (style !== "surf" && act !== "jump" && !isDuck) ? Math.abs(sw) * 0.08 : 0;
  const surfBob = style === "surf" ? Math.sin(elapsed * 3.1 + s) * 0.07 : 0;

  P.g.position.y = lerp(P.g.position.y, jumpY + surfBob, Math.min(1, dt * 14));
  const hipTarget = (isDuck ? 0.44 : 0.78) + boardLift + runBounce;
  P.bodyPivot.position.y = lerp(P.bodyPivot.position.y, hipTarget, k);

  P.shadow.position.y = 0.025 - P.g.position.y;
  const shScale = clamp(1.35 - P.g.position.y * 0.35, 0.55, 1.35);
  P.shadow.scale.set(shScale, shScale, 1);

  const leanZ = q ? clamp(-q.torsoLean * 1.6, -0.35, 0.35) : (act === "right" ? -0.18 : act === "left" ? 0.18 : 0);
  const fwdLean = isDuck ? 0.62 : (style === "urban" ? 0.16 : style === "trail" ? 0.12 : style === "neon" ? 0.14 : style === "safari" ? 0.1 : 0.05);
  P.bodyPivot.rotation.set(lerp(P.bodyPivot.rotation.x, 0, k), lerp(P.bodyPivot.rotation.y, 0, k), lerp(P.bodyPivot.rotation.z, 0, k));
  P.torso.rotation.x = lerp(P.torso.rotation.x, fwdLean, k);
  P.torso.rotation.z = lerp(P.torso.rotation.z, leanZ, k);

  P.board.visible = theme.board;
  if (theme.board) {
    const bank = act === "right" ? -0.25 : act === "left" ? 0.25 : Math.sin(elapsed * 2.4 + s) * 0.08;
    P.board.rotation.z = lerp(P.board.rotation.z, bank, k);
    P.board.rotation.x = lerp(P.board.rotation.x, act === "jump" ? 0.28 : Math.sin(elapsed * 3.1 + s) * 0.05, k);
  }

  P.headPivot.rotation.z = lerp(P.headPivot.rotation.z, q ? q.headTilt : 0, k);
  P.headPivot.rotation.y = lerp(P.headPivot.rotation.y, q ? q.headYaw : 0, k);
  P.headPivot.rotation.x = lerp(P.headPivot.rotation.x, q ? q.headPitch : 0, k);

  const applyArm = (arm, elbow, side, livePose, swingPhase) => {
    if (livePose && livePose.active) {
      arm.rotation.z = lerp(arm.rotation.z, side * livePose.upperAng, k);
      arm.rotation.x = lerp(arm.rotation.x, 0.08, k);
      elbow.rotation.z = lerp(elbow.rotation.z, side * livePose.elbowAng, k);
      elbow.rotation.x = lerp(elbow.rotation.x, 0.15, k);
    } else if (style === "surf") {
      arm.rotation.z = lerp(arm.rotation.z, side * (isDuck ? 0.9 : 1.15 + Math.sin(elapsed * 2.4 + side) * 0.12), k);
      arm.rotation.x = lerp(arm.rotation.x, act === "jump" ? 0.45 : 0.1, k);
      elbow.rotation.z = lerp(elbow.rotation.z, side * -0.15, k);
      elbow.rotation.x = lerp(elbow.rotation.x, 0.25, k);
    } else {
      const swingAmt = style === "urban" ? 0.8 : style === "safari" ? 0.72 : 0.58;
      arm.rotation.z = lerp(arm.rotation.z, side * (act === "jump" ? 0.95 : 0.18), k);
      arm.rotation.x = lerp(arm.rotation.x, act === "jump" ? 0.85 : isDuck ? -0.35 : swingPhase * swingAmt, k);
      elbow.rotation.z = lerp(elbow.rotation.z, 0, k);
      elbow.rotation.x = lerp(elbow.rotation.x, act === "jump" ? 0.35 : 0.55, k);
    }
  };
  applyArm(P.armL, P.elbowL, -1, q && q.armL, -sw);
  applyArm(P.armR, P.elbowR, 1, q && q.armR, sw);

  const applyLeg = (leg, knee, side, liveLeg, swingPhase) => {
    if (liveLeg && (liveLeg.lift > 0.22 || liveLeg.sideAng > 0.22)) {
      leg.rotation.x = lerp(leg.rotation.x, liveLeg.lift, k);
      leg.rotation.z = lerp(leg.rotation.z, side * liveLeg.sideAng, k);
      knee.rotation.x = lerp(knee.rotation.x, -Math.max(0.15, liveLeg.lift * 1.05), k);
    } else if (isDuck) {
      leg.rotation.x = lerp(leg.rotation.x, 0.72, k);
      leg.rotation.z = lerp(leg.rotation.z, side * 0.16, k);
      knee.rotation.x = lerp(knee.rotation.x, -1.25, k);
    } else if (act === "jump") {
      leg.rotation.x = lerp(leg.rotation.x, 0.55, k);
      leg.rotation.z = lerp(leg.rotation.z, side * 0.1, k);
      knee.rotation.x = lerp(knee.rotation.x, -0.95, k);
    } else if (style === "surf") {
      leg.rotation.x = lerp(leg.rotation.x, side < 0 ? 0.25 : -0.18, k);
      leg.rotation.z = lerp(leg.rotation.z, side * 0.18, k);
      knee.rotation.x = lerp(knee.rotation.x, -0.32, k);
    } else {
      const stride = style === "urban" ? 0.72 : style === "safari" ? 0.65 : 0.54;
      leg.rotation.x = lerp(leg.rotation.x, swingPhase * stride, k);
      leg.rotation.z = lerp(leg.rotation.z, side * 0.05, k);
      knee.rotation.x = lerp(knee.rotation.x, swingPhase > 0 ? -swingPhase * 0.75 : -0.12, k);
    }
  };
  applyLeg(P.legL, P.kneeL, -1, q && q.legL, sw);
  applyLeg(P.legR, P.kneeR, 1, q && q.legR, -sw);
}

// ---------- MediaPipe Pose & Cermin Kerangka Mini ----------
const POSE_LINKS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28]
];

function drawCamOverlay(landmarksList) {
  if (!video.videoWidth) return;
  if (camOverlay.width !== video.videoWidth || camOverlay.height !== video.videoHeight) {
    camOverlay.width = video.videoWidth;
    camOverlay.height = video.videoHeight;
  }
  const w = camOverlay.width, h = camOverlay.height;
  camCtx.clearRect(0, 0, w, h);
  camCtx.lineWidth = Math.max(3, w * 0.006);
  landmarksList.forEach((lm, idx) => {
    camCtx.strokeStyle = COLORS[idx % COLORS.length];
    camCtx.fillStyle = "#ffffff";
    POSE_LINKS.forEach(([a, b]) => {
      if ((lm[a].visibility ?? 1) < 0.35 || (lm[b].visibility ?? 1) < 0.35) return;
      camCtx.beginPath();
      camCtx.moveTo(lm[a].x * w, lm[a].y * h);
      camCtx.lineTo(lm[b].x * w, lm[b].y * h);
      camCtx.stroke();
    });
    [0, 15, 16, 27, 28].forEach(i => {
      if ((lm[i].visibility ?? 1) < 0.35) return;
      camCtx.beginPath();
      camCtx.arc(lm[i].x * w, lm[i].y * h, Math.max(5, w * 0.012), 0, Math.PI * 2);
      camCtx.fill();
    });
  });
}

function readArmPose(sh, el, wr, side) {
  const vis = Math.min(sh.visibility ?? 1, el.visibility ?? 1);
  if (vis < 0.35) return { active: false, upperAng: 0, elbowAng: 0 };
  const dx = (1 - el.x) - (1 - sh.x);
  const dy = el.y - sh.y;
  const out = side * dx;
  const upperAng = Math.atan2(Math.max(0.015, out), dy);
  let elbowAng = 0;
  if ((wr.visibility ?? 1) >= 0.35) {
    const fdx = side * ((1 - wr.x) - (1 - el.x));
    const fdy = wr.y - el.y;
    const foreAng = Math.atan2(Math.max(0.015, fdx), fdy);
    elbowAng = clamp(foreAng - upperAng, -2.0, 2.0);
  }
  const active = upperAng > 0.38 || wr.y < sh.y + 0.05;
  return { active, upperAng: clamp(upperAng, 0, Math.PI), elbowAng };
}

function readLegPose(hip, knee, ank, side, bKneeY, bAnkY) {
  const vis = Math.min(hip.visibility ?? 1, knee.visibility ?? 1);
  if (vis < 0.35) return { lift: 0, sideAng: 0 };
  const dx = side * ((1 - knee.x) - (1 - hip.x));
  const dy = Math.max(0.05, knee.y - hip.y);
  const sideAng = clamp(Math.atan2(dx, dy) - 0.12, 0, 1.15);
  const liftK = Math.max(0, bKneeY - knee.y) * 9.5;
  const liftA = (ank.visibility ?? 1) > 0.35 ? Math.max(0, bAnkY - ank.y) * 6.5 : 0;
  const lift = clamp(Math.max(liftK, liftA), 0, 1.35);
  return { lift, sideAng };
}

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
    $("status").textContent = "Siap! Pilih jumlah pemain & dunia, lalu ucapkan start atau klik Mulai.";
  } catch (e) {
    $("status").textContent = "Kamera atau pengenal gerakan gagal dimuat. Pastikan akses kamera diizinkan dan dibuka lewat HTTPS.";
    console.error(e);
  }
}

function readPoses() {
  if (!landmarker || video.readyState < 2 || video.currentTime === lastVid) return;
  lastVid = video.currentTime;
  const res = landmarker.detectForVideo(video, performance.now());
  drawCamOverlay(res.landmarks);

  detections = res.landmarks.map(lm => {
    const earMidX = (lm[7].x + lm[8].x) / 2;
    const earMidY = (lm[7].y + lm[8].y) / 2;
    const earSpan = Math.max(0.05, Math.hypot(lm[7].x - lm[8].x, lm[7].y - lm[8].y));
    const shMidX = (lm[11].x + lm[12].x) / 2;
    const hipMidX = (lm[23].x + lm[24].x) / 2;

    return {
      cx: 1 - shMidX,
      hipY: (lm[23].y + lm[24].y) / 2,
      headY: lm[0].y,
      kneeL: lm[25].y, kneeR: lm[26].y,
      ankL: lm[27].y, ankR: lm[28].y,
      noseRelY: (lm[0].y - earMidY) / earSpan,
      headTilt: clamp(-(lm[8].y - lm[7].y) * 5.2, -0.55, 0.55),
      headYaw: clamp((lm[0].x - earMidX) / earSpan * 0.9, -0.7, 0.7),
      torsoLean: (1 - shMidX) - (1 - hipMidX),
      armL: readArmPose(lm[11], lm[13], lm[15], -1),
      armR: readArmPose(lm[12], lm[14], lm[16], 1),
      lm
    };
  });
}

function assignSlots() {
  const used = new Set();
  for (let s = 0; s < count; s++) {
    const b = baselines[s];
    let best = -1, bestDist = 0.36;
    detections.forEach((d, i) => {
      const dist = Math.abs(d.cx - b.cx);
      if (!used.has(i) && dist < bestDist) { bestDist = dist; best = i; }
    });
    if (best < 0) { slotPose[s] = null; continue; }
    used.add(best);
    const d = detections[best];
    let act = "stand";
    if (d.hipY < b.hipY - 0.05) act = "jump";
    else if (d.headY > b.headY + 0.07) act = "duck";
    else if (d.cx - b.cx > 0.085) act = "right";
    else if (d.cx - b.cx < -0.085) act = "left";

    slotPose[s] = {
      act,
      headTilt: d.headTilt,
      headYaw: d.headYaw,
      headPitch: clamp(-(d.noseRelY - b.noseRelY) * 1.1, -0.5, 0.5),
      torsoLean: d.torsoLean,
      armL: d.armL,
      armR: d.armR,
      legL: readLegPose(d.lm[23], d.lm[25], d.lm[27], -1, b.kneeL, b.ankL),
      legR: readLegPose(d.lm[24], d.lm[26], d.lm[28], 1, b.kneeR, b.ankR)
    };
  }
}

function calibFrame(dt) {
  calibT += dt;
  if (detections.length === count) {
    calibSamples.push([...detections].sort((a, b) => a.cx - b.cx));
    $("cSub").textContent = "Tetap berdiri sebentar... posisi sedang dikunci.";
  } else {
    $("cSub").textContent = `Berdiri di depan kamera. Terlihat ${detections.length} dari ${count} orang.`;
  }
  if (calibT >= 3 && calibSamples.length > 0) finishCalib();
}

function finishCalib() {
  baselines = [];
  const n = calibSamples.length;
  for (let s = 0; s < count; s++) {
    const b = { cx: 0, hipY: 0, headY: 0, kneeL: 0, kneeR: 0, ankL: 0, ankR: 0, noseRelY: 0 };
    calibSamples.forEach(f => { for (const k in b) b[k] += f[s][k]; });
    for (const k in b) b[k] /= n;
    baselines.push(b);
  }
  SFX.calibDone();
  mode = "play";
  startNewGame();
  $("calib").classList.add("hidden");
  showPlayUI();
  flash("Ayo!");
}

// ---------- Evaluasi & Loop Permainan ----------
function satisfied(o, s) {
  const q = slotPose[s];
  if (!q) return false;
  if (o.type === "jump") return q.act === "jump";
  if (o.type === "duck") return q.act === "duck";
  return q.act === (o.dir > 0 ? "right" : "left");
}

function updateWorldMotion(dt, activeSpeed) {
  if (groundTex) groundTex.offset.y = (groundTex.offset.y + (activeSpeed * dt) / TILE_LEN) % 1;

  decoCd -= dt;
  if (decoCd <= 0) {
    spawnDeco(-108);
    decoCd = theme.decoRate;
  }

  for (const d of decos) {
    const zSpeed = d.g.userData.carSpeed ? Math.max(2, activeSpeed + d.g.userData.carSpeed) : activeSpeed;
    d.z += zSpeed * dt;
    d.g.position.z = d.z;

    if (d.g.userData.legs) {
      const ws = d.g.userData.walkSpeed || 5;
      const w = Math.sin(elapsed * ws + d.z * 0.25) * 0.45;
      const [l1, l2, l3, l4] = d.g.userData.legs;
      l1.rotation.z = w; l2.rotation.z = -w; l3.rotation.z = -w; l4.rotation.z = w;
      d.g.position.y = Math.abs(Math.sin(elapsed * ws + d.z * 0.25)) * 0.08;
    }
    if (d.g.userData.bob) {
      d.g.position.y = Math.sin(elapsed * 2.2 + d.z * 0.25) * 0.22;
      d.g.rotation.z = Math.sin(elapsed * 1.9 + d.z * 0.2) * 0.06;
    }
    if (d.g.userData.dolphin) {
      const a = elapsed * 2.4 + d.g.userData.phase;
      d.g.position.y = Math.sin(a) * 1.8 - 0.1;
      d.g.rotation.x = -Math.cos(a) * 0.85;
    }
    if (d.g.userData.bird) {
      const flap = Math.sin(elapsed * 7.5 + d.g.userData.phase) * 0.55;
      d.g.userData.wL.rotation.z = flap;
      d.g.userData.wR.rotation.z = -flap;
      d.g.position.y = d.g.userData.skyY + Math.sin(elapsed * 1.8 + d.g.userData.phase) * 0.45;
    }
    if (d.g.userData.float) d.g.position.y = Math.sin(elapsed * 2.2 + d.z * 0.2) * 0.55;
    if (d.g.userData.spin) d.g.rotation.y += dt * 1.4;
  }
  decos = decos.filter(d => {
    if (d.z > 22) { disposeGroup(d.g); return false; }
    return true;
  });

  wakeCd -= dt;
  if (wakeCd <= 0) {
    wakeCd = theme.moveStyle === "surf" ? 0.09 : 0.16;
    players.forEach(p => {
      if (p.fallT <= 0 && p.g.position.y < 0.25) spawnWake(p.g.position.x, p.g.position.z, theme.moveStyle);
    });
  }
}

function update(dt) {
  elapsed += dt;
  timeLeft -= dt;
  speed = (9 + Math.min(elapsed / 30, 6) * 0.5) * theme.speedMult;

  updateWorldMotion(dt, speed);

  spawnCd -= dt;
  if (spawnCd <= 0) {
    spawnObstacle();
    spawnCd = Math.max(1.5, 2.75 - elapsed / 200);
  }

  for (const o of obstacles) {
    o.z += speed * dt;
    o.g.position.z = o.z;
    if (o.z >= 4.2 && o.z <= 6.8) {
      for (let s = 0; s < count; s++) {
        if (slotPose[s]) o.seen.add(s);
        if (satisfied(o, s)) o.ok.add(s);
      }
    }
    if (o.z >= 5.9 && !o.done) {
      o.done = true;
      for (let s = 0; s < count; s++) {
        if (!o.seen.has(s)) continue;
        attempts[s]++;
        if (o.ok.has(s)) {
          scores[s]++;
          spawnCelebrate(players[s].g.position.x, players[s].g.position.z);
          SFX.pass();
        } else if (!o.hit.has(s)) {
          o.hit.add(s);
          triggerFall(s);
        }
      }
    }
  }
  obstacles = obstacles.filter(o => {
    if (o.z > 15) { disposeGroup(o.g); return false; }
    return true;
  });

  for (let s = 0; s < count; s++) animatePlayer(s, dt);
  if (timeLeft <= 0) endGame();
  updateHud();
}

function actLabel(s) {
  const P = players[s];
  if (P && P.fallT > 0) return theme.fallLabel;
  const q = slotPose[s];
  if (!q) return "tidak terlihat";
  if (q.act === "jump") return "Lompat!";
  if (q.act === "duck") return "Tunduk!";
  if (q.act === "left") return "Kiri!";
  if (q.act === "right") return "Kanan!";
  if (q.armL.active && q.armR.active) return "Angkat 2 tangan!";
  if (q.armL.active || q.armR.active) return "Angkat tangan!";
  return "";
}

function updateHud() {
  const t = Math.max(0, Math.ceil(timeLeft));
  $("timer").textContent = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  $("chips").innerHTML = players.map((p, s) => {
    const lbl = actLabel(s);
    const falling = p.fallT > 0 ? " fall" : "";
    return `<div class="chip${falling}" style="background:${COLORS[s]}">${NAMES[s]} ⭐ ${scores[s]}${lbl ? ` <span class="act">${lbl}</span>` : ""}</div>`;
  }).join("");
}

function flash(text, ms = 1150) {
  $("big").textContent = text;
  $("big").classList.remove("hidden");
  bigTimer = ms / 1000;
}

function showPlayUI() {
  ["menu", "pause", "calib", "end"].forEach(id => $(id).classList.add("hidden"));
  $("hud").classList.remove("hidden");
  $("bar").classList.remove("hidden");
}

function beginCalib() {
  SFX.unlock();
  applyTheme(false);
  buildPlayers();
  mode = "calib";
  calibT = 0;
  calibSamples = [];
  ["menu", "end", "pause", "hud", "bar"].forEach(id => $(id).classList.add("hidden"));
  $("cText").textContent = count === 1 ? "Kalibrasi 1 pemain" : `Kalibrasi ${count} pemain`;
  $("cSub").textContent = "Berdiri di depan kamera...";
  $("calib").classList.remove("hidden");
}

function startNewGame() {
  timeLeft = GAME_SECONDS;
  elapsed = 0;
  spawnCd = 1.6;
  obstacles.forEach(o => disposeGroup(o.g));
  obstacles = [];
  patternPos = 0;
  scores = scores.map(() => 0);
  attempts = attempts.map(() => 0);
  players.forEach(p => { p.fallT = 0; p.g.visible = true; p.dizzy.visible = false; });
}

function nextPattern() {
  patternIdx = (patternIdx + 1) % PATTERNS.length;
  patternPos = 0;
  flash("Rintangan baru!");
}

function nextWorld() {
  const idx = THEME_KEYS.indexOf(themeKey);
  themeKey = THEME_KEYS[(idx + 1) % THEME_KEYS.length];
  applyTheme(true);
  flash(`${theme.icon} ${theme.name}`, 1300);
}

function toMenu() {
  mode = "menu";
  obstacles.forEach(o => disposeGroup(o.g));
  obstacles = [];
  ["hud", "bar", "pause", "calib", "end"].forEach(id => $(id).classList.add("hidden"));
  $("menu").classList.remove("hidden");
}

function endGame() {
  mode = "end";
  SFX.end();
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
  if (now - lastCmd < 900) return;
  lastCmd = now;
  SFX.unlock();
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
  rec.onend = () => {
    if (!$("voice").textContent.startsWith("Mikrofon")) {
      try { rec.start(); } catch {}
    }
  };
  try { rec.start(); $("voice").textContent = "Suara aktif: start, pause, stop, next"; } catch {}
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
    b.onclick = () => { SFX.unlock(); count = n; buildPlayers(); mark(); };
    $("counts").append(b);
  }
  for (const k of THEME_KEYS) {
    const b = document.createElement("button");
    b.textContent = `${THEMES[k].icon} ${THEMES[k].name}`;
    b.dataset.k = k;
    b.onclick = () => { SFX.unlock(); themeKey = k; applyTheme(false); mark(); };
    $("styles").append(b);
  }
  mark();
}

$("bStart").onclick = () => cmd("start");
$("bAgain").onclick = () => cmd("start");
$("bResume").onclick = () => cmd("start");
$("bPause").onclick = () => cmd("pause");
$("bNext").onclick = () => cmd("next");
$("bWorld").onclick = () => { SFX.unlock(); nextWorld(); };
$("bStop").onclick = () => cmd("stop");
$("bSound").onclick = () => {
  SFX.enabled = !SFX.enabled;
  SFX.unlock();
  $("bSound").textContent = SFX.enabled ? "🔊 Suara" : "🔇 Diam";
};
addEventListener("keydown", e => {
  if (e.key === "Enter" && mode === "menu") cmd("start");
});

// ---------- Loop Utama ----------
function loop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  readPoses();

  if (mode === "menu" || mode === "calib" || mode === "end") {
    elapsed += dt;
    updateWorldMotion(dt, 5.5);
    for (let s = 0; s < players.length; s++) animatePlayer(s, dt);
    if (mode === "calib") calibFrame(dt);
  } else if (mode === "play") {
    assignSlots();
    update(dt);
  }

  updateParticles(dt);

  if (shakeT > 0) {
    shakeT = Math.max(0, shakeT - dt);
    const mag = shakeT * 0.9;
    cam3.position.set(camBasePos.x + rand(-mag, mag), camBasePos.y + rand(-mag, mag), camBasePos.z);
  } else {
    cam3.position.copy(camBasePos);
  }

  if (bigTimer > 0) {
    bigTimer -= dt;
    if (bigTimer <= 0) $("big").classList.add("hidden");
  }
  renderer.render(scene, cam3);
  requestAnimationFrame(loop);
}

buildMenu();
applyTheme(false);
buildPlayers();
initPose();
setupVoice();
requestAnimationFrame(loop);

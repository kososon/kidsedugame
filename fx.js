// Efek visual dan suara. Memakai THREE global (r128).
import { M, mk, BX, SP, G, pick } from "./scenes.js";

export const FALL_TIME = 1.4;
const bits = [];
let sky = null, audio = null, shake = 0;

export const shadowAll = obj => obj.traverse(o => { if (o.isMesh) o.castShadow = true; });

export function initLook(renderer, scene, sun, ground) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.position.set(12, 18, 2);
  sun.target.position.set(0, 0, -12);
  scene.add(sun.target);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 80 });
  sun.shadow.camera.updateProjectionMatrix();
  ground.receiveShadow = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x886644, 0.35));
}

// Langit bergradasi, ditambah bintang (malam) atau awan (siang)
export function applySky(scene, theme) {
  const c = document.createElement("canvas");
  c.width = 2; c.height = 256;
  const ctx = c.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  const top = new THREE.Color(theme.sky).multiplyScalar(0.6);
  const horizon = new THREE.Color(theme.fog).lerp(new THREE.Color(theme.sun), 0.3);
  grad.addColorStop(0, "#" + top.getHexString());
  grad.addColorStop(0.4, "#" + horizon.getHexString());
  grad.addColorStop(1, "#" + horizon.getHexString());
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 256);
  if (scene.background && scene.background.isTexture) scene.background.dispose();
  scene.background = new THREE.CanvasTexture(c);

  if (sky) scene.remove(sky);
  sky = new THREE.Group();
  const hsl = {};
  new THREE.Color(theme.sky).getHSL(hsl);
  const night = hsl.l < 0.25;
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  for (let i = 0; i < (night ? 120 : 9); i++) {
    const item = night ? SP(0.15 + Math.random() * 0.2, 0, 0, 0, white)
      : G(SP(3, 0, 0, 0, white), SP(2.2, 3, -0.5, 0, white), SP(2, -3, -0.6, 0, white));
    item.position.set(-110 + Math.random() * 220, (night ? 8 : 18) + Math.random() * (night ? 50 : 16), -170);
    sky.add(item);
  }
  sky.userData.night = night;
  scene.add(sky);
}

// Wajah dan rambut chibi (sama untuk semua pemain, hanya bajunya yang beda)
export function addFace(head) {
  const dark = M(0x2a1a12), hair = M(0x6b3a22), pink = M(0xff8fa3);
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const s of [-1, 1]) {
    const eye = SP(0.1, s * 0.21, 0.02, 0.54, dark); eye.scale.z = 0.5;
    const blush = SP(0.08, s * 0.36, -0.15, 0.46, pink); blush.scale.z = 0.4;
    head.add(eye, blush, SP(0.03, s * 0.21 + 0.03, 0.06, 0.6, white), SP(0.2, s * 0.45, 0.45, 0, hair));
  }
  const smile = mk(new THREE.TorusGeometry(0.11, 0.028, 8, 16, Math.PI), dark, 0, -0.17, 0.57);
  smile.rotation.z = Math.PI;
  head.add(smile, mk(new THREE.SphereGeometry(0.64, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.38), hair));
}

// Bintang pusing yang berputar di atas kepala saat jatuh
export function makeDizzy() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    g.add(mk(new THREE.OctahedronGeometry(0.18), M(0xffe53b, true), Math.cos(a) * 0.7, 0, Math.sin(a) * 0.7));
  }
  g.position.y = 2.45;
  g.visible = false;
  return g;
}

// Jatuh terjengkang, tergeletak sebentar, lalu bangun lagi
export function animateFall(p, dt) {
  if (p.fall <= 0) return false;
  p.fall -= dt;
  const u = Math.min(1, 1 - p.fall / FALL_TIME);
  const k = u < 0.25 ? u / 0.25 : u < 0.7 ? 1 : (1 - u) / 0.3;
  p.g.rotation.set(-k * 1.15, Math.PI, 0);
  p.g.position.y = u < 0.25 ? Math.sin(u / 0.25 * Math.PI) * 0.7 : 0;
  p.g.scale.y = 1;
  p.armL.rotation.x = p.armR.rotation.x = -2.4 * k;
  p.legL.rotation.x = p.legR.rotation.x = -0.7 * k;
  p.dizzy.visible = p.fall > 0;
  p.dizzy.rotation.y += dt * 8;
  if (p.fall <= 0) p.g.rotation.x = 0;
  return true;
}

export function burst(scene, x, y) {
  for (let i = 0; i < 16; i++) {
    const o = BX(0.16, 0.16, 0.05, x, y, 6, M(pick([0xff4d6d, 0x4dabf7, 0xffd43b, 0x69db7c]), true));
    scene.add(o);
    bits.push({ o, vx: (Math.random() - 0.5) * 5, vy: 2 + Math.random() * 4, t: 1 });
  }
}

export function hitFlash() {
  shake = 0.4;
  const d = document.getElementById("hit");
  d.classList.remove("on");
  void d.offsetWidth;          // ulangi animasi dari awal
  d.classList.add("on");
}

export function sound(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.type = ok ? "triangle" : "sawtooth";
    o.frequency.setValueAtTime(ok ? 660 : 300, t);
    o.frequency.exponentialRampToValueAtTime(ok ? 1320 : 70, t + 0.3);
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.36);
  } catch (e) { console.warn(e); }
}

export function updateFx(scene, camera, dt) {
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i];
    b.t -= dt;
    b.vy -= 9 * dt;
    b.o.position.x += b.vx * dt;
    b.o.position.y += b.vy * dt;
    b.o.rotation.x += dt * 8;
    if (b.t <= 0) { scene.remove(b.o); b.o.geometry.dispose(); b.o.material.dispose(); bits.splice(i, 1); }
  }
  shake = Math.max(0, shake - dt);
  camera.position.x = (Math.random() - 0.5) * shake;
  if (sky && !sky.userData.night) sky.children.forEach(c => { c.position.x += dt * 0.6; if (c.position.x > 120) c.position.x = -120; });
}

// Tekstur tanah dibuat lewat canvas; digeser saat bermain agar terasa berlari maju
export function groundTexture(kind, ground) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d");
  x.fillStyle = "#c4c4c4";
  x.fillRect(0, 0, 256, 256);
  const dot = (color, w, h) => { x.fillStyle = color; x.fillRect(Math.random() * 256, Math.random() * 256, w, h); };
  if (kind === "neon" || kind === "kota") {
    x.fillStyle = "#666"; x.fillRect(0, 0, 256, 256);
    x.strokeStyle = "#fff"; x.lineWidth = 8; x.strokeRect(0, 0, 256, 256);
  } else if (kind === "gunung") {
    for (let i = 0; i < 900; i++) dot(pick(["#fff", "#888", "#aaa"]), 3, 12);
  } else {
    for (let i = 0; i < 1500; i++) dot(pick(["#fff", "#999"]), 4, 4);
    x.strokeStyle = "#e8e8e8"; x.lineWidth = 6;
    for (let y = 20; y < 256; y += 50) { x.beginPath(); x.moveTo(0, y); x.quadraticCurveTo(128, y + 26, 256, y); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 80);
  t.anisotropy = 8;
  if (ground.material.map) ground.material.map.dispose();
  ground.material.map = t;
  ground.material.needsUpdate = true;
}
export function scrollGround(ground, distance) {
  if (ground.material.map) ground.material.map.offset.y = (ground.material.map.offset.y + distance / 5) % 1;
}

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
  sun.position.set(6, 14, 14);
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, far: 60 });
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
  p.g.rotation.set(-k * 1.15, 0, 0);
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

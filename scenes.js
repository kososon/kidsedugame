// Dekorasi dan latar untuk 5 dunia. Memakai THREE global (r128).
export const pick = a => a[Math.floor(Math.random() * a.length)];
export const M = (c, glow = false) => new THREE.MeshStandardMaterial(glow ? { color: c, emissive: c, emissiveIntensity: 1.2, roughness: 0.4 } : { color: c, roughness: 0.45 });
export function mk(geo, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; }
export const BX = (w, h, d, x, y, z, m) => mk(new THREE.BoxGeometry(w, h, d), m, x, y, z);
export const SP = (r, x, y, z, m) => mk(new THREE.SphereGeometry(r, 16, 12), m, x, y, z);
export const CY = (r, h, x, y, z, m) => mk(new THREE.CylinderGeometry(r, r, h, 12), m, x, y, z);
export const CO = (r, h, x, y, z, m) => mk(new THREE.ConeGeometry(r, h, 12), m, x, y, z);
export const G = (...kids) => { const g = new THREE.Group(); kids.forEach(k => g.add(k)); return g; };
const W = 0xffffff, K = 0x222222;
const NEON = [0xff3df2, 0x00f0ff, 0xffe53b, 0x7cff6b];

// ---------- Air ----------
function water(color, x, w) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, 400, Math.round(w / 2), 100),
    new THREE.MeshStandardMaterial({ color, roughness: 0.15, metalness: 0.2, flatShading: true })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.03, -180);
  return m;
}
// Permukaan bergelombang: tinggi tiap titik dihitung dari sinus
function waveWater(m, t) {
  const p = m.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, 0.2 * Math.sin(x * 0.8 + t * 2.2) + 0.12 * Math.sin(y * 0.4 + t * 1.6));
  }
  p.needsUpdate = true;
  m.geometry.computeVertexNormals();
}

// ---------- Hewan detail ----------
function legs(spreadX, spreadZ, h, col) {
  const out = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(BX(0.2, h, 0.2, sx * spreadX, h / 2, sz * spreadZ, M(col)));
  return out;
}
const eye = (x, y, z) => SP(0.05, x, y, z, M(K));
const walker = g => { g.userData.walk = true; return g; };

const COW = () => walker(G(
  BX(1.6, 0.9, 0.8, 0, 1.2, 0, M(W)), BX(0.5, 0.5, 0.5, 0.2, 1.5, 0.2, M(K)), BX(0.5, 0.45, 0.5, -0.4, 1.3, -0.2, M(K)),
  BX(0.6, 0.6, 0.6, 1.0, 1.45, 0, M(W)), BX(0.3, 0.25, 0.5, 1.35, 1.3, 0, M(0xffb3c1)),
  CO(0.05, 0.22, 0.95, 1.85, 0.15, M(0xf0e6c8)), CO(0.05, 0.22, 0.95, 1.85, -0.15, M(0xf0e6c8)),
  eye(1.25, 1.55, 0.18), eye(1.25, 1.55, -0.18),
  CY(0.03, 0.9, -0.85, 1.1, 0, M(W)), SP(0.08, -0.85, 0.65, 0, M(K)),
  ...legs(0.5, 0.25, 0.8, W)
));

const CHICKEN = () => walker(G(
  SP(0.5, 0, 0.8, 0, M(W)), SP(0.32, 0.45, 1.3, 0, M(W)),
  (() => { const b = CO(0.12, 0.3, 0.7, 1.25, 0, M(0xffb020)); b.rotation.z = -Math.PI / 2; return b; })(), SP(0.1, 0.45, 1.6, 0, M(0xe63946)),
  SP(0.2, -0.45, 1.1, 0, M(0x9ad0ff)), eye(0.62, 1.35, 0.14), eye(0.62, 1.35, -0.14),
  CY(0.03, 0.5, 0.12, 0.25, 0, M(0xffb020)), CY(0.03, 0.5, -0.12, 0.25, 0, M(0xffb020))
));

const SQUIRREL = () => {
  const tail = SP(0.4, -0.5, 1.1, 0, M(0xc97a3a)); tail.scale.set(0.6, 1.7, 0.6);
  return walker(G(
    SP(0.45, 0, 0.6, 0, M(0xa0522d)), SP(0.32, 0.35, 1.1, 0, M(0xa0522d)),
    CO(0.08, 0.2, 0.3, 1.4, 0.15, M(0xa0522d)), CO(0.08, 0.2, 0.3, 1.4, -0.15, M(0xa0522d)),
    SP(0.1, 0.55, 1.15, 0, M(0xffe0b0)), eye(0.5, 1.2, 0.12), eye(0.5, 1.2, -0.12), tail,
    ...legs(0.25, 0.2, 0.35, 0x7a3e22)
  ));
};

const BUFFALO = () => walker(G(
  BX(1.9, 1.0, 1.0, 0, 1.5, 0, M(0x3d3d44)), BX(0.8, 0.7, 0.7, 1.25, 1.5, 0, M(0x3d3d44)),
  BX(0.15, 0.6, 0.15, 1.2, 2.05, 0.45, M(0xe8dcc0)), BX(0.15, 0.6, 0.15, 1.2, 2.05, -0.45, M(0xe8dcc0)),
  eye(1.6, 1.6, 0.25), eye(1.6, 1.6, -0.25), CY(0.04, 0.8, -1.05, 1.4, 0, M(0x3d3d44)),
  ...legs(0.65, 0.35, 0.9, 0x2e2e33)
));

const TIGER = () => {
  const o = 0xff8c1a;
  const stripes = [-0.55, -0.2, 0.15, 0.5].map(x => BX(0.08, 0.72, 0.62, x, 1.1, 0, M(K)));
  return walker(G(
    BX(1.6, 0.7, 0.6, 0, 1.1, 0, M(o)), SP(0.42, 1.0, 1.35, 0, M(o)), SP(0.18, 1.2, 1.2, 0, M(W)),
    eye(1.3, 1.45, 0.16), eye(1.3, 1.45, -0.16), CY(0.06, 1.2, -1, 1.4, 0, M(o)),
    ...stripes, ...legs(0.55, 0.22, 0.7, o)
  ));
};

// ---------- Pohon, batu, dan benda lain ----------
const PINE = () => G(CY(0.15, 1, 0, 0.5, 0, M(0x6b4423)), CO(0.9, 1.6, 0, 1.9, 0, M(0x2e5e3a)), CO(0.7, 1.3, 0, 2.8, 0, M(0x2e5e3a)));
const ROCK = () => mk(new THREE.DodecahedronGeometry(1.2), M(0x7d7f86), 0, 0.6, 0);
const ROADTREE = () => G(CY(0.1, 1.4, 0, 0.7, 0, M(0x6b4423)), SP(0.9, 0, 2.1, 0, M(0x3f9b5b)));

// ---------- Kota ----------
const MANSION = () => G(
  BX(4, 2.6, 3, 0, 1.3, 0, M(0xf5efe6)),
  mk(new THREE.ConeGeometry(3.2, 1.3, 4), M(0x8b3a3a), 0, 3.4, 0),
  CY(0.15, 2.4, -1.6, 1.2, 1.6, M(W)), CY(0.15, 2.4, 1.6, 1.2, 1.6, M(W)),
  BX(0.8, 1.4, 0.1, 0, 0.7, 1.55, M(0x6b4423)),
  BX(0.6, 0.6, 0.1, -1.2, 1.6, 1.55, M(0xffe6a0, true)), BX(0.6, 0.6, 0.1, 1.2, 1.6, 1.55, M(0xffe6a0, true))
);
const RUKO = () => {
  const c = pick([0xf4a261, 0x8ecae6, 0xe9c46a]);
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    g.add(BX(3, 1.1, 2.6, 0, 0.55 + i * 1.15, 0, M(c)));
    g.add(BX(2.2, 0.6, 0.05, 0, 1.5 + i * 1.15, 1.31, M(0xffe6a0, true)));
  }
  g.add(BX(3.1, 0.4, 2.7, 0, 3.6, 0, M(0x3d405b)));
  return g;
};
const OFFICE = () => {
  const g = G(BX(3, 8, 3, 0, 4, 0, M(0x6fa8dc)));
  for (let y = 1; y < 8; y += 1.5) g.add(BX(3.05, 0.4, 3.05, 0, y, 0, M(0xcfe8ff, true)));
  return g;
};
const HOSPITAL = () => G(
  BX(4, 3.2, 3, 0, 1.6, 0, M(W)), BX(4.2, 0.25, 3.2, 0, 3.3, 0, M(0x3a86a8)),
  BX(0.3, 1, 0.1, 0, 2.2, 1.52, M(0xe63946)), BX(1, 0.3, 0.1, 0, 2.2, 1.52, M(0xe63946))
);
const HALTE = () => G(
  BX(0.1, 2.2, 0.1, -1.3, 1.1, 0.4, M(0x555555)), BX(0.1, 2.2, 0.1, 1.3, 1.1, 0.4, M(0x555555)),
  BX(3, 0.15, 1.4, 0, 2.25, 0.3, M(0x2a7de1)), BX(3, 1.2, 0.05, 0, 1.5, -0.35, M(0xbfe6ff)),
  BX(1.6, 0.2, 0.4, 0, 0.7, 0.5, M(0x8d6e63)), CY(0.04, 2.6, 1.7, 1.3, 0.4, M(0x555555)), SP(0.2, 1.7, 2.7, 0.4, M(0x2a7de1))
);
const LAMP = () => G(CY(0.08, 4, 0, 2, 0, M(0x888888)), SP(0.35, 0, 4.2, 0, M(0xffe6a0, true)));

// ---------- Pantai ----------
const PALM = () => {
  const g = G(CY(0.15, 3.2, 0, 1.6, 0, M(0x8d6e4b)));
  const top = new THREE.Group(); top.position.y = 3.2;
  const leaf = mk(new THREE.ConeGeometry(0.3, 2, 8), M(0x2e8b57), 1, 0, 0);
  leaf.rotation.z = -Math.PI / 2;
  for (let i = 0; i < 6; i++) { const p = new THREE.Group(); p.rotation.y = i * Math.PI / 3; p.add(leaf.clone()); top.add(p); }
  g.add(top);
  return g;
};
const TENT = () => G(
  mk(new THREE.ConeGeometry(1.6, 1.4, 4), M(pick([0xff5a5f, 0x3ba7ff])), 0, 0.7, 0),
  BX(1, 0.1, 0.6, 1.8, 0.7, 0, M(0x8d6e4b))
);
const CAFE = () => G(
  BX(3, 2, 2, 0, 1, 0, M(0xfff3e0)), BX(3.2, 0.2, 2.4, 0, 2.1, 0.2, M(0xff6b6b)),
  CY(0.03, 1.2, 1.8, 0.6, 1.2, M(K)), CO(0.7, 0.4, 1.8, 1.2, 1.2, M(W))
);
const SINGER = () => walker(G(
  CY(0.25, 0.9, 0, 0.6, 0, M(0x6a4c93)), SP(0.22, 0, 1.25, 0, M(0xffd2a0)),
  CY(0.03, 0.6, 0.25, 0.8, 0.25, M(K)), SP(0.07, 0.25, 1.12, 0.25, M(K)),
  SP(0.1, 0.7, 1.9, 0.2, M(0xff3d7f, true)), SP(0.1, -0.5, 2.2, -0.1, M(0xffe53b, true))
));
const KIDS_SAND = () => walker(G(
  SP(0.22, 0, 0.5, 0, M(0xffc78e)), BX(0.45, 0.5, 0.35, 0, 0.15, 0, M(0xff4d6d)),
  CY(0.15, 0.2, 0.4, 0.1, 0.5, M(0x4dabf7)), SP(0.12, -0.4, 0.2, 0.4, M(0xffc78e))
));
const SANDCASTLE = () => G(CY(0.5, 0.4, 0, 0.2, 0, M(0xe9d8a6)), CO(0.3, 0.5, 0, 0.45, 0, M(0xe9d8a6)));

const BOAT = () => G(BX(2, 0.6, 0.9, 0, 0.3, 0, M(0x8a4b2a)), CY(0.05, 2.5, 0, 1.5, 0, M(0x6b3a1f)), BX(0.05, 1.6, 1.1, 0.05, 1.7, 0, M(W)));
const FISHER = () => walker(G(BX(0.5, 1.2, 0.4, 0, 0.6, 0, M(0x2f6f9f)), SP(0.3, 0, 1.5, 0, M(0xffd2a0)), BX(0.05, 1.5, 0.05, 0.5, 1.4, 0, M(0x555555))));

// ---------- Daftar dekorasi ----------
const DECO = {
  neonPillar: () => G(BX(0.3, 6, 0.3, 0, 3, 0, M(0x2a2a55)), BX(2.4, 0.5, 0.2, 0, 6, 0, M(pick(NEON), true))),
  neonOrbs: () => G(SP(0.6, 0, 3, 0, M(pick(NEON), true)), SP(0.4, 1.2, 5, 0.5, M(pick(NEON), true))),
  sapi: COW, ayam: CHICKEN, tupai: SQUIRREL, kerbau: BUFFALO, harimau: TIGER,
  pine: PINE, rock: ROCK,
  mansion: MANSION, ruko: RUKO, office: OFFICE, hospital: HOSPITAL, halte: HALTE, lamp: LAMP, roadtree: ROADTREE,
  boat: BOAT, fisher: FISHER,
  palm: PALM, tent: TENT, cafe: CAFE, singer: SINGER, kids: KIDS_SAND, sandcastle: SANDCASTLE
};

// ---------- Extras: objek bergerak dan air per dunia ----------
function extrasNeon(scene) {
  const objs = [], items = [];
  for (let i = 0; i < 10; i++) {
    const o = SP(0.25, 0, 0, 0, M(pick(NEON), true));
    o.position.set((Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 10), 2.5, -70 + Math.random() * 70);
    scene.add(o); objs.push(o); items.push({ o, p: Math.random() * 6 });
  }
  return {
    objs,
    update(dt, speed, t) {
      for (const it of items) {
        it.o.position.z += speed * dt;
        if (it.o.position.z > 14) it.o.position.z = -70;
        it.o.position.y = 2.5 + Math.sin(t * 1.5 + it.p) * 0.8;
      }
    }
  };
}

function extrasLaut(scene, ground) {
  ground.visible = false;
  const sea = water(0x1d8fd1, 0, 90);
  scene.add(sea);
  const objs = [sea], fish = [];
  let cd = 0;
  return {
    objs,
    update(dt, speed, t) {
      waveWater(sea, t);
      cd -= dt;
      if (cd <= 0) {
        cd = 0.7 + Math.random() * 0.9;
        const g = G(SP(0.35, 0, 0, 0, M(0xff7a3d)), CO(0.3, 0.5, -0.7, 0, 0, M(0xff7a3d)));
        g.children[0].scale.set(1.6, 0.8, 0.8);
        g.children[1].rotation.z = Math.PI / 2;
        g.position.set((Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 7), 0.2, -40 + Math.random() * 30);
        scene.add(g); objs.push(g);
        fish.push({ g, age: 0, dur: 1.2 + Math.random() * 0.5, h: 1.2 + Math.random() * 1.3 });
      }
      for (const f of fish) {
        f.age += dt;
        const u = f.age / f.dur;
        f.g.position.y = 0.2 + 4 * f.h * u * (1 - u);   // lompat dari air
        f.g.position.z += speed * dt;
        f.g.rotation.z = (0.5 - u) * 1.0;
      }
      for (const f of fish.filter(f => f.age / f.dur >= 1)) { scene.remove(f.g); objs.splice(objs.indexOf(f.g), 1); }
      for (let i = fish.length - 1; i >= 0; i--) if (fish[i].age / fish[i].dur >= 1) fish.splice(i, 1);
    }
  };
}

function extrasGunung(scene) {
  const objs = [];
  for (let i = 0; i < 9; i++) {
    const h = 20 + Math.random() * 12;
    const m = CO(12 + Math.random() * 6, h, -60 + i * 15, h / 2, -110, M(0x6c7f96));
    const snow = CO(3.4, 6, m.position.x, h - 2.9, -109.5, M(W));
    scene.add(m, snow); objs.push(m, snow);
  }
  return { objs, update() {} };
}

function extrasKota(scene) {
  const objs = [], dashes = [], cars = [];
  const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 400), M(0x3a3d45));
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.02, -180);
  scene.add(road); objs.push(road);
  for (const sx of [-1, 1]) {
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(4, 400), M(0x7d828c));
    walk.rotation.x = -Math.PI / 2; walk.position.set(sx * 6.5, 0.03, -180);
    scene.add(walk); objs.push(walk);
  }
  for (let z = -60; z < 14; z += 3) { const d = BX(0.12, 0.02, 1.2, 0, 0.05, z, M(W)); scene.add(d); objs.push(d); dashes.push(d); }
  let cd = 0;
  return {
    objs,
    update(dt, speed) {
      for (const d of dashes) { d.position.z += speed * dt; if (d.position.z > 14) d.position.z -= 74; }
      cd -= dt;
      if (cd <= 0) {
        cd = 1.2 + Math.random() * 1.2;
        const bus = Math.random() < 0.3;
        const c = bus
          ? G(BX(3, 1.6, 1.3, 0, 0.9, 0, M(W)), BX(3.02, 0.35, 1.32, 0, 0.8, 0, M(0x2a7de1)))
          : G(BX(2, 0.7, 1, 0, 0.5, 0, M(pick([0xd62828, 0x2a9d8f, 0xf4a261]))), BX(1.2, 0.6, 0.9, 0, 1.1, 0, M(0x222222)));
        const fromLeft = Math.random() < 0.5;
        c.position.set(fromLeft ? -14 : 14, 0, -50 - Math.random() * 20);
        scene.add(c); objs.push(c);
        cars.push({ g: c, vx: fromLeft ? 4 : -4 });
      }
      for (let i = cars.length - 1; i >= 0; i--) {
        const c = cars[i];
        c.g.position.z += speed * dt;
        c.g.position.x += c.vx * dt;
        if (Math.abs(c.g.position.x) > 15) { scene.remove(c.g); objs.splice(objs.indexOf(c.g), 1); cars.splice(i, 1); }
      }
    }
  };
}

function extrasSabana(scene) {
  const sea = water(0x2bb3c0, -26, 14);
  scene.add(sea);
  return { objs: [sea], update(dt, speed, t) { waveWater(sea, t); } };
}

// ---------- Dunia ----------
export const THEMES = {
  neon: { name: "Dunia Neon", sky: 0x0a0220, fog: 0x0a0220, density: 0.006, ground: 0x4a1d8c, sun: 0xff7ae0, sunI: 1.2, moon: 0xff3df2, obs: 0x00f0ff, glow: true, endGeo: () => new THREE.TorusGeometry(0.5, 0.08, 8, 20), endColor: 0xff3df2, decos: ["neonPillar", "neonOrbs"], board: false, extras: extrasNeon },
  laut: { name: "Laut Berombak", sky: 0x7fd3f0, fog: 0xbfeaf8, density: 0.004, ground: 0x1d8fd1, sun: 0xfff2c4, sunI: 1.6, moon: 0xfff6c8, obs: 0xf4a261, glow: false, endGeo: () => new THREE.SphereGeometry(0.45, 12, 10), endColor: 0xffffff, decos: ["boat", "fisher", "palm"], board: true, extras: extrasLaut },
  gunung: { name: "Gunung Berkabut", sky: 0x9aa7b0, fog: 0xb8c2c8, density: 0.011, ground: 0x6fa35a, sun: 0xe8eef2, sunI: 1.0, moon: 0xe8eef2, obs: 0x8d99ae, glow: false, endGeo: () => new THREE.DodecahedronGeometry(0.6), endColor: 0x7d7f86, decos: ["pine", "rock", "sapi", "ayam", "tupai", "kerbau", "harimau"], board: false, extras: extrasGunung },
  kota: { name: "Kota Malam", sky: 0x141a2e, fog: 0x1d2540, density: 0.007, ground: 0x6a7285, sun: 0xffd08a, sunI: 1.2, moon: 0xdfe8ff, obs: 0x5a6378, glow: false, endGeo: () => new THREE.ConeGeometry(0.4, 1.1, 8), endColor: 0xff8c1a, decos: ["mansion", "ruko", "office", "hospital", "halte", "lamp", "roadtree"], board: false, extras: extrasKota },
  sabana: { name: "Pantai Senja", sky: 0xff9f5c, fog: 0xf5b377, density: 0.004, ground: 0xe9c98b, sun: 0xffe0a0, sunI: 1.4, moon: 0xffd27a, obs: 0x7f5539, glow: false, endGeo: () => new THREE.CylinderGeometry(0.3, 0.3, 1.2, 10), endColor: 0xa0785a, decos: ["palm", "tent", "cafe", "singer", "kids", "sandcastle"], board: false, extras: extrasSabana }
};
export { DECO };

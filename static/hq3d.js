// AI ARMY HQ — 3D military base (original code, Three.js MIT)
// Procedural base: no external models/assets. Layout is computed live
// from GET /api/agents via window.renderHQ3D(tasks, logs), called from
// the dashboard's renderOffice(). The base grows/shrinks with the team.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const container = document.getElementById('hq3d-container');
const fallback = document.getElementById('hq3d-fallback');
const statsEl = document.getElementById('hqStats');

function showFallback(msg) {
  if (fallback) { fallback.style.display = 'block'; fallback.textContent = msg; }
  if (container) container.style.display = 'none';
}

// --- role colours (mirrors roleMeta() in index.html) ---
function roleColor(role) {
  const r = String(role || '').toLowerCase();
  if (r.includes('manager') || r.includes('leader') || r.includes('مدير') || r.includes('ريس')) return 0xf59e0b;
  if (r.includes('research') || r.includes('باحث')) return 0x38bdf8;
  if (r.includes('develop') || r.includes('code') || r.includes('مطور') || r.includes('مبرمج')) return 0x22c55e;
  if (r.includes('sales') || r.includes('مبيعات')) return 0xa78bfa;
  if (r.includes('support') || r.includes('دعم') || r.includes('customer')) return 0xf472b6;
  if (r.includes('market') || r.includes('تسويق')) return 0xfb923c;
  if (r.includes('financ') || r.includes('مال')) return 0xfacc15;
  if (r.includes('design') || r.includes('تصميم')) return 0xe879f9;
  if (r.includes('qa') || r.includes('test') || r.includes('جودة')) return 0x34d399;
  if (r.includes('writ') || r.includes('كاتب') || r.includes('content')) return 0x93c5fd;
  return 0x94a3b8;
}
const STATUS_COLOR = { working: 0x22c55e, idle: 0x64748b, waiting: 0xf59e0b, failed: 0xef4444, done: 0x22c55e };

function agentStatus(a, tasks) {
  const my = (tasks || []).filter(t => t.assignee_agent_id === a.id);
  if (my.some(t => t.status === 'failed')) return 'failed';
  if (my.some(t => t.status === 'working')) return 'working';
  if (my.some(t => t.status === 'waiting')) return 'waiting';
  if (my.some(t => t.status === 'done')) return 'done';
  return a.status || 'idle';
}

// --- text label sprite (canvas texture, no external fonts/assets) ---
function makeLabel(text, colorHex) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(11,18,32,0.85)';
  g.beginPath(); g.roundRect(6, 18, 500, 92, 18); g.fill();
  g.strokeStyle = colorHex; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#f1f5f9'; g.font = 'bold 44px system-ui, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(text).slice(0, 24), 256, 66);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat); sp.scale.set(6, 1.5, 1);
  return sp;
}

let renderer, scene, camera, controls, clock;
let baseGroup = null, labelsGroup = null;
let soldiers = [];      // {group, beacon, agent, phase, home}
let projectiles = [];
let searchlights = [];
let flagMesh = null, hqBeacon = null;
let lastSignature = '', lastHandoffId = null, autoRotate = false, namesOn = true;

function init() {
  if (!container) return;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (e) {
    showFallback('⚠️ المتصفح ده مش بيدعم WebGL — استخدم المكتب 2D اللي تحت. This browser does not support WebGL — use the 2D office below.');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1220);
  scene.fog = new THREE.Fog(0x0b1220, 60, 140);

  camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  setCamera('free');

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 2, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI / 2.05;
  controls.minDistance = 8; controls.maxDistance = 120;
  controls.autoRotateSpeed = 1.2;

  scene.add(new THREE.HemisphereLight(0x9db8ff, 0x1a2b1a, 0.9));
  const sun = new THREE.DirectionalLight(0xfff2cc, 1.6);
  sun.position.set(30, 45, 20); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -45; sun.shadow.camera.right = 45;
  sun.shadow.camera.top = 45; sun.shadow.camera.bottom = -45;
  scene.add(sun);
  const moon = new THREE.DirectionalLight(0x38bdf8, 0.25);
  moon.position.set(-25, 30, -20); scene.add(moon);

  clock = new THREE.Clock();
  resize();
  window.addEventListener('resize', resize);
  renderer.setAnimationLoop(tick);
  window.__hq3dReady = true;
  if (fallback) fallback.style.display = 'none';
}

function resize() {
  if (!renderer || !container) return;
  const w = container.clientWidth || 800, h = container.clientHeight || 650;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

function setCamera(preset) {
  if (!camera) return;
  if (preset === 'top') camera.position.set(0, 70, 0.5);
  else if (preset === 'side') camera.position.set(55, 14, 0);
  else if (preset === 'front') camera.position.set(0, 14, 55);
  else camera.position.set(34, 26, 42); // free / default angled
  if (controls) { controls.target.set(0, 2, 0); controls.update(); }
}
window.HQ3D = {
  preset: (p) => setCamera(p),
  toggleRotate: () => { autoRotate = !autoRotate; if (controls) controls.autoRotate = autoRotate; return autoRotate; },
  toggleNames: () => { namesOn = !namesOn; if (labelsGroup) labelsGroup.visible = namesOn; return namesOn; },
  addSoldier: () => { const f = document.getElementById('f-name'); if (f) { f.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.focus(); } },
};

function disposeGroup(g) {
  g.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
  });
}

function box(w, h, d, color, x, y, z, opts = {}) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.08, emissive: opts.emissive || 0x000000, emissiveIntensity: opts.glow || 0, transparent: !!opts.transparent, opacity: opts.opacity ?? 1 })
  );
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  if (opts.userData) m.userData = opts.userData;
  return m;
}

function makeSoldier(agent, color, isLeader) {
  const s = isLeader ? 1.45 : 1.0;
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: isLeader ? 0xf59e0b : 0x3f6212, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * s, 0.5 * s, 1.1 * s, 12), bodyMat);
  body.position.y = 0.85 * s; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32 * s, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.7 }));
  head.position.y = 1.65 * s; head.castShadow = true; g.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.38 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: isLeader ? 0xf59e0b : 0x365314, roughness: 0.6 }));
  helmet.position.y = 1.72 * s; g.add(helmet);
  // rank stripe
  const stripe = box(0.7 * s, 0.12 * s, 0.1 * s, color, 0, 1.15 * s, 0.45 * s);
  g.add(stripe);
  // status beacon above head
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x64748b, emissive: 0x64748b, emissiveIntensity: 1.2 }));
  beacon.position.y = 2.35 * s; g.add(beacon);
  // selection ring (hidden unless selected)
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.7 * s, 0.95 * s, 32),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.visible = false; ring.name = 'selRing';
  g.add(ring);
  g.userData.agentId = agent.id;
  g.traverse(o => { o.userData.agentId = agent.id; });
  return { group: g, beacon };
}

function buildBase(agentsList, tasks) {
  if (baseGroup) { scene.remove(baseGroup); disposeGroup(baseGroup); }
  baseGroup = new THREE.Group(); labelsGroup = new THREE.Group();
  soldiers = []; searchlights = []; projectiles.forEach(p => scene.remove(p.mesh)); projectiles = [];
  const leader = agentsList.find(a => a.is_leader);
  const others = agentsList.filter(a => !a.is_leader);
  const roles = [...new Set(others.map(a => (a.role || 'Agent').trim()))];
  // Base size grows with the team: wider fence + more rings as agents are added.
  const n = agentsList.length;
  const groundSize = 46 + Math.ceil(n / 4) * 12;
  const half = groundSize / 2;

  // Ground + parade square + grid
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize + 30, groundSize + 30),
    new THREE.MeshStandardMaterial({ color: 0x1c2b1a, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; baseGroup.add(ground);
  const square = new THREE.Mesh(new THREE.PlaneGeometry(groundSize * 0.62, groundSize * 0.62),
    new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.95 }));
  square.rotation.x = -Math.PI / 2; square.position.y = 0.02; square.receiveShadow = true; baseGroup.add(square);
  const grid = new THREE.GridHelper(groundSize, Math.round(groundSize / 4), 0x38bdf8, 0x2c4a6b);
  grid.position.y = 0.04; grid.material.transparent = true; grid.material.opacity = 0.35; baseGroup.add(grid);
  // Roads (cross through the base)
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 1 });
  [[0, 0, groundSize, 3], [0, 0, 3, groundSize]].forEach(([x, z, w, d]) => {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(w, d), roadMat);
    r.rotation.x = -Math.PI / 2; r.position.set(x, 0.03, z); r.receiveShadow = true; baseGroup.add(r);
  });

  // Perimeter fence + gate + 4 watchtowers
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.6, metalness: 0.5 });
  const fenceH = 2.2;
  [[0, -half, groundSize, 0.15], [0, half, groundSize, 0.15], [-half, 0, 0.15, groundSize], [half, 0, 0.15, groundSize]].forEach(([x, z, w, d]) => {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, fenceH, d), fenceMat);
    f.position.set(x, fenceH / 2, z); f.castShadow = true; baseGroup.add(f);
  });
  // gate (front, south side)
  const gate = box(6, 3.4, 0.4, 0xf59e0b, 0, 1.7, half); baseGroup.add(gate);
  const gateLabel = makeLabel('🚪 البوابة • GATE', '#f59e0b'); gateLabel.position.set(0, 5.2, half); labelsGroup.add(gateLabel);
  // watchtowers at corners
  [[-half, -half], [half, -half], [-half, half], [half, half]].forEach(([x, z]) => {
    const t = new THREE.Group();
    for (const [lx, lz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 6, 8), fenceMat);
      leg.position.set(lx, 3, lz); t.add(leg);
    }
    const cabin = box(2.6, 2, 2.6, 0x475569, 0, 7, 0); t.add(cabin);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.2, 1.4, 4), new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.8 }));
    roof.position.y = 8.7; roof.rotation.y = Math.PI / 4; roof.castShadow = true; t.add(roof);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 2 }));
    lamp.position.set(0, 6.2, 1.2); t.add(lamp);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2, 9, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false }));
    cone.position.set(0, 6, 5); cone.rotation.x = Math.PI / 2.4; t.add(cone);
    searchlights.push(cone);
    t.position.set(x, 0, z); baseGroup.add(t);
  });

  // Central HQ for the leader
  const hq = new THREE.Group();
  hq.add(box(10, 7, 8, 0x1e293b, 0, 3.5, 0));
  hq.add(box(10.6, 0.5, 8.6, 0xf59e0b, 0, 7.1, 0)); // gold trim
  hq.add(box(6, 2.2, 5, 0x334155, 0, 8.2, 0));      // upper floor
  const roof2 = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2, 4), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5, metalness: 0.4 }));
  roof2.position.y = 10.2; roof2.rotation.y = Math.PI / 4; roof2.castShadow = true; hq.add(roof2);
  // glowing windows
  for (let i = -1; i <= 1; i++) for (const zz of [-4.02, 4.02]) {
    hq.add(box(1.6, 1.2, 0.08, 0xfacc15, i * 3, 4.5, zz, { emissive: 0xfacc15, glow: 0.9 }));
  }
  // flag pole + flag
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 6, 8), fenceMat);
  pole.position.set(0, 12.5, 0); hq.add(pole);
  flagMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, emissive: 0xf59e0b, emissiveIntensity: 0.35 }));
  flagMesh.position.set(1.35, 14.6, 0); hq.add(flagMesh);
  hqBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 2 }));
  hqBeacon.position.set(0, 11.6, 0); hq.add(hqBeacon);
  baseGroup.add(hq);
  const hqLabel = makeLabel(leader ? `👑 ${leader.name} — HQ` : '👑 HQ — القيادة', '#f59e0b');
  hqLabel.position.set(0, 12.5, 0); labelsGroup.add(hqLabel);

  // One hall/barracks per role, in rings around HQ
  const ringR = Math.max(16, groundSize * 0.32);
  roles.forEach((role, i) => {
    const ring = Math.floor(i / 6), idx = i % 6;
    const angle = (idx / Math.max(1, Math.min(6, roles.length - ring * 6))) * Math.PI * 2 + ring * 0.5;
    const r = ringR + ring * 10;
    const x = Math.cos(angle) * r, z = Math.sin(angle) * r;
    const color = roleColor(role);
    const hall = new THREE.Group();
    hall.add(box(7, 3.6, 5.5, 0x273449, 0, 1.8, 0));
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.9, 7.2, 3, 1),
      new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
    roof.rotation.z = Math.PI / 2; roof.rotation.y = Math.PI / 2; roof.position.y = 4.4; roof.castShadow = true; hall.add(roof);
    hall.add(box(7.4, 0.3, 5.9, color, 0, 3.7, 0, { emissive: color, glow: 0.4 }));
    hall.add(box(1.8, 2.4, 0.15, 0x0b1220, 0, 1.2, 2.8)); // door
    hall.position.set(x, 0, z);
    hall.userData.role = role;
    baseGroup.add(hall);
    const lbl = makeLabel(role, '#' + color.toString(16).padStart(6, '0'));
    lbl.position.set(x, 6.4, z); labelsGroup.add(lbl);
  });

  // Soldiers: leader in front of HQ, others in front of their role hall
  const placeSoldier = (agent, x, z) => {
    const isLeader = !!agent.is_leader;
    const { group, beacon } = makeSoldier(agent, roleColor(agent.role), isLeader);
    group.position.set(x, 0, z);
    group.rotation.y = Math.atan2(-x, -z + 0.01);
    baseGroup.add(group);
    const lbl = makeLabel(`${agent.name} • ${agent.role || ''}`, '#' + roleColor(agent.role).toString(16).padStart(6, '0'));
    lbl.position.set(x, 3.1 * (isLeader ? 1.45 : 1), z); labelsGroup.add(lbl);
    soldiers.push({ group, beacon, agent, phase: Math.random() * Math.PI * 2, home: new THREE.Vector3(x, 0, z) });
  };
  if (leader) placeSoldier(leader, 0, 7.5);
  others.forEach(a => {
    const ri = roles.indexOf((a.role || 'Agent').trim());
    const ring = Math.floor(ri / 6), idx = ri % 6;
    const angle = (idx / Math.max(1, Math.min(6, roles.length - ring * 6))) * Math.PI * 2 + ring * 0.5;
    const r = ringR + ring * 10;
    const hx = Math.cos(angle) * r, hz = Math.sin(angle) * r;
    const same = others.filter(o => (o.role || 'Agent').trim() === (a.role || 'Agent').trim());
    const k = same.indexOf(a);
    const off = (k - (same.length - 1) / 2) * 2.2;
    // stand in front of the hall, facing HQ
    const dir = Math.hypot(hx, hz) || 1;
    placeSoldier(a, hx - (hx / dir) * 5 + Math.cos(angle + Math.PI / 2) * off, hz - (hz / dir) * 5 + Math.sin(angle + Math.PI / 2) * off);
  });

  baseGroup.add(labelsGroup);
  scene.add(baseGroup);
  updateStatus(tasks);
  updateStats(agentsList, roles.length, groundSize);
}

function updateStats(agentsList, halls, groundSize) {
  if (!statsEl) return;
  const size = agentsList.length <= 3 ? 'قاعدة صغيرة • small base' : agentsList.length <= 6 ? 'قاعدة بتكبر • growing base' : 'قاعدة كبيرة • large base';
  statsEl.textContent = `${agentsList.length} جندي • ${halls} قاعة • ${size} • مساحة ${groundSize}×${groundSize}`;
}

function updateStatus(tasks) {
  soldiers.forEach(s => {
    const st = agentStatus(s.agent, tasks);
    const c = STATUS_COLOR[st] || 0x64748b;
    s.beacon.material.color.setHex(c); s.beacon.material.emissive.setHex(c);
    s.status = st;
    const ring = s.group.getObjectByName('selRing');
    if (ring) ring.visible = (window.__selectedAgentId === s.agent.id);
  });
  if (hqBeacon) { const p = 1.6 + Math.sin(clock ? clock.elapsedTime * 3 : 0) * 0.8; hqBeacon.material.emissiveIntensity = p; }
}

// Handoff projectile: glowing sphere HQ -> specialist (real logs only)
function fireProjectile(agentId) {
  const s = soldiers.find(x => x.agent.id === agentId);
  if (!s || !scene) return;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  mesh.position.set(0, 12, 0);
  scene.add(mesh);
  projectiles.push({ mesh, from: new THREE.Vector3(0, 12, 0), to: s.home.clone().setY(2.2), t: 0 });
}

function tick() {
  const dt = clock.getDelta(), t = clock.elapsedTime;
  if (controls) controls.update();
  soldiers.forEach(s => {
    if (s.status === 'working') {
      s.group.position.y = Math.abs(Math.sin(t * 3 + s.phase)) * 0.25;
      s.group.position.x = s.home.x + Math.sin(t * 0.7 + s.phase) * 0.5;
      s.group.position.z = s.home.z + Math.cos(t * 0.7 + s.phase) * 0.5;
      s.beacon.scale.setScalar(1 + Math.sin(t * 5 + s.phase) * 0.25);
    } else {
      s.group.position.y = 0;
      s.group.position.x = s.home.x; s.group.position.z = s.home.z;
      s.beacon.scale.setScalar(1);
    }
  });
  if (flagMesh) flagMesh.rotation.y = Math.sin(t * 2) * 0.25;
  searchlights.forEach((c, i) => { c.rotation.y = Math.sin(t * 0.5 + i) * 0.8; });
  projectiles = projectiles.filter(p => {
    p.t += dt / 1.2;
    if (p.t >= 1) { scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); return false; }
    p.mesh.position.lerpVectors(p.from, p.to, p.t);
    p.mesh.position.y += Math.sin(p.t * Math.PI) * 4;
    return true;
  });
  if (hqBeacon) hqBeacon.material.emissiveIntensity = 1.6 + Math.sin(t * 3) * 0.8;
  if (renderer && scene && camera) renderer.render(scene, camera);
}

// Raycast click -> select agent (reuses dashboard selectAgent)
function onClick(e) {
  if (!renderer || !scene) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster(); ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObjects(baseGroup ? baseGroup.children : [], true);
  for (const h of hits) {
    let o = h.object;
    while (o) { if (o.userData && o.userData.agentId != null) { if (window.selectAgent) window.selectAgent(o.userData.agentId); return; } o = o.parent; }
  }
}

window.renderHQ3D = function (tasks, logs) {
  if (!scene) return;
  const agentsList = window.__hqAgents || [];
  const sig = JSON.stringify(agentsList.map(a => [a.id, a.name, a.role, a.is_leader, a.provider, a.model]));
  if (sig !== lastSignature) { lastSignature = sig; buildBase(agentsList, tasks); }
  else updateStatus(tasks);
  // handoff projectile on a NEW log mentioning a specialist (real logs only)
  if (logs && logs.length) {
    const latest = logs[logs.length - 1];
    if (latest && latest.agent_id != null && latest.id !== lastHandoffId) {
      lastHandoffId = latest.id;
      const L = agentsList.find(a => a.is_leader);
      if (L && latest.agent_id !== L.id) fireProjectile(latest.agent_id);
    }
  }
};

// Dashboard calls renderOffice() which sets window.__hqAgents before renderHQ3D;
// hook into it from here too (loadAll -> renderOffice -> renderHQ3D).
// init after DOM is ready (script is a module, deferred by default).
try { init(); } catch (e) { console.error(e); showFallback('⚠️ فشل تحميل مكتبة Three.js من الـ CDN — تأكد من الإنترنت، أو استخدم المكتب 2D اللي تحت. Three.js failed to load from CDN — check your connection, or use the 2D office below.'); }
if (renderer && renderer.domElement) renderer.domElement.addEventListener('click', onClick);
setTimeout(() => { if (!window.__hq3dReady) showFallback('⚠️ مكتبة Three.js ما اتحملتش من الـ CDN — تأكد من الإنترنت، أو استخدم المكتب 2D اللي تحت. Three.js did not load from the CDN — check your connection, or use the 2D office below.'); }, 8000);

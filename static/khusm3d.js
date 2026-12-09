/* Khusm AI Corporation — Premium Corporate Headquarters (Three.js)
 * Isometric office simulation: reception, executive suite, departments, shared facilities.
 * Chibi professional employees — no military assets.
 */
(function () {
  const BRAND = { teal: 0x087f70, navy: 0x10283f, emerald: 0x10b981, wood: 0xc4a574, marble: 0xf0ebe3, warm: 0xf7f8f5 };

  let scene, camera, renderer, clock;
  let labelsContainer = null;
  let commanderPortrait = null;
  let accentLight = null;
  let employeeRigs = new Map();
  let deskSlots = [];
  let loungeSlots = [];
  let deptZones = [];
  let initialized = false;
  let isDragging = false, prevX = 0;
  let camAngle = 0.42, camRadius = 38, camHeight = 22;
  let camTarget = new THREE.Vector3(0, 1.8, 2);
  let desiredCam = null;
  let autoOrbit = true;
  let quality = 'high';
  let stats = { frames: 0, lastFpsAt: 0, fps: 0 };
  let followAgentId = null;
  let diagUiAt = 0;
  const NAV = { xmin: -26, xmax: 26, zmin: -18, zmax: 18 };

  const ENTRY = { x: 0, z: 14.2 };
  const WALK_SPEED = 2.6;

  const HALL_TO_DEPT = {
    'Claims': 'claims',
    'Medical Approvals': 'medical',
    'Call Center': 'call',
    'Provider Network': 'provider',
    'Account Management': 'accounts',
    'Human Resources': 'hr',
    'Pricelist Management': 'pricelist',
    'Research and Development': 'rnd',
    'Software Engineering': 'engineering',
    'Medicard': 'medicard',
    'Executive Office': 'executive',
    'Reception': 'reception',
    'Cafeteria': 'cafeteria',
  };

  const DEPT_LAYOUT = [
    { key: 'claims', label: 'Claims', x: -14, z: 6, color: 0x087f70, desks: 3 },
    { key: 'medical', label: 'Medical Approvals', x: -7, z: 6, color: 0x10b981, desks: 3 },
    { key: 'call', label: 'Call Center', x: 0, z: 6, color: 0x06b6d4, desks: 4 },
    { key: 'provider', label: 'Provider Network', x: 7, z: 6, color: 0x6366f1, desks: 3 },
    { key: 'accounts', label: 'Account Mgmt', x: 14, z: 6, color: 0x8b5cf6, desks: 3 },
    { key: 'hr', label: 'Human Resources', x: -14, z: -2, color: 0xf59e0b, desks: 2 },
    { key: 'pricelist', label: 'Pricelist', x: -7, z: -2, color: 0xeab308, desks: 2 },
    { key: 'rnd', label: 'R&D', x: 0, z: -2, color: 0x14b8a6, desks: 3 },
    { key: 'engineering', label: 'Software Eng.', x: 7, z: -2, color: 0x22c55e, desks: 4 },
    { key: 'medicard', label: 'Medicard', x: 14, z: -2, color: 0xec4899, desks: 3 },
  ];

  function texSign(text, sub, hex) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const ctx = c.getContext('2d');
    const col = '#' + (hex || BRAND.teal).toString(16).padStart(6, '0');
    ctx.fillStyle = '#10283f';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = col;
    ctx.fillRect(0, 0, 8, 128);
    ctx.fillStyle = '#f7f8f5';
    ctx.font = 'bold 34px Segoe UI, sans-serif';
    ctx.fillText((text || 'Department').slice(0, 22), 24, 52);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '18px Segoe UI, sans-serif';
    ctx.fillText((sub || 'Khusm AI').slice(0, 36), 24, 88);
    const t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function texMonitor(title, status, hex) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const ctx = c.getContext('2d');
    const col = '#' + (hex || 0x10b981).toString(16).padStart(6, '0');
  const working = status === 'working';
    ctx.fillStyle = working ? '#0a1628' : '#111827';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = col;
    ctx.font = 'bold 16px monospace';
    ctx.fillText(working ? '● IN PROGRESS' : '☕ BREAK', 14, 28);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText((title || 'Task').slice(0, 26), 14, 58);
    if (working) {
      ctx.fillStyle = 'rgba(16,185,129,0.25)';
      ctx.fillRect(14, 72, 220, 10);
      ctx.fillStyle = col;
      ctx.fillRect(14, 72, 150, 10);
    }
    const t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function addPlant(x, z, scale) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22 * scale, 0.28 * scale, 0.35 * scale, 12),
      new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.8 })
    );
    pot.position.y = 0.18 * scale;
    g.add(pot);
    const foliage = new THREE.Mesh(
      new THREE.SphereGeometry(0.55 * scale, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.65 })
    );
    foliage.position.y = 0.75 * scale;
    g.add(foliage);
    scene.add(g);
  }

  function buildWorkstation(x, z, rotY, accent, deptKey) {
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    grp.rotation.y = rotY;
    const wood = new THREE.MeshStandardMaterial({ color: BRAND.wood, roughness: 0.55, metalness: 0.05 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.75), wood);
    top.position.y = 0.76;
    grp.add(top);
    [-0.7, 0.7].forEach(lx => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.65), metal);
      leg.position.set(lx, 0.37, 0);
      grp.add(leg);
    });
    const monitor = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.38, 0.04),
      metal
    );
    monitor.position.set(0, 1.08, -0.2);
    grp.add(monitor);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.32),
      new THREE.MeshBasicMaterial({ map: texMonitor('Standby', 'idle', accent) })
    );
    face.position.set(0, 0, 0.025);
    monitor.add(face);

    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.5), metal);
    chair.position.set(0, 0.42, 0.55);
    grp.add(chair);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.62, 0.06), metal);
    back.position.set(0, 0.72, 0.78);
    grp.add(back);

    scene.add(grp);
    deskSlots.push({ x, z: z + 0.55, color: accent, screen: face, deptKey });
  }

  function buildGlassPartition(x, z, w, h, rotY) {
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 0.06),
      new THREE.MeshPhysicalMaterial({
        color: 0xb8e0d8, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.1,
        transmission: 0.55, thickness: 0.4,
      })
    );
    glass.position.set(x, h / 2, z);
    glass.rotation.y = rotY;
    scene.add(glass);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.06, 0.1),
      new THREE.MeshStandardMaterial({ color: BRAND.navy, metalness: 0.6, roughness: 0.3 })
    );
    frame.position.set(x, 0.03, z);
    frame.rotation.y = rotY;
    scene.add(frame);
  }

  function buildEnvironment() {
    const floorWood = new THREE.Mesh(
      new THREE.BoxGeometry(56, 0.35, 44),
      new THREE.MeshStandardMaterial({ color: BRAND.wood, roughness: 0.62, metalness: 0.05 })
    );
    floorWood.position.y = -0.18;
    scene.add(floorWood);

    const marble = new THREE.Mesh(
      new THREE.BoxGeometry(14, 0.06, 8),
      new THREE.MeshStandardMaterial({ color: BRAND.marble, roughness: 0.35, metalness: 0.12 })
    );
    marble.position.set(0, 0.02, 16);
    scene.add(marble);

    const wallMat = new THREE.MeshStandardMaterial({ color: BRAND.navy, roughness: 0.75, metalness: 0.15 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(56, 7, 0.5), wallMat);
    back.position.set(0, 3.5, -21);
    scene.add(back);
    [-27.5, 27.5].forEach(wx => {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 44), wallMat);
      side.position.set(wx, 3, 0);
      scene.add(side);
    });

    for (let i = -24; i <= 24; i += 8) {
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(5.5, 2.8),
        new THREE.MeshStandardMaterial({ color: 0x87ceeb, emissive: 0x1e3a5f, emissiveIntensity: 0.35, transparent: true, opacity: 0.65 })
      );
      win.position.set(i, 3.2, -20.7);
      scene.add(win);
    }

    buildGlassPartition(-0.5, 12, 22, 2.6, 0);
    buildGlassPartition(0, 4, 50, 2.4, Math.PI / 2);

    const recepDesk = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 1.0, 1.2),
      new THREE.MeshStandardMaterial({ color: BRAND.teal, roughness: 0.4, metalness: 0.25 })
    );
    recepDesk.position.set(0, 0.5, 14.5);
    scene.add(recepDesk);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 1.2),
      new THREE.MeshBasicMaterial({ map: texSign('Khusm AI Corporation', 'Welcome — استقبال', BRAND.teal) })
    );
    sign.position.set(0, 3.2, 16.2);
    scene.add(sign);

    const exec = new THREE.Group();
    exec.position.set(0, 0, -14);
    const execFloor = new THREE.Mesh(
      new THREE.BoxGeometry(12, 0.12, 8),
      new THREE.MeshStandardMaterial({ color: 0x1a3044, roughness: 0.45, metalness: 0.2 })
    );
    execFloor.position.y = 0.06;
    exec.add(execFloor);
    const ceoDesk = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.85, 1.4), new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.3 }));
    ceoDesk.position.set(0, 0.52, 1.2);
    exec.add(ceoDesk);
    commanderPortrait = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x10283f, emissiveIntensity: 0.4 })
    );
    commanderPortrait.position.set(0, 3.1, -3.2);
    exec.add(commanderPortrait);
    const ceoSign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.5, 0.9),
      new THREE.MeshBasicMaterial({ map: texSign('CEO — Elmistro', 'Executive Office', BRAND.emerald) })
    );
    ceoSign.position.set(0, 2.2, -2.4);
    exec.add(ceoSign);
    scene.add(exec);

    const cafe = new THREE.Group();
    cafe.position.set(22, 0, 4);
    const cafeFloor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.1, 10), new THREE.MeshStandardMaterial({ color: 0x3e2723, roughness: 0.7 }));
    cafeFloor.position.y = 0.05;
    cafe.add(cafeFloor);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 0.9), new THREE.MeshStandardMaterial({ color: 0x5d4037 }));
    counter.position.set(0, 0.55, -3.5);
    cafe.add(counter);
    scene.add(cafe);
    loungeSlots = [
      { x: 20, z: 3 }, { x: 22, z: 2 }, { x: 24, z: 3 }, { x: 21, z: 6 }, { x: 23, z: 5 },
    ];

    const prayer = new THREE.Mesh(
      new THREE.BoxGeometry(8, 0.1, 6),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.8 })
    );
    prayer.position.set(-22, 0.05, -10);
    scene.add(prayer);
    const prayerSign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.5, 0.7),
      new THREE.MeshBasicMaterial({ map: texSign('Prayer Room', 'مصلى', 0x64748b) })
    );
    prayerSign.position.set(-22, 2.2, -7.2);
    scene.add(prayerSign);

    deskSlots = [];
    DEPT_LAYOUT.forEach(d => {
      deptZones.push(d);
      const signMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 0.75),
        new THREE.MeshBasicMaterial({ map: texSign(d.label, 'Department', d.color) })
      );
      signMesh.position.set(d.x, 2.4, d.z - 2.8);
      scene.add(signMesh);
      for (let i = 0; i < d.desks; i++) {
        const ox = (i - (d.desks - 1) / 2) * 1.8;
        buildWorkstation(d.x + ox, d.z + 1.2, Math.PI, d.color, d.key);
      }
    });
    deskSlots.push({ x: -1.5, z: -11.5, color: BRAND.emerald, screen: null, deptKey: 'executive' });
    deskSlots.push({ x: 1.5, z: -11.5, color: BRAND.emerald, screen: null, deptKey: 'executive' });

    buildSharedFacilities();
    [[-20, 15], [20, 15], [-20, -8], [20, -8], [0, 10], [-10, 0], [10, 0]].forEach(([px, pz], i) => addPlant(px, pz, 0.85 + (i % 3) * 0.15));
  }

  function buildSharedFacilities() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.35 });
    [-24, 24].forEach(x => {
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5.5, 1.4), metal);
      shaft.position.set(x, 2.75, 16);
      scene.add(shaft);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 0.5),
        new THREE.MeshBasicMaterial({ map: texSign('Elevator', 'مصعد', BRAND.teal) })
      );
      sign.position.set(x, 3.4, 16.75);
      scene.add(sign);
    });

    const server = new THREE.Mesh(new THREE.BoxGeometry(5, 2.2, 3), metal);
    server.position.set(-24, 1.1, -2);
    scene.add(server);
    const srvSign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 0.6),
      new THREE.MeshBasicMaterial({ map: texSign('Server Room', 'غرفة السيرفرات', 0x334155) })
    );
    srvSign.position.set(-24, 2.6, -0.3);
    scene.add(srvSign);

    const rec = new THREE.Mesh(new THREE.BoxGeometry(7, 0.08, 5), new THREE.MeshStandardMaterial({ color: 0x1e3a5f }));
    rec.position.set(24, 0.05, -10);
    scene.add(rec);
    const ping = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.06, 1.5), new THREE.MeshStandardMaterial({ color: 0x166534 }));
    ping.position.set(24, 0.55, -10);
    scene.add(ping);
    const recSign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 0.6),
      new THREE.MeshBasicMaterial({ map: texSign('Recreation & Ping Pong', 'ترفيه', BRAND.emerald) })
    );
    recSign.position.set(24, 2.2, -8);
    scene.add(recSign);

    const veranda = new THREE.Mesh(new THREE.BoxGeometry(10, 0.1, 4), new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 }));
    veranda.position.set(0, 0.05, -19);
    scene.add(veranda);
    const smoke = new THREE.Mesh(new THREE.BoxGeometry(3, 0.05, 3), new THREE.MeshStandardMaterial({ color: 0x78716c }));
    smoke.position.set(12, 0.05, -18.5);
    scene.add(smoke);

    const sec = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.1, 1.2), new THREE.MeshStandardMaterial({ color: BRAND.navy }));
    sec.position.set(-12, 0.55, 15);
    scene.add(sec);
  }

  function clampNav(x, z) {
    return {
      x: Math.max(NAV.xmin, Math.min(NAV.xmax, x)),
      z: Math.max(NAV.zmin, Math.min(NAV.zmax, z)),
    };
  }

  function createEmployee(agent, idx) {
    const group = new THREE.Group();
    const isLeader = !!agent.is_leader;
    const suitColor = isLeader ? BRAND.navy : [0x10283f, 0x1e3a4f, 0x234e52, 0x374151][idx % 4];
    const accent = isLeader ? BRAND.emerald : (DEPT_LAYOUT[idx % DEPT_LAYOUT.length]?.color || BRAND.teal);
    const skin = new THREE.MeshStandardMaterial({ color: 0xe8b796, roughness: 0.62 });
    const suit = new THREE.MeshStandardMaterial({ color: suitColor, roughness: 0.55, metalness: 0.12 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.25 });

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.55, 24),
      new THREE.MeshBasicMaterial({ color: accent, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    group.add(ring);

    const legs = [];
    [-0.12, 0.12].forEach(x => {
      const leg = new THREE.Group();
      leg.position.set(x, 0.55, 0);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.45, 0.16), suit);
      mesh.position.y = -0.22;
      leg.add(mesh);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.22), new THREE.MeshStandardMaterial({ color: 0x111827 }));
      shoe.position.set(0, -0.44, 0.03);
      leg.add(shoe);
      group.add(leg);
      legs.push(leg);
    });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.22), suit);
    torso.position.y = 0.95;
    group.add(torso);
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.04), accentMat);
    tie.position.set(0, 1.02, 0.12);
    group.add(tie);

    const head = new THREE.Group();
    head.position.y = 1.35;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), skin);
    head.add(skull);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0x2c1810 }));
    hair.position.y = 0.06;
    head.add(hair);
    [-0.08, 0.08].forEach(ex => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
      eye.position.set(ex, 0.02, 0.22);
      head.add(eye);
    });
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 6, 12, Math.PI), new THREE.MeshStandardMaterial({ color: 0x9a3412 }));
    smile.position.set(0, -0.06, 0.22);
    smile.rotation.x = Math.PI;
    head.add(smile);
    group.add(head);

    const armL = new THREE.Group();
    armL.position.set(-0.28, 1.08, 0);
    const armLMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.14), suit);
    armLMesh.position.y = -0.18;
    armL.add(armLMesh);
    group.add(armL);

    const armR = new THREE.Group();
    armR.position.set(0.28, 1.08, 0);
    const armRMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.14), suit);
    armRMesh.position.y = -0.18;
    armR.add(armRMesh);
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.1, 8), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    mug.position.set(0, -0.42, 0.06);
    mug.visible = false;
    armR.add(mug);
    group.add(armR);

    return {
      group, armL, armR, legs, head, mug, ring, accent, isLeader, agent,
      state: agent.status === 'working' ? 'working' : 'break',
      greetTimer: 0, deskIdx: idx, targetPos: new THREE.Vector3(),
    };
  }

  function init() {
    const container = document.getElementById('army3dStage');
    if (!container || typeof THREE === 'undefined' || initialized) return;
    initialized = true;
    labelsContainer = document.getElementById('army3dLabels');
    const w = container.clientWidth || 960;
    const h = container.clientHeight || 540;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe8eef2);
    scene.fog = new THREE.Fog(0xdce7ed, 55, 95);

    camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 200);
    renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low' });
    renderer.setSize(w, h);
    renderer.setPixelRatio(quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = quality === 'ultra' || quality === 'high';
    container.insertBefore(renderer.domElement, container.firstChild);

    scene.add(new THREE.HemisphereLight(0xfff8f0, 0x10283f, 1.1));
    const sun = new THREE.DirectionalLight(0xfff5e6, 1.35);
    sun.position.set(18, 28, 14);
    scene.add(sun);
    accentLight = new THREE.PointLight(BRAND.teal, 0.9, 40);
    accentLight.position.set(0, 8, 8);
    scene.add(accentLight);

    buildEnvironment();

    renderer.domElement.addEventListener('pointerdown', e => { isDragging = true; autoOrbit = false; desiredCam = null; prevX = e.clientX; });
    window.addEventListener('pointerup', () => { isDragging = false; });
    window.addEventListener('pointermove', e => {
      if (!isDragging) return;
      camAngle -= (e.clientX - prevX) * 0.007;
      prevX = e.clientX;
    });
    renderer.domElement.addEventListener('wheel', e => {
      e.preventDefault();
      desiredCam = null;
      camRadius = Math.max(16, Math.min(62, camRadius + e.deltaY * 0.02));
    }, { passive: false });
    window.addEventListener('resize', () => {
      const nw = container.clientWidth || 960;
      const nh = container.clientHeight || 540;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });

    clock = new THREE.Clock();
    animate();
  }

  function focusCamera(preset) {
    autoOrbit = false;
    if (preset === 'ceo' || preset === 'hq') {
      desiredCam = { angle: 0.05, radius: 20, height: 14, target: new THREE.Vector3(0, 2, -13) };
    } else if (preset === 'reception') {
      desiredCam = { angle: 0.2, radius: 22, height: 12, target: new THREE.Vector3(0, 1.5, 14) };
    } else if (preset === 'break' || preset === 'cafeteria') {
      desiredCam = { angle: 0.9, radius: 18, height: 11, target: new THREE.Vector3(22, 1.2, 4) };
    } else if (preset === 'prayer') {
      desiredCam = { angle: -0.75, radius: 17, height: 10, target: new THREE.Vector3(-22, 1, -10) };
    } else if (preset === 'overview') {
      autoOrbit = true;
      desiredCam = { angle: 0.42, radius: 38, height: 22, target: new THREE.Vector3(0, 1.8, 2) };
    } else {
      autoOrbit = true;
      desiredCam = { angle: 0.42, radius: 38, height: 22, target: new THREE.Vector3(0, 1.8, 2) };
    }
  }

  function setCommanderAvatar(url) {
    const mesh = commanderPortrait;
    if (!mesh || !url) return;
    new THREE.TextureLoader().load(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), tex => {
      mesh.material = new THREE.MeshBasicMaterial({ map: tex });
    });
  }

  function setHallTheme(hexColor) {
    if (!accentLight) return;
    const c = parseInt(String(hexColor || '#087F70').replace('#', ''), 16) || BRAND.teal;
    accentLight.color.setHex(c);
  }

  function hallToDept(hallName) {
    if (!hallName) return null;
    if (HALL_TO_DEPT[hallName]) return HALL_TO_DEPT[hallName];
    const lower = hallName.toLowerCase();
    const hit = Object.keys(HALL_TO_DEPT).find(k => k.toLowerCase() === lower || lower.includes(k.toLowerCase().split(' ')[0]));
    return hit ? HALL_TO_DEPT[hit] : null;
  }

  function pickDesk(agent) {
    const deptKey = hallToDept(agent.hall_name) || DEPT_LAYOUT[(agent.hall_id || agent.id) % DEPT_LAYOUT.length]?.key;
    const pool = deskSlots.filter(s => s.deptKey === deptKey);
    if (pool.length) return pool[(agent.id || 0) % pool.length];
    const zone = DEPT_LAYOUT.find(d => d.key === deptKey) || DEPT_LAYOUT[0];
    return { x: zone.x, z: zone.z + 1.75, color: zone.color, screen: null, deptKey };
  }

  function shouldBeWorking(agent) {
    return !!(agent.is_leader || agent._force_work || agent.status === 'working');
  }

  function resolveDestination(agent, loungeIdx) {
    const working = shouldBeWorking(agent);
    if (agent.is_leader) {
      return { x: 0, z: -12.5, rot: 0, activity: 'working', slot: null };
    }
    if (!working) {
      const ls = loungeSlots[loungeIdx % loungeSlots.length];
      return { x: ls.x, z: ls.z, rot: Math.PI, activity: 'break', slot: null };
    }
    const desk = pickDesk(agent);
    return { x: desk.x, z: desk.z, rot: Math.PI, activity: 'working', slot: desk };
  }

  function updateDeskMonitor(slot, agent, working) {
    if (!slot || !slot.screen) return;
    const t = texMonitor(
      agent.current_task || agent.job_title || agent.role || 'Focus work',
      working ? 'working' : 'idle',
      slot.color || BRAND.teal
    );
    slot.screen.material = new THREE.MeshBasicMaterial({ map: t });
  }

  function syncEmployees(agents) {
    if (!initialized) init();
    if (!scene) return;
    employeeRigs.forEach(r => scene.remove(r.group));
    employeeRigs.clear();
    if (labelsContainer) labelsContainer.innerHTML = '';

    let loungeIdx = 0;
    agents.forEach((a, i) => {
      const rig = createEmployee(a, i);
      const dest = resolveDestination(a, loungeIdx);
      if (dest.activity === 'break') loungeIdx++;
      const working = dest.activity === 'working';
      updateDeskMonitor(dest.slot, a, working);

      rig.targetPos.set(dest.x, 0, dest.z);
      rig.faceRot = dest.rot;
      rig.activity = dest.activity;
      rig.state = 'walking';
      rig.mug.visible = dest.activity === 'break';
      rig.group.position.set(ENTRY.x, 0, ENTRY.z);
      rig.group.rotation.y = Math.atan2(dest.x - ENTRY.x, dest.z - ENTRY.z);
      scene.add(rig.group);

      if (labelsContainer) {
        const el = document.createElement('div');
        el.className = 'employee-label';
        el.id = 'emp-label-' + a.id;
        const title = a.job_title || a.rank || a.role || 'Employee';
        el.innerHTML = `<div class="greet-bubble" id="emp-bubble-${a.id}">مرحباً! Welcome 👋</div>
          <div class="s-name">${a.is_leader ? '⭐ ' : ''}${escHtml(a.name)} · ${escHtml(title)}</div>`;
        el.onclick = () => {
          if (window.openEmployeeProfile) window.openEmployeeProfile(a.id);
          else if (window.openAgentModal) window.openAgentModal(a.id);
        };
        labelsContainer.appendChild(el);
        rig.labelEl = el;
        rig.bubbleEl = document.getElementById('emp-bubble-' + a.id);
      }
      employeeRigs.set(a.id, rig);
    });
  }

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function triggerGreeting(agentIds, message) {
    employeeRigs.forEach((rig, id) => {
      if (rig.isLeader) return;
      if (!agentIds || agentIds.includes(id)) {
        rig.state = 'greeting';
        rig.greetTimer = 2.4;
        rig.mug.visible = false;
        if (rig.bubbleEl) {
          rig.bubbleEl.textContent = message || 'Good morning! 👋';
          rig.bubbleEl.classList.add('show');
        }
      }
    });
  }

  function setQuality(preset) {
    quality = preset || 'high';
    if (renderer) {
      renderer.setPixelRatio(quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, preset === 'ultra' ? 2 : 1.5));
    }
  }

  function followEmployee(agentId) {
    followAgentId = agentId;
    autoOrbit = false;
    desiredCam = null;
  }

  function getDiagnostics() {
    return {
      fps: Math.round(stats.fps),
      quality,
      active_characters: employeeRigs.size,
      draw_calls: renderer?.info?.render?.calls,
      triangles: renderer?.info?.render?.triangles,
    };
  }

  function animate() {
    requestAnimationFrame(animate);
    if (!renderer || !scene || !camera) return;
    const dt = clock.getDelta();
    const t = clock.getElapsedTime();
    stats.frames++;
    if (t - stats.lastFpsAt >= 1) {
      stats.fps = stats.frames / (t - stats.lastFpsAt || 1);
      stats.frames = 0;
      stats.lastFpsAt = t;
    }

    if (desiredCam) {
      camAngle = THREE.MathUtils.lerp(camAngle, desiredCam.angle, 0.06);
      camRadius = THREE.MathUtils.lerp(camRadius, desiredCam.radius, 0.06);
      camHeight = THREE.MathUtils.lerp(camHeight, desiredCam.height, 0.06);
      camTarget.lerp(desiredCam.target, 0.06);
    } else if (autoOrbit && !isDragging && !followAgentId) {
      camAngle += dt * 0.045;
    }

    if (followAgentId && employeeRigs.has(followAgentId)) {
      const g = employeeRigs.get(followAgentId).group;
      const p = g.position;
      camTarget.lerp(new THREE.Vector3(p.x, 1.5, p.z), 0.08);
      camRadius = THREE.MathUtils.lerp(camRadius, 14, 0.05);
    }

    camera.position.x = camTarget.x + Math.sin(camAngle) * camRadius;
    camera.position.z = camTarget.z + Math.cos(camAngle) * camRadius;
    camera.position.y = camHeight;
    camera.lookAt(camTarget);

    const w = renderer.domElement.clientWidth;
    const h = renderer.domElement.clientHeight;

    employeeRigs.forEach(rig => {
      const tp = rig.targetPos;
      const c = clampNav(tp.x, tp.z);
      const px = rig.group.position.x;
      const pz = rig.group.position.z;
      const dx = c.x - px;
      const dz = c.z - pz;
      const dist = Math.hypot(dx, dz);

      if (rig.state === 'walking' && dist > 0.35) {
        const step = Math.min(dist, WALK_SPEED * dt);
        rig.group.position.x += (dx / dist) * step;
        rig.group.position.z += (dz / dist) * step;
        rig.group.rotation.y = Math.atan2(dx, dz);
        rig.legs.forEach((leg, li) => {
          leg.rotation.x = Math.sin(clock.getElapsedTime() * 9 + li * Math.PI) * 0.55;
        });
      } else if (rig.state === 'walking') {
        rig.group.position.x = c.x;
        rig.group.position.z = c.z;
        rig.group.rotation.y = rig.faceRot ?? Math.PI;
        rig.state = rig.activity || 'working';
        rig.legs.forEach(leg => { leg.rotation.x = 0; });
      } else if (dist > 0.5 && rig.state !== 'greeting') {
        rig.state = 'walking';
      }

      if (rig.state === 'greeting') {
        rig.greetTimer -= dt;
        rig.armR.rotation.x = THREE.MathUtils.lerp(rig.armR.rotation.x, -1.6, 0.18);
        rig.armR.rotation.z = 0.35;
        if (rig.greetTimer <= 0) {
          rig.state = rig.activity === 'break' ? 'break' : 'working';
          rig.mug.visible = rig.state === 'break';
          if (rig.bubbleEl) rig.bubbleEl.classList.remove('show');
        }
      } else if (rig.state === 'break') {
        const sip = Math.max(0, Math.sin(t * 1.5 + rig.deskIdx));
        rig.armR.rotation.x = -0.75 - sip * 0.6;
        rig.armR.rotation.z = 0.12;
        rig.mug.visible = true;
      } else if (rig.isLeader) {
        rig.armR.rotation.x = -0.3 + Math.sin(t * 1.2) * 0.08;
        rig.armL.rotation.x = -0.25;
      } else {
        rig.armR.rotation.x = -0.65 + Math.sin(t * 5.5) * 0.12;
        rig.armL.rotation.x = -0.6 + Math.cos(t * 5.5) * 0.1;
        rig.mug.visible = false;
      }

      if (rig.labelEl) {
        const pos = new THREE.Vector3();
        rig.group.getWorldPosition(pos);
        pos.y += 1.55;
        pos.project(camera);
        const x = (pos.x * 0.5 + 0.5) * w;
        const y = (-pos.y * 0.5 + 0.5) * h;
        if (pos.z < 1) {
          rig.labelEl.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
          rig.labelEl.style.display = 'block';
        } else {
          rig.labelEl.style.display = 'none';
        }
      }
    });

    if (t - diagUiAt > 0.5) {
      diagUiAt = t;
      const el = document.getElementById('hqDiagnostics');
      if (el) {
        const d = getDiagnostics();
        el.textContent = `FPS ${d.fps} · ${d.quality} · ${d.active_characters} staff · △${d.triangles || '—'}`;
      }
    }

    renderer.render(scene, camera);
  }

  const api = {
    init, syncEmployees, triggerGreeting, setCommanderAvatar, setCeoAvatar: setCommanderAvatar,
    setHallTheme, focusCamera, setQuality, getDiagnostics, followEmployee,
    syncSoldiers: syncEmployees, triggerSalute: triggerGreeting,
  };
  window.Khusm3D = api;
  window.Army3D = api;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => init());
  } else {
    init();
  }
})();
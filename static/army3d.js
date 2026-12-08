/* AI ARMY 3D — MEGA MILITARY COMMAND BASE (30 Tactical Desks + Grand Supreme Commander Desk + 3D Weapons & Armory) */
(function () {
  let scene, camera, renderer, clock;
  let radarDish = null;
  let gridHelper = null;
  let accentLight = null;
  let commanderScreenMesh = null;
  let soldierRigs = new Map();
  let deskSlots = []; // 30 permanent desk coordinates [{x, z, color}]
  let labelsContainer = null;
  let isDragging = false, prevX = 0, camAngle = 0.28, camRadius = 27.5, camHeight = 15.5;
  let autoOrbit = true;
  let dataPulses = [];
  let initialized = false;

  const SECTOR_COLORS = [0xf59e0b, 0x06b6d4, 0x22c55e, 0xa855f7];
  const UNIFORM_COLORS = [0x355e3b, 0x2b4560, 0x425638, 0x3b4958, 0x4f5d3a, 0x2e4053];

  function createRifleMesh(accentColor) {
    const rifle = new THREE.Group();
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 });
    const glowMat = new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.7 });

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.15, 8), gunMat);
    barrel.rotation.z = Math.PI / 2;
    rifle.add(barrel);

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.09), gunMat);
    receiver.position.set(-0.1, -0.02, 0);
    rifle.add(receiver);

    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), gunMat);
    stock.position.set(-0.46, -0.04, 0);
    rifle.add(stock);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.24, 0.07), glowMat);
    mag.position.set(0.02, -0.16, 0);
    mag.rotation.z = 0.22;
    rifle.add(mag);

    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 8), glowMat);
    scope.rotation.z = Math.PI / 2;
    scope.position.set(-0.06, 0.1, 0);
    rifle.add(scope);

    return rifle;
  }

  function createTacticalDesk(x, z, accentColor) {
    const desk = new THREE.Group();
    desk.position.set(x, 0, z);

    const deskMat = new THREE.MeshStandardMaterial({ color: 0x1e2a38, metalness: 0.5, roughness: 0.4 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.4 });
    const glowMat = new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.55, roughness: 0.2 });

    // Desk tabletop
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.1, 0.9), deskMat);
    top.position.y = 0.88;
    desk.add(top);

    // Glowing front accent bar
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.87, 0.05, 0.05), glowMat);
    trim.position.set(0, 0.88, -0.45);
    desk.add(trim);

    // Legs
    [-0.82, 0.82].forEach(lx => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.86, 0.78), legMat);
      leg.position.set(lx, 0.43, 0);
      desk.add(leg);
    });

    // Dual Hologram Monitors (angled slightly inward)
    [-0.42, 0.42].forEach((mx, idx) => {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.08), legMat);
      stand.position.set(mx, 1.05, -0.22);
      desk.add(stand);

      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.42, 0.04), glowMat);
      screen.position.set(mx, 1.32, -0.22);
      screen.rotation.y = idx === 0 ? 0.14 : -0.14;
      desk.add(screen);
    });

    // Keyboard
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.04, 0.2), legMat);
    kb.position.set(0, 0.95, 0.18);
    desk.add(kb);

    // Tactical Chair behind desk
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.58), legMat);
    seat.position.set(0, 0.52, 0.85);
    desk.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.72, 0.08), legMat);
    back.position.set(0, 0.88, 1.12);
    desk.add(back);
    const chairPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.18, 0.5, 8), legMat);
    chairPost.position.set(0, 0.25, 0.85);
    desk.add(chairPost);

    // Side Weapon Stand + 3D Assault Rifle mounted right on the desk!
    const rifle = createRifleMesh(accentColor);
    rifle.position.set(0.98, 0.85, 0.0);
    rifle.rotation.z = 1.35;
    desk.add(rifle);

    scene.add(desk);
  }

  function createArmoryRack(x, z, rotY) {
    const armory = new THREE.Group();
    armory.position.set(x, 0, z);
    armory.rotation.y = rotY;

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.35 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.8, 0.25), frameMat);
    back.position.y = 1.4;
    armory.add(back);

    const header = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.18, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.55 })
    );
    header.position.y = 2.85;
    armory.add(header);

    // 6 Mounted 3D Rifles
    for (let i = 0; i < 6; i++) {
      const r = createRifleMesh(i % 2 === 0 ? 0x22c55e : 0xf59e0b);
      r.scale.setScalar(1.35);
      r.position.set(-2.2 + i * 0.88, 1.45, 0.28);
      r.rotation.z = Math.PI / 2;
      armory.add(r);
    }

    // Stacked Military Ammo Crates beside rack
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.7, metalness: 0.2 });
    [[-3.6, 0.4, 0.4], [-3.6, 1.2, 0.4], [3.6, 0.4, 0.4]].forEach(([cx, cy, cz]) => {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.78, 0.8), crateMat);
      crate.position.set(cx, cy, cz);
      armory.add(crate);
    });

    scene.add(armory);
  }

  function buildGrandCommanderHQ() {
    const hq = new THREE.Group();
    hq.position.set(0, 0, -12.8);

    const stageMat = new THREE.MeshStandardMaterial({ color: 0x162030, metalness: 0.55, roughness: 0.35 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.45, metalness: 0.75, roughness: 0.2 });
    const holoMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.55, roughness: 0.15 });

    // Double-tier elevated armored stage
    const tier1 = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.45, 6.2), stageMat);
    tier1.position.y = 0.22;
    hq.add(tier1);
    const tier2 = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.45, 5.0), stageMat);
    tier2.position.y = 0.68;
    hq.add(tier2);

    // Front Gold Command Steps
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.24, 1.0), goldMat);
    step.position.set(0, 0.12, 3.4);
    hq.add(step);

    // HUGE U-Shaped Executive Supreme Commander Desk
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.6, roughness: 0.3 });
    const mainDesk = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.05, 1.2), deskMat);
    mainDesk.position.set(0, 1.42, 0.8);
    hq.add(mainDesk);
    [-2.4, 2.4].forEach(sx => {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.05, 2.6), deskMat);
      wing.position.set(sx, 1.42, -0.4);
      hq.add(wing);
    });
    const goldStrip = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.08, 0.08), goldMat);
    goldStrip.position.set(0, 1.92, 1.42);
    hq.add(goldStrip);

    // 3 Panoramic Curved Holographic War-Room Screens on Commander Desk
    [-1.75, 0, 1.75].forEach((sx, i) => {
      const scr = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.85, 0.06), holoMat);
      scr.position.set(sx, 2.45, 0.55);
      scr.rotation.y = i === 0 ? 0.28 : (i === 2 ? -0.28 : 0);
      hq.add(scr);
    });

    // Commander High-Back Executive Throne Chair
    const throne = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.65, 0.25), deskMat);
    throne.position.set(0, 1.85, -0.8);
    hq.add(throne);

    // Elevated Commander Portrait Hologram Frame (facing forward toward camera!)
    const pFrame = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.1, 0.16), goldMat);
    pFrame.position.set(0, 3.9, -2.1);
    hq.add(pFrame);

    commanderScreenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.85, 2.85),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x1e293b, emissiveIntensity: 0.5 })
    );
    commanderScreenMesh.position.set(0, 3.9, -2.01);
    hq.add(commanderScreenMesh);

    scene.add(hq);
  }

  function buildBaseEnvironment() {
    // Massive Armored Command Hall Floor (42m x 36m)
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(42, 0.4, 36),
      new THREE.MeshStandardMaterial({ color: 0x0e1622, roughness: 0.82, metalness: 0.22 })
    );
    floor.position.y = -0.2;
    scene.add(floor);

    gridHelper = new THREE.GridHelper(40, 40, 0x22c55e, 0x1e293b);
    gridHelper.position.y = 0.01;
    scene.add(gridHelper);

    // Fortified Bunker Perimeter Walls (Back, Left, Right)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x141e2c, roughness: 0.7, metalness: 0.35 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(42, 6.5, 0.6), wallMat);
    backWall.position.set(0, 3.25, -17.8);
    scene.add(backWall);

    [-20.8, 20.8].forEach(wx => {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 5.2, 36), wallMat);
      sideWall.position.set(wx, 2.6, 0);
      scene.add(sideWall);
    });

    // Grand Supreme Commander HQ
    buildGrandCommanderHQ();

    // 30 Permanent 3D Tactical Workstations (5 rows x 6 columns)
    deskSlots = [];
    const cols = 6;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Wide center aisle between col 2 and col 3
        const x = (c - 2.5) * 4.4 + (c >= 3 ? 1.2 : -1.2);
        const z = -5.5 + r * 4.4;
        const color = SECTOR_COLORS[(r + c) % SECTOR_COLORS.length];
        createTacticalDesk(x, z, color);
        deskSlots.push({ x, z, color });
      }
    }

    // 2 Large Illuminated 3D Armory Weapon Racks (Left & Right Flanks)
    createArmoryRack(-18.2, -3.5, Math.PI / 2);
    createArmoryRack(18.2, -3.5, -Math.PI / 2);

    // Rotating Radar Tower (Back-Right)
    const tower = new THREE.Group();
    tower.position.set(16.5, 0, -14.2);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.4, 5.5, 12),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 })
    );
    mast.position.y = 2.75;
    tower.add(mast);
    radarDish = new THREE.Mesh(
      new THREE.ConeGeometry(1.3, 0.7, 16, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.35, wireframe: true })
    );
    radarDish.position.y = 5.7;
    radarDish.rotation.z = Math.PI / 3;
    tower.add(radarDish);
    scene.add(tower);

    // Flying Tactical Data Orbs between Commander HQ and Desks
    for (let i = 0; i < 8; i++) {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 10, 10),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x22c55e : 0xf59e0b })
      );
      scene.add(orb);
      dataPulses.push({ mesh: orb, slotIdx: (i * 3) % 30, phase: i * 0.9 });
    }
  }

  function createSoldierRig(agent, idx) {
    const group = new THREE.Group();
    const isLeader = !!agent.is_leader;
    const baseColor = isLeader ? 0x3b4a2f : UNIFORM_COLORS[idx % UNIFORM_COLORS.length];
    const accentColor = isLeader ? 0xf59e0b : 0x22c55e;

    const armorMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.45, metalness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.4 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a78b, roughness: 0.65 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.45 });

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.76, 28),
      new THREE.MeshBasicMaterial({ color: accentColor, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    group.add(ring);

    [-0.17, 0.17].forEach(x => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.75, 0.24), armorMat);
      leg.position.set(x, 0.45, 0);
      group.add(leg);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.32), darkMat);
      boot.position.set(x, 0.08, 0.04);
      group.add(boot);
    });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.34), armorMat);
    torso.position.y = 1.22;
    group.add(torso);
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.46, 0.38), darkMat);
    vest.position.y = 1.26;
    group.add(vest);
    const rankBar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.4), accentMat);
    rankBar.position.y = 1.38;
    group.add(rankBar);

    const headGroup = new THREE.Group();
    headGroup.position.y = 1.82;
    headGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skinMat));
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), armorMat);
    helmet.position.y = 0.06;
    headGroup.add(helmet);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.12), accentMat);
    visor.position.set(0, 0.04, 0.17);
    headGroup.add(visor);
    group.add(headGroup);

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.42, 1.52, 0);
    const lMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.68, 0.2), armorMat);
    lMesh.position.y = -0.3;
    leftArm.add(lMesh);
    group.add(leftArm);

    const rightUpper = new THREE.Group();
    rightUpper.position.set(0.42, 1.52, 0);
    const rUpperMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.2), armorMat);
    rUpperMesh.position.y = -0.16;
    rightUpper.add(rUpperMesh);
    const rightLower = new THREE.Group();
    rightLower.position.set(0, -0.34, 0);
    const rLowerMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.18), armorMat);
    rLowerMesh.position.y = -0.15;
    rightLower.add(rLowerMesh);
    const rHand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.14), skinMat);
    rHand.position.y = -0.34;
    rightLower.add(rHand);
    rightUpper.add(rightLower);
    group.add(rightUpper);

    // Back-slung 3D Rifle on soldier
    const rifle = createRifleMesh(accentColor);
    rifle.position.set(0, 1.25, -0.24);
    rifle.rotation.z = 0.65;
    group.add(rifle);

    return { group, rightUpper, rightLower, leftArm, head: headGroup, ring, accentColor, state: 'working', saluteTimer: 0, agent };
  }

  function init() {
    const container = document.getElementById('army3dStage');
    if (!container || typeof THREE === 'undefined' || initialized) return;
    initialized = true;

    labelsContainer = document.getElementById('army3dLabels');
    const w = container.clientWidth || 960;
    const h = container.clientHeight || 540;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070c14);
    scene.fog = new THREE.FogExp2(0x070c14, 0.012);

    camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 160);
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.insertBefore(renderer.domElement, container.firstChild);

    // Bright Crisp Multi-Directional Lighting
    scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.95));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(14, 24, 16);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimLight.position.set(-16, 14, -14);
    scene.add(rimLight);
    accentLight = new THREE.PointLight(0xf59e0b, 1.5, 28);
    accentLight.position.set(0, 7, -11);
    scene.add(accentLight);

    buildBaseEnvironment();

    renderer.domElement.addEventListener('pointerdown', e => { isDragging = true; autoOrbit = false; prevX = e.clientX; });
    window.addEventListener('pointerup', () => { isDragging = false; });
    window.addEventListener('pointermove', e => {
      if (!isDragging) return;
      camAngle -= (e.clientX - prevX) * 0.008;
      prevX = e.clientX;
    });
    renderer.domElement.addEventListener('wheel', e => {
      e.preventDefault();
      camRadius = Math.max(12, Math.min(44, camRadius + e.deltaY * 0.015));
    }, { passive: false });

    window.addEventListener('resize', () => {
      if (!container || !renderer) return;
      const nw = container.clientWidth || 960;
      const nh = container.clientHeight || 540;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });

    clock = new THREE.Clock();
    animate();
  }

  function setCommanderAvatar(url) {
    if (!commanderScreenMesh || !url || typeof THREE === 'undefined') return;
    new THREE.TextureLoader().load(url + '?t=' + Date.now(), tex => {
      commanderScreenMesh.material = new THREE.MeshBasicMaterial({ map: tex });
      commanderScreenMesh.material.needsUpdate = true;
    });
  }

  function setHallTheme(hexColor) {
    if (!initialized) return;
    const c = parseInt(String(hexColor || '#22c55e').replace('#', ''), 16) || 0x22c55e;
    if (accentLight) accentLight.color.setHex(c);
    if (gridHelper && scene) {
      scene.remove(gridHelper);
      gridHelper = new THREE.GridHelper(40, 40, c, 0x1e293b);
      gridHelper.position.y = 0.01;
      scene.add(gridHelper);
    }
  }

  function syncSoldiers(agents) {
    if (!initialized) init();
    if (!scene) return;

    soldierRigs.forEach(r => scene.remove(r.group));
    soldierRigs.clear();
    if (labelsContainer) labelsContainer.innerHTML = '';

    agents.forEach((a, i) => {
      const rig = createSoldierRig(a, i);
      const slot = deskSlots[i % deskSlots.length] || { x: 0, z: 0 };
      rig.group.position.set(slot.x, 0, slot.z + 0.68);
      rig.group.rotation.y = Math.PI; // Facing desk monitors & Grand Commander HQ
      scene.add(rig.group);

      if (labelsContainer) {
        const el = document.createElement('div');
        el.className = 'soldier-label';
        el.id = 's-label-' + a.id;
        el.innerHTML = `<div class="salute-bubble" id="s-bubble-${a.id}">أمرك يا فندم! 🫡</div>
                        <div class="s-name">${a.is_leader ? '⭐ ' : ''}${a.rank || 'Captain'} ${a.name}</div>`;
        el.onclick = () => { if (window.openAgentModal) window.openAgentModal(a.id); };
        labelsContainer.appendChild(el);
        rig.labelEl = el;
        rig.bubbleEl = document.getElementById('s-bubble-' + a.id);
      }
      soldierRigs.set(a.id, rig);
    });
  }

  function triggerSalute(agentIds = null, message = 'أمرك يا فندم! 🫡') {
    soldierRigs.forEach((rig, id) => {
      if (!agentIds || agentIds.includes(id)) {
        rig.state = 'salute';
        rig.saluteTimer = 2.8;
        if (rig.bubbleEl) {
          rig.bubbleEl.textContent = message;
          rig.bubbleEl.classList.add('show');
        }
      }
    });
  }

  function animate() {
    requestAnimationFrame(animate);
    if (!renderer || !scene || !camera) return;
    const dt = clock.getDelta();
    const t = clock.getElapsedTime();

    if (autoOrbit && !isDragging) camAngle += dt * 0.1;
    camera.position.x = Math.sin(camAngle) * camRadius;
    camera.position.z = Math.cos(camAngle) * camRadius;
    camera.position.y = camHeight;
    camera.lookAt(0, 1.5, -2.5);

    if (radarDish) radarDish.rotation.y += dt * 1.6;
    dataPulses.forEach(p => {
      const slot = deskSlots[p.slotIdx];
      if (!slot) return;
      const u = (Math.sin(t * 1.3 + p.phase) + 1) * 0.5;
      p.mesh.position.set(slot.x * u, 1.4 + Math.sin(u * Math.PI) * 2.8, -12.0 + (slot.z + 12.0) * u);
    });

    const w = renderer.domElement.clientWidth;
    const h = renderer.domElement.clientHeight;

    soldierRigs.forEach(rig => {
      if (rig.state === 'salute') {
        rig.saluteTimer -= dt;
        rig.rightUpper.rotation.x = THREE.MathUtils.lerp(rig.rightUpper.rotation.x, -2.35, 0.22);
        rig.rightUpper.rotation.z = THREE.MathUtils.lerp(rig.rightUpper.rotation.z, 0.45, 0.22);
        rig.rightLower.rotation.x = THREE.MathUtils.lerp(rig.rightLower.rotation.x, -1.15, 0.22);
        rig.rightLower.rotation.z = THREE.MathUtils.lerp(rig.rightLower.rotation.z, -0.55, 0.22);
        rig.ring.material.color.setHex(0xf59e0b);
        rig.ring.scale.setScalar(1.0 + Math.sin(t * 10) * 0.12);
        if (rig.saluteTimer <= 0) {
          rig.state = 'working';
          if (rig.bubbleEl) rig.bubbleEl.classList.remove('show');
        }
      } else {
        rig.rightUpper.rotation.x = THREE.MathUtils.lerp(rig.rightUpper.rotation.x, -0.7 + Math.sin(t * 6) * 0.14, 0.12);
        rig.rightUpper.rotation.z = THREE.MathUtils.lerp(rig.rightUpper.rotation.z, 0, 0.12);
        rig.rightLower.rotation.x = THREE.MathUtils.lerp(rig.rightLower.rotation.x, -0.55, 0.12);
        rig.rightLower.rotation.z = THREE.MathUtils.lerp(rig.rightLower.rotation.z, 0, 0.12);
        rig.leftArm.rotation.x = -0.7 + Math.cos(t * 6) * 0.14;
        rig.ring.material.color.setHex(rig.accentColor);
        rig.ring.scale.setScalar(1.0);
      }

      if (rig.labelEl) {
        const pos = new THREE.Vector3();
        rig.group.getWorldPosition(pos);
        pos.y += 2.4;
        pos.project(camera);
        const x = (pos.x * 0.5 + 0.5) * w;
        const y = (-pos.y * 0.5 + 0.5) * h;
        rig.labelEl.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
        rig.labelEl.style.display = pos.z < 1 ? 'block' : 'none';
      }
    });

    renderer.render(scene, camera);
  }

  window.Army3D = { init, syncSoldiers, triggerSalute, setCommanderAvatar, setHallTheme };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => init());
  } else {
    init();
  }
})();

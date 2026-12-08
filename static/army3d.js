/* AI ARMY 3D — Interactive Three.js Military Command Base + Articulated 3D Soldiers + Military Salute */
(function () {
  let scene, camera, renderer, clock;
  let radarDish = null;
  let gridHelper = null;
  let accentLight = null;
  let commanderScreenMesh = null;
  let soldierRigs = new Map(); // agentId -> { group, rightUpper, rightLower, leftArm, head, ring, state, saluteTimer, agent }
  let labelsContainer = null;
  let isDragging = false, prevX = 0, camAngle = 0.25, camRadius = 14.5, camHeight = 7.2;
  let autoOrbit = true;
  let dataPulses = [];
  let initialized = false;

  const UNIFORM_COLORS = [0x2f4f3e, 0x2a3f54, 0x3b4d3b, 0x36454f, 0x4a5538, 0x2c3e50];

  function createSoldierRig(agent, idx) {
    const group = new THREE.Group();
    const isLeader = !!agent.is_leader;
    const baseColor = isLeader ? 0x3b4a2f : UNIFORM_COLORS[idx % UNIFORM_COLORS.length];
    const accentColor = isLeader ? 0xf59e0b : 0x22c55e;

    const armorMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.45, metalness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.4 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a78b, roughness: 0.65 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentColor, emissive: accentColor, emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.6
    });

    // Glowing tactical base ring
    const ringGeo = new THREE.RingGeometry(0.55, 0.72, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: accentColor, side: THREE.DoubleSide, transparent: true, opacity: 0.75 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    group.add(ring);

    // Legs & Boots
    [-0.17, 0.17].forEach(x => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.75, 0.24), armorMat);
      leg.position.set(x, 0.45, 0);
      group.add(leg);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.32), darkMat);
      boot.position.set(x, 0.08, 0.04);
      group.add(boot);
    });

    // Torso + Tactical Vest + Rank Stripe
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.34), armorMat);
    torso.position.y = 1.22;
    group.add(torso);

    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.46, 0.38), darkMat);
    vest.position.y = 1.26;
    group.add(vest);

    const rankBar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.4), accentMat);
    rankBar.position.y = 1.38;
    group.add(rankBar);

    // Head + Tactical Helmet + Glowing Visor
    const headGroup = new THREE.Group();
    headGroup.position.y = 1.82;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skinMat);
    headGroup.add(head);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), armorMat);
    helmet.position.y = 0.06;
    headGroup.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.12), accentMat);
    visor.position.set(0, 0.04, 0.17);
    headGroup.add(visor);
    group.add(headGroup);

    // Left Arm (simple pivot at shoulder)
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.42, 1.52, 0);
    const lMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.68, 0.2), armorMat);
    lMesh.position.y = -0.3;
    leftArm.add(lMesh);
    group.add(leftArm);

    // Articulated Right Arm (Upper + Lower elbow pivot for crisp Military Salute!)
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

    // 3D Tactical Rifle slung across the soldier's back/side
    const rifle = new THREE.Group();
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.8, roughness: 0.25 });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 8), gunMat);
    barrel.rotation.z = Math.PI / 2;
    rifle.add(barrel);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.08), gunMat);
    body.position.set(-0.08, -0.02, 0);
    rifle.add(body);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.06), accentMat);
    mag.position.set(0.02, -0.14, 0);
    mag.rotation.z = 0.2;
    rifle.add(mag);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.2, 8), accentMat);
    scope.rotation.z = Math.PI / 2;
    scope.position.set(-0.05, 0.08, 0);
    rifle.add(scope);
    rifle.position.set(0, 1.25, -0.24);
    rifle.rotation.z = 0.65;
    group.add(rifle);

    // 3D Tactical Workstation Desk + Glowing Hologram Monitor in front of each soldier
    const desk = new THREE.Group();
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x182230, metalness: 0.55, roughness: 0.4 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.52), deskMat);
    top.position.set(0, 0.86, 0.68);
    desk.add(top);
    [-0.48, 0.48].forEach(lx => {
      const dLeg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.84, 0.44), darkMat);
      dLeg.position.set(lx, 0.42, 0.68);
      desk.add(dLeg);
    });
    const monitorStand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.08), darkMat);
    monitorStand.position.set(0, 1.0, 0.8);
    desk.add(monitorStand);
    const monitor = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.36, 0.04),
      new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.45, roughness: 0.2 })
    );
    monitor.position.set(0, 1.2, 0.82);
    desk.add(monitor);
    const keyboard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.16), darkMat);
    keyboard.position.set(0, 0.91, 0.56);
    desk.add(keyboard);
    group.add(desk);

    return {
      group,
      rightUpper,
      rightLower,
      leftArm,
      head: headGroup,
      ring,
      accentColor,
      state: 'idle', // idle | salute | working
      saluteTimer: 0,
      agent
    };
  }

  function buildBaseEnvironment() {
    // Ground / Parade Deck
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(9.5, 10.2, 0.35, 48),
      new THREE.MeshStandardMaterial({ color: 0x0f1722, roughness: 0.85, metalness: 0.2 })
    );
    deck.position.y = -0.18;
    scene.add(deck);

    // Tactical Grid
    gridHelper = new THREE.GridHelper(18, 22, 0x22c55e, 0x1e293b);
    gridHelper.position.y = 0.01;
    scene.add(gridHelper);

    // Supreme Commander HQ Podium (Back-Center elevated)
    const podium = new THREE.Group();
    podium.position.set(0, 0, -4.6);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.45, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x1c2533, roughness: 0.5, metalness: 0.5 })
    );
    base.position.y = 0.22;
    podium.add(base);

    // Holographic Commander Portrait Frame
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 2.5, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.28, metalness: 0.7, roughness: 0.25 })
    );
    frame.position.set(0, 1.95, -0.3);
    podium.add(frame);

    commanderScreenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.28, 2.28),
      new THREE.MeshBasicMaterial({ color: 0x111827 })
    );
    commanderScreenMesh.position.set(0, 1.95, -0.22);
    podium.add(commanderScreenMesh);
    scene.add(podium);

    // Rotating Radar Tower
    const tower = new THREE.Group();
    tower.position.set(7.2, 0, -5.8);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.3, 3.8, 12),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 })
    );
    mast.position.y = 1.9;
    tower.add(mast);

    radarDish = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 0.55, 16, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.25, wireframe: true })
    );
    radarDish.position.y = 3.9;
    radarDish.rotation.z = Math.PI / 3;
    tower.add(radarDish);
    scene.add(tower);

    // 3D Armory Weapon Rack on the left perimeter
    const armory = new THREE.Group();
    armory.position.set(-7.2, 0, -5.2);
    const rackMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.35 });
    const rackBack = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 0.14), rackMat);
    rackBack.position.y = 1.1;
    armory.add(rackBack);
    const rackGunMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.2 });
    const rackGlowMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.6 });
    for (let r = -0.9; r <= 0.9; r += 0.45) {
      const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.35, 0.12), rackGunMat);
      gun.position.set(r, 1.05, 0.16);
      armory.add(gun);
      const sight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.08), rackGlowMat);
      sight.position.set(r, 1.45, 0.22);
      armory.add(sight);
    }
    scene.add(armory);

    // 4 Illuminated Tactical Sector Pads (HQ, Intel, DevOps, Comms)
    const sectors = [
      { x: 0, z: -1.6, color: 0xf59e0b },
      { x: -5.2, z: 1.8, color: 0x06b6d4 },
      { x: 0, z: 3.4, color: 0x22c55e },
      { x: 5.2, z: 1.8, color: 0xa855f7 }
    ];
    sectors.forEach(s => {
      const pad = new THREE.Mesh(
        new THREE.RingGeometry(1.8, 2.05, 36),
        new THREE.MeshBasicMaterial({ color: s.color, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(s.x, 0.03, s.z);
      scene.add(pad);
    });

    // Glowing data-packet orbs flying between HQ and sectors
    for (let i = 0; i < 6; i++) {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 10, 10),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x22c55e : 0xf59e0b })
      );
      scene.add(orb);
      dataPulses.push({ mesh: orb, sectorIdx: i % 4, phase: i * 1.1 });
    }
  }

  function init() {
    const container = document.getElementById('army3dStage');
    if (!container || typeof THREE === 'undefined' || initialized) return;
    initialized = true;

    labelsContainer = document.getElementById('army3dLabels');
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 380;

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070c12, 0.032);

    camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.insertBefore(renderer.domElement, container.firstChild);

    // Lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.75));
    const dir = new THREE.DirectionalLight(0xffffff, 1.1);
    dir.position.set(6, 12, 8);
    scene.add(dir);
    accentLight = new THREE.PointLight(0xf59e0b, 1.2, 18);
    accentLight.position.set(0, 4.5, -3.5);
    scene.add(accentLight);

    buildBaseEnvironment();

    // Orbit Drag Controls
    renderer.domElement.addEventListener('pointerdown', e => { isDragging = true; autoOrbit = false; prevX = e.clientX; });
    window.addEventListener('pointerup', () => { isDragging = false; });
    window.addEventListener('pointermove', e => {
      if (!isDragging) return;
      camAngle -= (e.clientX - prevX) * 0.008;
      prevX = e.clientX;
    });
    renderer.domElement.addEventListener('wheel', e => {
      e.preventDefault();
      camRadius = Math.max(6.5, Math.min(18, camRadius + e.deltaY * 0.006));
    }, { passive: false });

    window.addEventListener('resize', () => {
      if (!container || !renderer) return;
      const nw = container.clientWidth || 800;
      const nh = container.clientHeight || 380;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });

    clock = new THREE.Clock();
    animate();
  }

  function setCommanderAvatar(url) {
    if (!commanderScreenMesh || !url || typeof THREE === 'undefined') return;
    const loader = new THREE.TextureLoader();
    loader.load(url + '?t=' + Date.now(), tex => {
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
      gridHelper = new THREE.GridHelper(18, 22, c, 0x1e293b);
      gridHelper.position.y = 0.01;
      scene.add(gridHelper);
    }
  }

  function syncSoldiers(agents) {
    if (!initialized) init();
    if (!scene) return;

    // Clear old rigs
    soldierRigs.forEach(r => scene.remove(r.group));
    soldierRigs.clear();
    if (labelsContainer) labelsContainer.innerHTML = '';

    // Multi-row formation scales cleanly for 20-50+ soldiers per hall
    const perRow = 7;
    agents.forEach((a, i) => {
      const rig = createSoldierRig(a, i);
      rig.state = a.status === 'working' ? 'working' : 'idle';
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const rowCount = Math.min(perRow, agents.length - row * perRow);
      const x = (col - (rowCount - 1) / 2) * 1.95;
      const z = -0.8 + row * 2.1;
      rig.group.position.set(x, 0, z);
      rig.group.lookAt(0, 0, -4.6);
      scene.add(rig.group);

      // Floating HTML nameplate + salute bubble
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

    if (autoOrbit && !isDragging) camAngle += dt * 0.14;
    camera.position.x = Math.sin(camAngle) * camRadius;
    camera.position.z = Math.cos(camAngle) * camRadius;
    camera.position.y = camHeight;
    camera.lookAt(0, 1.3, -0.8);

    if (radarDish) radarDish.rotation.y += dt * 1.6;
    const targets = [[0, -1.6], [-5.2, 1.8], [0, 3.4], [5.2, 1.8]];
    dataPulses.forEach(p => {
      const u = (Math.sin(t * 1.4 + p.phase) + 1) * 0.5;
      const [tx, tz] = targets[p.sectorIdx];
      p.mesh.position.set(tx * u, 0.7 + Math.sin(u * Math.PI) * 1.6, -4.6 + (tz + 4.6) * u);
    });

    const w = renderer.domElement.clientWidth;
    const h = renderer.domElement.clientHeight;

    soldierRigs.forEach(rig => {
      if (rig.state === 'salute') {
        rig.saluteTimer -= dt;
        // Crisp 3D Military Salute pose: raise right upper arm forward/out & bend elbow to helmet brow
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
      } else if (rig.state === 'working') {
        rig.rightUpper.rotation.x = THREE.MathUtils.lerp(rig.rightUpper.rotation.x, -0.65 + Math.sin(t * 6) * 0.15, 0.12);
        rig.rightUpper.rotation.z = THREE.MathUtils.lerp(rig.rightUpper.rotation.z, 0, 0.12);
        rig.rightLower.rotation.x = THREE.MathUtils.lerp(rig.rightLower.rotation.x, -0.6, 0.12);
        rig.rightLower.rotation.z = THREE.MathUtils.lerp(rig.rightLower.rotation.z, 0, 0.12);
        rig.leftArm.rotation.x = -0.65 + Math.cos(t * 6) * 0.15;
        rig.ring.material.color.setHex(0x22c55e);
        rig.ring.scale.setScalar(1.0 + Math.sin(t * 4) * 0.06);
      } else {
        // Idle breathing stance
        rig.rightUpper.rotation.x = THREE.MathUtils.lerp(rig.rightUpper.rotation.x, Math.sin(t * 2) * 0.04, 0.1);
        rig.rightUpper.rotation.z = THREE.MathUtils.lerp(rig.rightUpper.rotation.z, 0, 0.1);
        rig.rightLower.rotation.x = THREE.MathUtils.lerp(rig.rightLower.rotation.x, 0, 0.1);
        rig.rightLower.rotation.z = THREE.MathUtils.lerp(rig.rightLower.rotation.z, 0, 0.1);
        rig.leftArm.rotation.x = -Math.sin(t * 2) * 0.04;
        rig.ring.material.color.setHex(rig.accentColor);
        rig.ring.scale.setScalar(1.0);
      }

      // Project 3D head position to 2D overlay label
      if (rig.labelEl) {
        const pos = new THREE.Vector3();
        rig.group.getWorldPosition(pos);
        pos.y += 2.35;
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

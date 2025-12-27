import * as THREE from 'three';

// ============================================
// TURBO KART - Ultimate Racing Championship
// ============================================

// Game Configuration
const CONFIG = {
    difficulty: 'medium',
    laps: 3,
    numOpponents: 7,
    trackWidth: 25,
    gravityForce: 30,
    difficulties: {
        easy: { aiSpeed: 0.45, aiAggression: 0.2, rubberBanding: 1.5, aiTurnPenalty: 0.88, aiMaxSpeed: 0.70 },
        medium: { aiSpeed: 0.52, aiAggression: 0.3, rubberBanding: 1.2, aiTurnPenalty: 0.90, aiMaxSpeed: 0.78 },
        hard: { aiSpeed: 0.60, aiAggression: 0.5, rubberBanding: 0.8, aiTurnPenalty: 0.92, aiMaxSpeed: 0.88 }
    }
};

// Kart Physics Configuration
const KART_CONFIG = {
    maxSpeed: 180,
    acceleration: 65,
    brakeForce: 80,
    reverseSpeed: 45,
    turnSpeed: 2.6,
    driftMultiplier: 1.4,
    driftTurnBoost: 0.6,
    boostSpeed: 260,
    boostDuration: 1.5,
    friction: 0.985,
    offtrackFriction: 0.94,      // Much gentler (was 0.85)
    offtrackMaxSpeed: 120,       // Higher off-track speed (was 60)
    offtrackAcceleration: 0.7,   // Better acceleration off-track (was 0.3)
    gravity: 30,
    jumpForce: 15
};

// Item Types - Mario Kart style power-ups
const ITEMS = {
    NONE: { name: 'none', emoji: '-' },
    MUSHROOM: { name: 'mushroom', emoji: '🍄', boost: 280, duration: 1.5 },
    TRIPLE_MUSHROOM: { name: 'triple_mushroom', emoji: '🍄🍄🍄', boost: 280, duration: 1.5, count: 3 },
    GOLDEN_MUSHROOM: { name: 'golden_mushroom', emoji: '🌟🍄', boost: 250, duration: 0.8, unlimitedDuration: 6 },
    STAR: { name: 'star', emoji: '⭐', duration: 10, boost: 100, invincible: true },
    BANANA: { name: 'banana', emoji: '🍌', spinDuration: 1.5 },
    GREEN_SHELL: { name: 'green_shell', emoji: '🟢', speed: 150, damage: 1.2 },
    RED_SHELL: { name: 'red_shell', emoji: '🔴', speed: 130, homing: true, damage: 1.5 },
    BLUE_SHELL: { name: 'blue_shell', emoji: '💙', speed: 200, damage: 3.0 },
    LIGHTNING: { name: 'lightning', emoji: '⚡', shrinkDuration: 8, spinDuration: 2 },
    BULLET: { name: 'bullet', emoji: '🚀', duration: 6, speed: 260 },
    SUPER_HORN: { name: 'super_horn', emoji: '📯', radius: 15 }
};

// Track waypoints for a complex circuit
const TRACK_WAYPOINTS = [
    { x: 0, z: 0, width: 30 },
    { x: 0, z: -80, width: 28 },
    { x: 20, z: -150, width: 26 },
    { x: 80, z: -200, width: 25 },
    { x: 150, z: -210, width: 28 },
    { x: 220, z: -180, width: 26 },
    { x: 270, z: -120, width: 25 },
    { x: 290, z: -40, width: 28 },
    { x: 280, z: 40, width: 30 },
    { x: 240, z: 110, width: 28 },
    { x: 180, z: 160, width: 26 },
    { x: 100, z: 180, width: 30 },
    { x: 20, z: 170, width: 28 },
    { x: -40, z: 130, width: 26 },
    { x: -70, z: 70, width: 28 },
    { x: -60, z: 0, width: 30 }
];

// ============================================
// Game State
// ============================================

let scene, camera, renderer;
let playerKart, opponents = [];
let track, trackMesh, trackBoundaries = [];
let itemBoxes = [], hazards = [], shells = [];
let keys = {};
let gameState = 'menu'; // menu, countdown, racing, finished
let raceTime = 0;
let currentLap = 1;
let playerPosition = 1;
let playerItem = ITEMS.NONE;
let playerItemCount = 0;
let boostRemaining = 0;
let driftTime = 0;
let driftDirection = 0;
let isDrifting = false;
let starPowerActive = false;
let bulletBillActive = false;
let wrongWay = false;
let checkpointIndex = 0;
let minimapCtx;
let audioContext;
let sounds = {};

// Kart colors for opponents
const KART_COLORS = [
    0xff0000, 0x00ff00, 0x0000ff, 0xffff00,
    0xff00ff, 0x00ffff, 0xff8800, 0x8800ff
];

// ============================================
// Initialization
// ============================================

function init() {
    // Create scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);
    scene.fog = new THREE.Fog(0x87ceeb, 200, 800);

    // Create camera
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 2000);
    camera.position.set(0, 10, 20);

    // Create renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    document.getElementById('game-container').insertBefore(renderer.domElement, document.getElementById('hud'));

    // Lighting
    setupLighting();

    // Create track FIRST (environment needs it)
    createTrack();

    // Create environment
    createEnvironment();

    // Create item boxes
    createItemBoxes();

    // Setup minimap
    setupMinimap();

    // Initialize audio
    initAudio();

    // Event listeners are set up in safeInit() before init() is called

    // Start animation loop
    animate();
}

function setupLighting() {
    // Ambient light
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambient);

    // Directional light (sun)
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(100, 150, 50);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 4096;
    sun.shadow.mapSize.height = 4096;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 500;
    sun.shadow.camera.left = -300;
    sun.shadow.camera.right = 300;
    sun.shadow.camera.top = 300;
    sun.shadow.camera.bottom = -300;
    scene.add(sun);

    // Hemisphere light for nice sky/ground color
    const hemi = new THREE.HemisphereLight(0x87ceeb, 0x3d9140, 0.4);
    scene.add(hemi);
}

function createEnvironment() {
    // Ground plane
    const groundGeometry = new THREE.PlaneGeometry(2000, 2000);
    const groundMaterial = new THREE.MeshStandardMaterial({
        color: 0x3d9140,
        roughness: 0.9,
        metalness: 0.0
    });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.5;
    ground.receiveShadow = true;
    scene.add(ground);

    // Trees
    for (let i = 0; i < 200; i++) {
        const tree = createTree();
        let x, z;
        do {
            x = (Math.random() - 0.5) * 800;
            z = (Math.random() - 0.5) * 800;
        } while (isOnTrack(x, z));
        tree.position.set(x, 0, z);
        scene.add(tree);
    }

    // Mountains in the background
    for (let i = 0; i < 15; i++) {
        const mountain = createMountain();
        const angle = (i / 15) * Math.PI * 2;
        const dist = 500 + Math.random() * 200;
        mountain.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
        scene.add(mountain);
    }

    // Clouds
    for (let i = 0; i < 30; i++) {
        const cloud = createCloud();
        cloud.position.set(
            (Math.random() - 0.5) * 1000,
            80 + Math.random() * 50,
            (Math.random() - 0.5) * 1000
        );
        scene.add(cloud);
    }

    // Stadium/grandstand near start
    createGrandstand();
}

function createTree() {
    const tree = new THREE.Group();

    // Trunk
    const trunkGeo = new THREE.CylinderGeometry(0.5, 0.8, 4, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3728 });
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 2;
    trunk.castShadow = true;
    tree.add(trunk);

    // Foliage (multiple spheres)
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x228b22 });
    const sizes = [3, 2.5, 2];
    const heights = [5, 7, 8.5];
    sizes.forEach((size, i) => {
        const foliageGeo = new THREE.SphereGeometry(size, 8, 8);
        const foliage = new THREE.Mesh(foliageGeo, foliageMat);
        foliage.position.y = heights[i];
        foliage.castShadow = true;
        tree.add(foliage);
    });

    return tree;
}

function createMountain() {
    const mountain = new THREE.Group();
    const height = 80 + Math.random() * 60;
    const radius = 60 + Math.random() * 40;

    const geometry = new THREE.ConeGeometry(radius, height, 8);
    const material = new THREE.MeshStandardMaterial({
        color: 0x6b705c,
        flatShading: true
    });
    const cone = new THREE.Mesh(geometry, material);
    cone.position.y = height / 2;
    mountain.add(cone);

    // Snow cap
    const snowGeo = new THREE.ConeGeometry(radius * 0.3, height * 0.2, 8);
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const snow = new THREE.Mesh(snowGeo, snowMat);
    snow.position.y = height * 0.85;
    mountain.add(snow);

    return mountain;
}

function createCloud() {
    const cloud = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9
    });

    for (let i = 0; i < 5; i++) {
        const size = 8 + Math.random() * 8;
        const geo = new THREE.SphereGeometry(size, 8, 8);
        const sphere = new THREE.Mesh(geo, cloudMat);
        sphere.position.set(
            (Math.random() - 0.5) * 20,
            (Math.random() - 0.5) * 5,
            (Math.random() - 0.5) * 10
        );
        cloud.add(sphere);
    }

    return cloud;
}

function createGrandstand() {
    const grandstand = new THREE.Group();

    // Main structure
    const standGeo = new THREE.BoxGeometry(60, 15, 20);
    const standMat = new THREE.MeshStandardMaterial({ color: 0x666666 });
    const stand = new THREE.Mesh(standGeo, standMat);
    stand.position.set(30, 7.5, 40);
    stand.castShadow = true;
    grandstand.add(stand);

    // Roof
    const roofGeo = new THREE.BoxGeometry(65, 2, 25);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xcc0000 });
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(30, 17, 40);
    grandstand.add(roof);

    // Banner
    const bannerGeo = new THREE.PlaneGeometry(50, 8);
    const bannerMat = new THREE.MeshBasicMaterial({
        color: 0xffcc00,
        side: THREE.DoubleSide
    });
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.set(30, 12, 29);
    grandstand.add(banner);

    scene.add(grandstand);

    // Start/Finish line
    const lineGeo = new THREE.PlaneGeometry(30, 5);
    const lineCanvas = document.createElement('canvas');
    lineCanvas.width = 256;
    lineCanvas.height = 64;
    const ctx = lineCanvas.getContext('2d');
    const squareSize = 16;
    for (let x = 0; x < 256; x += squareSize) {
        for (let y = 0; y < 64; y += squareSize) {
            ctx.fillStyle = ((x + y) / squareSize) % 2 === 0 ? '#000' : '#fff';
            ctx.fillRect(x, y, squareSize, squareSize);
        }
    }
    const lineTexture = new THREE.CanvasTexture(lineCanvas);
    lineTexture.wrapS = THREE.RepeatWrapping;
    lineTexture.wrapT = THREE.RepeatWrapping;
    const lineMat = new THREE.MeshBasicMaterial({ map: lineTexture });
    const finishLine = new THREE.Mesh(lineGeo, lineMat);
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.position.set(0, 0.02, 5);
    scene.add(finishLine);
}

function createTrack() {
    const trackPoints = [];
    const trackCurve = new THREE.CatmullRomCurve3(
        TRACK_WAYPOINTS.map(wp => new THREE.Vector3(wp.x, 0, wp.z)),
        true
    );

    // Create track geometry
    const segments = 500;
    const trackShape = new THREE.Shape();
    trackShape.moveTo(-CONFIG.trackWidth/2, 0);
    trackShape.lineTo(CONFIG.trackWidth/2, 0);
    trackShape.lineTo(CONFIG.trackWidth/2, 0.3);
    trackShape.lineTo(-CONFIG.trackWidth/2, 0.3);
    trackShape.closePath();

    // Custom track mesh using extrusion along curve
    const trackGeometry = new THREE.BufferGeometry();
    const vertices = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const point = trackCurve.getPointAt(t);
        const tangent = trackCurve.getTangentAt(t);
        const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

        const waypointIndex = Math.floor(t * TRACK_WAYPOINTS.length);
        const width = TRACK_WAYPOINTS[waypointIndex % TRACK_WAYPOINTS.length].width / 2;

        // Left edge
        vertices.push(
            point.x - normal.x * width,
            0.1,
            point.z - normal.z * width
        );
        // Right edge
        vertices.push(
            point.x + normal.x * width,
            0.1,
            point.z + normal.z * width
        );

        uvs.push(0, t * 20);
        uvs.push(1, t * 20);

        trackPoints.push({
            center: point.clone(),
            left: new THREE.Vector3(point.x - normal.x * width, 0, point.z - normal.z * width),
            right: new THREE.Vector3(point.x + normal.x * width, 0, point.z + normal.z * width),
            normal: normal.clone(),
            tangent: tangent.clone()
        });
    }

    // Create indices for triangles
    for (let i = 0; i < segments; i++) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
    }

    trackGeometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    trackGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    trackGeometry.setIndex(indices);
    trackGeometry.computeVertexNormals();

    // Track texture
    const trackCanvas = document.createElement('canvas');
    trackCanvas.width = 128;
    trackCanvas.height = 512;
    const ctx = trackCanvas.getContext('2d');

    // Asphalt base
    ctx.fillStyle = '#333333';
    ctx.fillRect(0, 0, 128, 512);

    // Road markings
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.setLineDash([20, 20]);
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(64, 512);
    ctx.stroke();

    // Edge lines
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(3, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(125, 0);
    ctx.lineTo(125, 512);
    ctx.stroke();

    const trackTexture = new THREE.CanvasTexture(trackCanvas);
    trackTexture.wrapS = THREE.RepeatWrapping;
    trackTexture.wrapT = THREE.RepeatWrapping;
    trackTexture.repeat.set(1, 1);

    const trackMaterial = new THREE.MeshStandardMaterial({
        map: trackTexture,
        roughness: 0.8,
        metalness: 0.1
    });

    trackMesh = new THREE.Mesh(trackGeometry, trackMaterial);
    trackMesh.receiveShadow = true;
    scene.add(trackMesh);

    track = { curve: trackCurve, points: trackPoints };

    // Create barriers
    createBarriers(trackPoints);
}

function createBarriers(trackPoints) {
    // Instead of walls, create rumble strip edges (visual only)
    const redMaterial = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    const whiteMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff });

    for (let i = 0; i < trackPoints.length - 1; i += 2) {
        const point = trackPoints[i];
        const nextPoint = trackPoints[(i + 2) % trackPoints.length];

        // Left edge rumble strip
        const leftStrip = createRumbleStrip(
            point.left,
            nextPoint.left,
            (i / 2) % 2 === 0 ? redMaterial : whiteMaterial
        );
        if (leftStrip) {
            scene.add(leftStrip);
        }

        // Right edge rumble strip
        const rightStrip = createRumbleStrip(
            point.right,
            nextPoint.right,
            (i / 2) % 2 === 0 ? whiteMaterial : redMaterial
        );
        if (rightStrip) {
            scene.add(rightStrip);
        }
    }

    // No physical barriers - just visual edge markers
    trackBoundaries = [];
}

function createRumbleStrip(start, end, material) {
    const length = start.distanceTo(end);
    if (length < 0.1) return null;

    // Flat rumble strip on the ground
    const geometry = new THREE.BoxGeometry(length, 0.05, 1.5);
    const strip = new THREE.Mesh(geometry, material);

    const midpoint = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    strip.position.copy(midpoint);
    strip.position.y = 0.03;

    const angle = Math.atan2(end.x - start.x, end.z - start.z);
    strip.rotation.y = -angle + Math.PI / 2;

    strip.receiveShadow = true;

    return strip;
}

function createBarrierSegment(start, end, material) {
    const length = start.distanceTo(end);
    if (length < 0.1) return null;

    const geometry = new THREE.BoxGeometry(length, 1.5, 0.5);
    const barrier = new THREE.Mesh(geometry, material);

    const midpoint = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    barrier.position.copy(midpoint);
    barrier.position.y = 0.75;

    const angle = Math.atan2(end.x - start.x, end.z - start.z);
    barrier.rotation.y = -angle + Math.PI / 2;

    barrier.castShadow = true;
    barrier.receiveShadow = true;

    return barrier;
}

function createItemBoxes() {
    // Place item boxes along the track
    const itemPositions = [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9];

    itemPositions.forEach(t => {
        const point = track.curve.getPointAt(t);
        const tangent = track.curve.getTangentAt(t);
        const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

        // Create row of 3 item boxes
        [-8, 0, 8].forEach(offset => {
            const itemBox = createItemBox();
            itemBox.position.set(
                point.x + normal.x * offset,
                2.5,
                point.z + normal.z * offset
            );
            itemBox.userData.baseY = 2.5;
            itemBox.userData.active = true;
            itemBox.userData.respawnTime = 0;
            scene.add(itemBox);
            itemBoxes.push(itemBox);
        });
    });
}

function createItemBox() {
    const group = new THREE.Group();

    // Main cube
    const geometry = new THREE.BoxGeometry(2, 2, 2);
    const material = new THREE.MeshStandardMaterial({
        color: 0xffcc00,
        emissive: 0xff8800,
        emissiveIntensity: 0.3,
        metalness: 0.8,
        roughness: 0.2
    });
    const cube = new THREE.Mesh(geometry, material);

    // Question mark texture
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ff8800';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 32, 32);

    const texture = new THREE.CanvasTexture(canvas);
    cube.material.map = texture;

    group.add(cube);

    return group;
}

function createKart(color, isPlayer = false) {
    const kart = new THREE.Group();

    // Shadow underneath kart (fake shadow for better grounding)
    const shadowGeometry = new THREE.PlaneGeometry(3, 4);
    const shadowMaterial = new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.3,
        depthWrite: false
    });
    const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    kart.add(shadow);

    // Main body
    const bodyGeometry = new THREE.BoxGeometry(2, 0.8, 3);
    const bodyMaterial = new THREE.MeshStandardMaterial({
        color: color,
        metalness: 0.6,
        roughness: 0.4
    });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.position.y = 0.5;
    body.castShadow = true;
    kart.add(body);

    // Cockpit
    const cockpitGeometry = new THREE.BoxGeometry(1.4, 0.6, 1.5);
    const cockpitMaterial = new THREE.MeshStandardMaterial({
        color: 0x222222,
        metalness: 0.8,
        roughness: 0.2
    });
    const cockpit = new THREE.Mesh(cockpitGeometry, cockpitMaterial);
    cockpit.position.set(0, 1.0, 0);
    cockpit.castShadow = true;
    kart.add(cockpit);

    // Driver (simple representation)
    const driverGeometry = new THREE.SphereGeometry(0.4, 16, 16);
    const driverMaterial = new THREE.MeshStandardMaterial({
        color: isPlayer ? 0xffccaa : 0x888888
    });
    const driver = new THREE.Mesh(driverGeometry, driverMaterial);
    driver.position.set(0, 1.5, 0.2);
    driver.castShadow = true;
    kart.add(driver);

    // Helmet
    const helmetGeometry = new THREE.SphereGeometry(0.45, 16, 16);
    const helmetMaterial = new THREE.MeshStandardMaterial({
        color: isPlayer ? 0xff0000 : color,
        metalness: 0.7,
        roughness: 0.3
    });
    const helmet = new THREE.Mesh(helmetGeometry, helmetMaterial);
    helmet.position.set(0, 1.6, 0.2);
    helmet.scale.y = 0.8;
    helmet.castShadow = true;
    kart.add(helmet);

    // Wheels
    const wheelGeometry = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 16);
    const wheelMaterial = new THREE.MeshStandardMaterial({
        color: 0x111111,
        roughness: 0.8
    });

    const wheelPositions = [
        { x: -1, z: 1 },
        { x: 1, z: 1 },
        { x: -1, z: -1 },
        { x: 1, z: -1 }
    ];

    kart.wheels = [];
    wheelPositions.forEach((pos, i) => {
        const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(pos.x, 0.4, pos.z);
        wheel.castShadow = true;
        kart.add(wheel);
        kart.wheels.push(wheel);
    });

    // Exhaust pipes
    const exhaustGeometry = new THREE.CylinderGeometry(0.1, 0.15, 0.5, 8);
    const exhaustMaterial = new THREE.MeshStandardMaterial({
        color: 0x444444,
        metalness: 0.9,
        roughness: 0.3
    });
    kart.exhaustFlames = [];
    [-0.5, 0.5].forEach(x => {
        const exhaust = new THREE.Mesh(exhaustGeometry, exhaustMaterial);
        exhaust.position.set(x, 0.6, -1.7);
        exhaust.rotation.x = Math.PI / 6;
        kart.add(exhaust);

        // Add flame effect for boost
        const flameGeometry = new THREE.ConeGeometry(0.2, 1.5, 8);
        const flameMaterial = new THREE.MeshBasicMaterial({
            color: 0xff4400,
            transparent: true,
            opacity: 0
        });
        const flame = new THREE.Mesh(flameGeometry, flameMaterial);
        flame.position.set(x, 0.5, -2.3);
        flame.rotation.x = Math.PI / 2;
        kart.add(flame);
        kart.exhaustFlames.push(flame);
    });

    // Initialize physics properties
    kart.userData = {
        velocity: new THREE.Vector3(),
        speed: 0,
        angle: 0,
        lap: 1,
        checkpoint: 0,
        totalProgress: 0,
        isPlayer: isPlayer,
        item: ITEMS.NONE,
        itemCount: 0,
        boostTime: 0,
        starTime: 0,
        bulletTime: 0,
        shrinkTime: 0,
        spinTime: 0,
        invincibleTime: 0,
        driftSparks: null,
        exhaustParticles: []
    };

    // Create drift sparks
    const sparkGeometry = new THREE.BufferGeometry();
    const sparkVertices = [];
    for (let i = 0; i < 50; i++) {
        sparkVertices.push(0, 0, 0);
    }
    sparkGeometry.setAttribute('position', new THREE.Float32BufferAttribute(sparkVertices, 3));
    const sparkMaterial = new THREE.PointsMaterial({
        color: 0xffaa00,
        size: 0.3,
        transparent: true,
        opacity: 0
    });
    const sparks = new THREE.Points(sparkGeometry, sparkMaterial);
    kart.add(sparks);
    kart.userData.driftSparks = sparks;

    return kart;
}

function setupEventListeners() {
    console.log('Setting up event listeners...');

    // Keyboard events
    document.addEventListener('keydown', (e) => {
        keys[e.code] = true;
        if (e.code === 'Space') e.preventDefault();
    });

    document.addEventListener('keyup', (e) => {
        keys[e.code] = false;
    });

    // Window resize
    window.addEventListener('resize', () => {
        if (camera && renderer) {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        }
    });

    // Start button
    const startBtn = document.getElementById('start-btn');
    console.log('Start button element:', startBtn);
    if (startBtn) {
        startBtn.onclick = function(e) {
            console.log('Start button clicked!', e);
            startRace();
        };
        console.log('Click handler attached to start button');
    } else {
        console.error('Start button not found in DOM!');
    }

    const restartBtn = document.getElementById('restart-btn');
    if (restartBtn) {
        restartBtn.addEventListener('click', () => {
            document.getElementById('race-complete').style.display = 'none';
            resetRace();
            startRace();
        });
    }

    // Difficulty buttons
    document.querySelectorAll('.diff-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            CONFIG.difficulty = btn.dataset.diff;
        });
    });
}

function setupMinimap() {
    const minimapCanvas = document.getElementById('minimap-canvas');
    minimapCanvas.width = 200;
    minimapCanvas.height = 200;
    minimapCtx = minimapCanvas.getContext('2d');
}

let musicPlaying = false;
let engineSound = null;
let engineGain = null;
let engineOsc1 = null;
let engineOsc2 = null;
let masterGain = null;
let engineStarted = false;

function initAudio() {
    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        masterGain = audioContext.createGain();
        masterGain.gain.value = 0.5;
        masterGain.connect(audioContext.destination);
    } catch (e) {
        console.log('Audio not supported');
    }
}

function resumeAudio() {
    if (audioContext && audioContext.state === 'suspended') {
        audioContext.resume();
    }
}

function playSound(type, volume = 0.5) {
    if (!audioContext || !masterGain) return;
    resumeAudio();

    const now = audioContext.currentTime;

    switch (type) {
        case 'boost': {
            // Whoosh sound
            const osc1 = audioContext.createOscillator();
            const osc2 = audioContext.createOscillator();
            const gain = audioContext.createGain();
            const filter = audioContext.createBiquadFilter();

            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(2000, now);
            filter.frequency.exponentialRampToValueAtTime(200, now + 0.5);

            osc1.type = 'sawtooth';
            osc1.frequency.setValueAtTime(150, now);
            osc1.frequency.exponentialRampToValueAtTime(400, now + 0.1);
            osc1.frequency.exponentialRampToValueAtTime(100, now + 0.5);

            osc2.type = 'square';
            osc2.frequency.setValueAtTime(100, now);
            osc2.frequency.exponentialRampToValueAtTime(300, now + 0.1);

            gain.gain.setValueAtTime(volume * 0.4, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);

            osc1.connect(filter);
            osc2.connect(filter);
            filter.connect(gain);
            gain.connect(masterGain);

            osc1.start(now);
            osc2.start(now);
            osc1.stop(now + 0.5);
            osc2.stop(now + 0.5);
            break;
        }
        case 'item': {
            // Coin/pickup sound - ascending notes
            const notes = [523, 659, 784, 1047]; // C5, E5, G5, C6
            notes.forEach((freq, i) => {
                const osc = audioContext.createOscillator();
                const gain = audioContext.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0, now + i * 0.05);
                gain.gain.linearRampToValueAtTime(volume * 0.3, now + i * 0.05 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.01, now + i * 0.05 + 0.15);
                osc.connect(gain);
                gain.connect(masterGain);
                osc.start(now + i * 0.05);
                osc.stop(now + i * 0.05 + 0.15);
            });
            break;
        }
        case 'lap': {
            // Fanfare sound
            const melody = [
                { freq: 523, time: 0, dur: 0.15 },
                { freq: 659, time: 0.1, dur: 0.15 },
                { freq: 784, time: 0.2, dur: 0.15 },
                { freq: 1047, time: 0.3, dur: 0.4 }
            ];
            melody.forEach(note => {
                const osc = audioContext.createOscillator();
                const gain = audioContext.createGain();
                osc.type = 'square';
                osc.frequency.value = note.freq;
                gain.gain.setValueAtTime(volume * 0.25, now + note.time);
                gain.gain.exponentialRampToValueAtTime(0.01, now + note.time + note.dur);
                osc.connect(gain);
                gain.connect(masterGain);
                osc.start(now + note.time);
                osc.stop(now + note.time + note.dur);
            });
            break;
        }
        case 'countdown': {
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.type = 'square';
            osc.frequency.value = 440;
            gain.gain.setValueAtTime(volume * 0.3, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
            osc.connect(gain);
            gain.connect(masterGain);
            osc.start(now);
            osc.stop(now + 0.2);
            break;
        }
        case 'go': {
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.type = 'square';
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(volume * 0.4, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.4);
            osc.connect(gain);
            gain.connect(masterGain);
            osc.start(now);
            osc.stop(now + 0.4);
            break;
        }
        case 'hit': {
            // Crash/hit sound
            const noise = audioContext.createBufferSource();
            const bufferSize = audioContext.sampleRate * 0.3;
            const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.1));
            }
            noise.buffer = buffer;
            const gain = audioContext.createGain();
            const filter = audioContext.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 1000;
            gain.gain.setValueAtTime(volume * 0.5, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
            noise.connect(filter);
            filter.connect(gain);
            gain.connect(masterGain);
            noise.start(now);
            break;
        }
        case 'shell': {
            // Shell throw sound
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(300, now);
            osc.frequency.exponentialRampToValueAtTime(150, now + 0.2);
            gain.gain.setValueAtTime(volume * 0.3, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
            osc.connect(gain);
            gain.connect(masterGain);
            osc.start(now);
            osc.stop(now + 0.2);
            break;
        }
        case 'drift': {
            // Tire screech
            const noise = audioContext.createBufferSource();
            const bufferSize = audioContext.sampleRate * 0.1;
            const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                data[i] = Math.random() * 2 - 1;
            }
            noise.buffer = buffer;
            noise.loop = true;
            const filter = audioContext.createBiquadFilter();
            filter.type = 'bandpass';
            filter.frequency.value = 3000;
            filter.Q.value = 5;
            const gain = audioContext.createGain();
            gain.gain.value = volume * 0.15;
            noise.connect(filter);
            filter.connect(gain);
            gain.connect(masterGain);
            noise.start(now);
            noise.stop(now + 0.1);
            break;
        }
    }
}

function startEngineSound() {
    if (!audioContext || !masterGain || engineStarted) return;
    resumeAudio();
    engineStarted = true;

    // Create engine sound with two oscillators for richness
    engineOsc1 = audioContext.createOscillator();
    engineOsc2 = audioContext.createOscillator();
    engineGain = audioContext.createGain();

    const filter = audioContext.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 800;

    engineOsc1.type = 'sawtooth';
    engineOsc2.type = 'square';

    engineOsc1.frequency.value = 60;
    engineOsc2.frequency.value = 30;

    engineGain.gain.value = 0;

    engineOsc1.connect(filter);
    engineOsc2.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(masterGain);

    engineOsc1.start();
    engineOsc2.start();
}

function updateEngineSound() {
    if (!audioContext || !masterGain || !playerKart || gameState !== 'racing') return;
    if (!engineStarted) {
        startEngineSound();
        return;
    }
    if (!engineOsc1 || !engineGain) return;

    const speed = Math.abs(playerKart.userData.speed);

    // Engine frequency increases with speed
    const baseFreq = 40;
    const maxFreq = 150;
    const freq = baseFreq + (speed / KART_CONFIG.maxSpeed) * (maxFreq - baseFreq);

    engineOsc1.frequency.setTargetAtTime(freq, audioContext.currentTime, 0.1);
    engineOsc2.frequency.setTargetAtTime(freq * 0.5, audioContext.currentTime, 0.1);

    // Volume based on speed (quiet when stopped, louder when moving)
    const targetVol = speed > 5 ? 0.08 + (speed / KART_CONFIG.maxSpeed) * 0.07 : 0;
    engineGain.gain.setTargetAtTime(targetVol, audioContext.currentTime, 0.1);
}

function stopEngineSound() {
    if (engineOsc1) {
        try { engineOsc1.stop(); } catch(e) {}
        engineOsc1 = null;
    }
    if (engineOsc2) {
        try { engineOsc2.stop(); } catch(e) {}
        engineOsc2 = null;
    }
    engineStarted = false;
}

function startMusic() {
    if (!audioContext || !masterGain || musicPlaying) return;
    resumeAudio();
    musicPlaying = true;

    // Ambient, evolving racing music - less repetitive
    const bpm = 120;
    const beatTime = 60 / bpm;
    let loopCount = 0;

    // Multiple bass patterns to cycle through
    const bassPatterns = [
        [0, -1, 5, -1, 7, -1, 5, -1],
        [0, 0, 3, -1, 5, 5, 7, -1],
        [0, -1, 0, 5, 7, -1, 10, 7],
        [0, 3, 5, 3, 0, -1, -1, -1]
    ];

    // Multiple melody patterns (sparse, not every beat)
    const melodyPatterns = [
        [-1, 12, -1, -1, 15, -1, 17, -1],
        [19, -1, -1, 17, -1, 15, -1, 12],
        [-1, -1, 14, -1, -1, -1, 17, 19],
        [12, -1, -1, -1, -1, -1, -1, -1]
    ];

    function playMusicLoop() {
        if (!musicPlaying || gameState === 'finished') return;

        const now = audioContext.currentTime;
        loopCount++;

        // Pick patterns based on loop count for variety
        const bassPattern = bassPatterns[loopCount % bassPatterns.length];
        const melodyPattern = melodyPatterns[(loopCount + 2) % melodyPatterns.length];

        // Play bass notes (quieter, smoother)
        bassPattern.forEach((semitone, i) => {
            if (semitone === -1) return; // Rest
            const freq = 55 * Math.pow(2, semitone / 12); // Lower octave
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            const filter = audioContext.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 400;
            osc.type = 'sine';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.15, now + i * beatTime);
            gain.gain.exponentialRampToValueAtTime(0.01, now + i * beatTime + beatTime * 0.8);
            osc.connect(filter);
            filter.connect(gain);
            gain.connect(masterGain);
            osc.start(now + i * beatTime);
            osc.stop(now + i * beatTime + beatTime);
        });

        // Play melody notes (sparse, gentle)
        melodyPattern.forEach((semitone, i) => {
            if (semitone === -1) return; // Rest
            const freq = 220 * Math.pow(2, semitone / 12);
            const osc = audioContext.createOscillator();
            const gain = audioContext.createGain();
            osc.type = 'triangle'; // Softer waveform
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.06, now + i * beatTime);
            gain.gain.exponentialRampToValueAtTime(0.01, now + i * beatTime + beatTime * 0.7);
            osc.connect(gain);
            gain.connect(masterGain);
            osc.start(now + i * beatTime);
            osc.stop(now + i * beatTime + beatTime * 0.8);
        });

        // Subtle kick - only every 4 beats
        for (let i = 0; i < 8; i += 4) {
            const kick = audioContext.createOscillator();
            const kickGain = audioContext.createGain();
            kick.type = 'sine';
            kick.frequency.setValueAtTime(80, now + i * beatTime);
            kick.frequency.exponentialRampToValueAtTime(30, now + i * beatTime + 0.15);
            kickGain.gain.setValueAtTime(0.2, now + i * beatTime);
            kickGain.gain.exponentialRampToValueAtTime(0.01, now + i * beatTime + 0.2);
            kick.connect(kickGain);
            kickGain.connect(masterGain);
            kick.start(now + i * beatTime);
            kick.stop(now + i * beatTime + 0.2);
        }

        // Very subtle hi-hat - only on some beats, randomized
        for (let i = 0; i < 8; i++) {
            if (Math.random() > 0.4) continue; // Skip most beats
            const noise = audioContext.createBufferSource();
            const bufferSize = audioContext.sampleRate * 0.03;
            const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
            const data = buffer.getChannelData(0);
            for (let j = 0; j < bufferSize; j++) {
                data[j] = (Math.random() * 2 - 1) * Math.exp(-j / (bufferSize * 0.2));
            }
            noise.buffer = buffer;
            const hihatGain = audioContext.createGain();
            const hihatFilter = audioContext.createBiquadFilter();
            hihatFilter.type = 'highpass';
            hihatFilter.frequency.value = 9000;
            hihatGain.gain.value = 0.04; // Much quieter
            noise.connect(hihatFilter);
            hihatFilter.connect(hihatGain);
            hihatGain.connect(masterGain);
            noise.start(now + i * beatTime + Math.random() * 0.05);
        }

        // Schedule next loop
        setTimeout(playMusicLoop, bassPattern.length * beatTime * 1000 - 50);
    }

    playMusicLoop();
}

function stopMusic() {
    musicPlaying = false;
}

// ============================================
// Game Logic
// ============================================

function startRace() {
    console.log('startRace called, scene:', !!scene, 'track:', !!track);

    // Check if game is initialized
    if (!scene || !track) {
        console.error('Game not fully initialized. Scene:', !!scene, 'Track:', !!track);
        alert('Game is still loading. Please wait a moment and try again.');
        return;
    }

    try {
        document.getElementById('start-screen').style.display = 'none';
        resetRace();
        gameState = 'countdown';
        resumeAudio();

        let count = 3;
        const countdownEl = document.getElementById('countdown');
        countdownEl.style.display = 'block';
        countdownEl.className = '';
        countdownEl.textContent = count;
        playSound('countdown');

        const countInterval = setInterval(() => {
            count--;
            // Re-trigger animation by resetting element
            countdownEl.style.animation = 'none';
            countdownEl.offsetHeight; // Force reflow
            countdownEl.style.animation = '';

            if (count > 0) {
                countdownEl.textContent = count;
                playSound('countdown');
            } else if (count === 0) {
                countdownEl.textContent = 'GO!';
                countdownEl.classList.add('go');
                playSound('go');
                startMusic();
            } else {
                clearInterval(countInterval);
                countdownEl.style.display = 'none';
                countdownEl.className = '';
                gameState = 'racing';
            }
        }, 1000);
    } catch (e) {
        console.error('Error starting race:', e);
        alert('Error starting race: ' + e.message);
        document.getElementById('start-screen').style.display = 'flex';
    }
}

function resetRace() {
    raceTime = 0;
    currentLap = 1;
    playerPosition = 1;
    playerItem = ITEMS.NONE;
    playerItemCount = 0;
    boostRemaining = 0;
    driftTime = 0;
    isDrifting = false;
    checkpointIndex = 0;

    // Remove existing karts
    if (playerKart) scene.remove(playerKart);
    opponents.forEach(opp => scene.remove(opp));
    opponents = [];

    // Remove hazards and shells
    hazards.forEach(h => scene.remove(h));
    shells.forEach(s => scene.remove(s));
    hazards = [];
    shells = [];

    // Reset item boxes
    itemBoxes.forEach(box => {
        box.userData.active = true;
        box.visible = true;
    });

    // Create player kart
    playerKart = createKart(0xff4444, true);
    playerKart.position.set(0, 0, 10);
    playerKart.userData.angle = Math.PI;
    scene.add(playerKart);

    // Create opponent karts
    const startPositions = [
        { x: -5, z: 15 }, { x: 5, z: 15 },
        { x: -5, z: 20 }, { x: 5, z: 20 },
        { x: -5, z: 25 }, { x: 5, z: 25 },
        { x: -5, z: 30 }, { x: 5, z: 30 }
    ];

    for (let i = 0; i < CONFIG.numOpponents; i++) {
        const opponent = createKart(KART_COLORS[i], false);
        const pos = startPositions[i];
        opponent.position.set(pos.x, 0, pos.z);
        opponent.userData.angle = Math.PI;
        opponent.userData.aiWaypointIndex = 0;
        opponent.userData.aiTargetOffset = (Math.random() - 0.5) * 10;
        scene.add(opponent);
        opponents.push(opponent);
    }

    updateUI();
}

function updatePlayerKart(delta) {
    const kart = playerKart;
    const data = kart.userData;

    // Get current track position info
    const trackInfo = getTrackInfoAtPosition(kart.position);
    const onTrack = trackInfo.onTrack;

    // Off-track: much slower acceleration and max speed
    const frictionMultiplier = onTrack ? 1 : KART_CONFIG.offtrackAcceleration;
    const currentMaxSpeed = onTrack ? KART_CONFIG.maxSpeed : KART_CONFIG.offtrackMaxSpeed;

    // Check wrong way
    if (trackInfo.tangent) {
        const kartDir = new THREE.Vector3(
            Math.sin(data.angle),
            0,
            Math.cos(data.angle)
        );
        const dot = kartDir.dot(trackInfo.tangent);
        wrongWay = dot < -0.3;
        document.getElementById('wrong-way').style.display = wrongWay ? 'block' : 'none';
    }

    // Handle special states
    if (data.spinTime > 0) {
        data.spinTime -= delta;
        data.angle += delta * 15;
        data.speed *= 0.95;
        kart.rotation.y = data.angle;
        return;
    }

    if (data.bulletTime > 0) {
        data.bulletTime -= delta;
        data.speed = ITEMS.BULLET.speed;
        data.invincibleTime = 0.5;

        // Auto-steer on track
        if (trackInfo.tangent) {
            const targetAngle = Math.atan2(trackInfo.tangent.x, trackInfo.tangent.z);
            data.angle += (targetAngle - data.angle) * 5 * delta;
        }
    }

    // Input handling
    let acceleration = 0;
    let turning = 0;

    if (data.bulletTime <= 0) {
        if (keys['ArrowUp'] || keys['KeyW']) acceleration = 1;
        if (keys['ArrowDown'] || keys['KeyS']) acceleration = -1;
        if (keys['ArrowLeft'] || keys['KeyA']) turning = 1;
        if (keys['ArrowRight'] || keys['KeyD']) turning = -1;
    }

    // Drifting
    const wantsToDrift = keys['ShiftLeft'] || keys['ShiftRight'];
    if (wantsToDrift && Math.abs(turning) > 0 && data.speed > 50) {
        if (!isDrifting) {
            isDrifting = true;
            driftDirection = turning;
            driftTime = 0;
        }
        driftTime += delta;

        // Visual feedback for drift
        if (data.driftSparks) {
            data.driftSparks.material.opacity = Math.min(driftTime * 2, 1);
            if (driftTime > 1) data.driftSparks.material.color.setHex(0xff4400);
            if (driftTime > 2) data.driftSparks.material.color.setHex(0x4444ff);
        }

        turning = driftDirection * KART_CONFIG.driftMultiplier;
    } else if (isDrifting) {
        // Release drift - give boost based on drift time
        isDrifting = false;
        if (driftTime > 0.5) {
            const boostLevel = Math.min(Math.floor(driftTime), 3);
            data.boostTime = boostLevel * 0.3;
            playSound('boost');
        }
        driftTime = 0;
        if (data.driftSparks) {
            data.driftSparks.material.opacity = 0;
            data.driftSparks.material.color.setHex(0xffaa00);
        }
    }

    // Apply boost
    let maxSpeed = onTrack ? KART_CONFIG.maxSpeed : KART_CONFIG.offtrackMaxSpeed;
    const nitroFlash = document.getElementById('nitro-flash');
    const speedLines = document.getElementById('speed-lines');

    if (data.boostTime > 0) {
        data.boostTime -= delta;
        maxSpeed = KART_CONFIG.boostSpeed; // Boost overrides off-track penalty
        nitroFlash.style.opacity = '0.5';
        nitroFlash.classList.add('active');
        speedLines.style.opacity = '0.6';
    } else if (data.starTime > 0) {
        data.starTime -= delta;
        maxSpeed = KART_CONFIG.boostSpeed * 0.9; // Star also overrides
        data.invincibleTime = 0.5;
        nitroFlash.style.opacity = '0.3';
        nitroFlash.style.background = 'radial-gradient(ellipse at center, rgba(255,215,0,0.5) 0%, transparent 60%)';
        speedLines.style.opacity = '0.4';
    } else {
        nitroFlash.style.opacity = '0';
        nitroFlash.classList.remove('active');
        nitroFlash.style.background = '';
        speedLines.style.opacity = '0';
    }

    // Visual feedback for off-track (optional slight screen tint)
    if (!onTrack && data.boostTime <= 0 && data.starTime <= 0) {
        // Could add grass/dirt visual effect here
    }

    // Shrink effect
    if (data.shrinkTime > 0) {
        data.shrinkTime -= delta;
        kart.scale.setScalar(0.5);
        maxSpeed *= 0.6;
    } else {
        kart.scale.setScalar(1);
    }

    // Golden mushroom timer
    if (data.goldenMushroomTime > 0) {
        data.goldenMushroomTime -= delta;
        if (data.goldenMushroomTime <= 0 && playerItem.name === 'golden_mushroom') {
            playerItem = ITEMS.NONE;
            document.getElementById('item-box').textContent = playerItem.emoji;
        }
    }

    // Acceleration
    if (acceleration > 0) {
        data.speed += KART_CONFIG.acceleration * delta * frictionMultiplier;
    } else if (acceleration < 0) {
        if (data.speed > 0) {
            data.speed -= KART_CONFIG.brakeForce * delta;
        } else {
            data.speed -= KART_CONFIG.acceleration * 0.5 * delta;
        }
    }

    // Apply friction
    data.speed *= Math.pow(onTrack ? KART_CONFIG.friction : KART_CONFIG.offtrackFriction, delta * 60);

    // Speed limits
    data.speed = Math.max(-KART_CONFIG.reverseSpeed, Math.min(maxSpeed, data.speed));

    // Turning (speed-dependent)
    const turnFactor = Math.min(1, Math.abs(data.speed) / 50);
    const driftBonus = isDrifting ? KART_CONFIG.driftTurnBoost : 0;
    data.angle += turning * (KART_CONFIG.turnSpeed + driftBonus) * turnFactor * delta * Math.sign(data.speed);

    // Move kart
    const moveX = Math.sin(data.angle) * data.speed * delta;
    const moveZ = Math.cos(data.angle) * data.speed * delta;
    kart.position.x += moveX;
    kart.position.z += moveZ;

    // Update rotation with smooth tilt during turns
    kart.rotation.y = data.angle;

    // Tilt kart during turns (lean into the turn)
    const targetTilt = -turning * 0.15 * Math.min(1, data.speed / 100);
    kart.rotation.z = THREE.MathUtils.lerp(kart.rotation.z || 0, targetTilt, 0.1);

    // Slight pitch based on acceleration
    const targetPitch = acceleration * 0.03;
    kart.rotation.x = THREE.MathUtils.lerp(kart.rotation.x || 0, targetPitch, 0.1);

    // Wheel rotation
    kart.wheels.forEach((wheel, i) => {
        wheel.rotation.x += data.speed * delta * 0.5;
        if (i < 2) { // Front wheels steer
            wheel.rotation.y = -turning * 0.4;
        }
    });

    // Animate exhaust flames during boost
    if (kart.exhaustFlames) {
        const isBoosting = data.boostTime > 0 || data.starTime > 0 || data.bulletTime > 0;
        kart.exhaustFlames.forEach(flame => {
            if (isBoosting) {
                flame.material.opacity = 0.8 + Math.random() * 0.2;
                flame.scale.y = 1 + Math.random() * 0.5;
                // Color changes based on boost type
                if (data.starTime > 0) {
                    flame.material.color.setHex(0xffff00); // Yellow for star
                } else if (data.bulletTime > 0) {
                    flame.material.color.setHex(0x00aaff); // Blue for bullet
                } else {
                    flame.material.color.setHex(0xff4400); // Orange for normal boost
                }
            } else if (data.speed > 100) {
                // Small flames at high speed
                flame.material.opacity = 0.3;
                flame.scale.y = 0.5;
                flame.material.color.setHex(0xff6600);
            } else {
                flame.material.opacity = 0;
            }
        });
    }

    // Item usage
    if (keys['Space'] && !keys['_spacePrev']) {
        useItem();
    }
    keys['_spacePrev'] = keys['Space'];

    // Reset position
    if (keys['KeyR']) {
        const t = getClosestTrackT(kart.position);
        const point = track.curve.getPointAt(t);
        const tangent = track.curve.getTangentAt(t);
        kart.position.copy(point);
        kart.position.y = 0;
        data.angle = Math.atan2(tangent.x, tangent.z);
        data.speed = 0;
    }

    // Barrier collisions
    checkBarrierCollisions(kart);

    // Check lap progress
    updateLapProgress(kart);

    // Update camera
    updateCamera();
}

function updateAIKarts(delta) {
    const diffSettings = CONFIG.difficulties[CONFIG.difficulty];

    opponents.forEach((kart, index) => {
        const data = kart.userData;

        // Handle special states
        if (data.spinTime > 0) {
            data.spinTime -= delta;
            data.angle += delta * 15;
            data.speed *= 0.92;
            kart.rotation.y = data.angle;
            return;
        }

        if (data.shrinkTime > 0) {
            data.shrinkTime -= delta;
            kart.scale.setScalar(0.5);
            // Shrunk AI is much slower
            data.speed *= 0.95;
        } else {
            kart.scale.setScalar(1);
        }

        // Get target waypoint
        const numPoints = track.points.length;
        const targetIndex = (data.aiWaypointIndex + 5) % numPoints;
        const targetPoint = track.points[targetIndex];

        // Calculate target with offset for variety
        const target = new THREE.Vector3(
            targetPoint.center.x + targetPoint.normal.x * data.aiTargetOffset,
            0,
            targetPoint.center.z + targetPoint.normal.z * data.aiTargetOffset
        );

        // Calculate angle to target
        const dx = target.x - kart.position.x;
        const dz = target.z - kart.position.z;
        const targetAngle = Math.atan2(dx, dz);

        // Smooth steering - AI reacts slower than player
        let angleDiff = targetAngle - data.angle;
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

        // AI steers slower - gives player advantage in corners
        data.angle += angleDiff * 1.8 * delta;

        // Base speed for this AI - spread out the pack with more variation
        const individualVariation = 0.85 + (index * 0.02) + (Math.sin(Date.now() * 0.001 + index) * 0.03);
        let targetSpeed = KART_CONFIG.maxSpeed * diffSettings.aiSpeed * individualVariation;

        // Strong rubber banding - helps player catch up or stay competitive
        const playerProgress = playerKart.userData.totalProgress;
        const aiProgress = data.totalProgress;
        const progressDiff = playerProgress - aiProgress;

        // If AI is ahead of player, slow down significantly
        if (progressDiff < 0) {
            // AI is ahead - slow down to let player catch up
            // More aggressive slowdown the further ahead they are
            const slowdownFactor = Math.max(0.5, 1 + progressDiff * diffSettings.rubberBanding * 0.04);
            targetSpeed *= slowdownFactor;
        } else if (progressDiff > 20) {
            // Player is way ahead - AI speeds up a bit (but not too much)
            targetSpeed *= Math.min(1.1, 1 + progressDiff * 0.002);
        }

        // Hard cap AI speed based on difficulty
        const maxAISpeed = KART_CONFIG.maxSpeed * diffSettings.aiMaxSpeed;
        targetSpeed = Math.max(35, Math.min(maxAISpeed, targetSpeed));

        // Apply boost (but weaker than player's)
        if (data.boostTime > 0) {
            data.boostTime -= delta;
            targetSpeed = Math.min(KART_CONFIG.boostSpeed * 0.7, targetSpeed * 1.2);
        }

        // Slower acceleration than player
        if (data.speed < targetSpeed) {
            data.speed += KART_CONFIG.acceleration * 0.5 * delta;
        } else {
            data.speed -= KART_CONFIG.brakeForce * 0.4 * delta;
        }

        // Significant slowdown for turns - player has big advantage in corners
        if (Math.abs(angleDiff) > 0.2) {
            data.speed *= diffSettings.aiTurnPenalty;
        }
        if (Math.abs(angleDiff) > 0.5) {
            data.speed *= 0.94; // Extra penalty for medium turns
        }
        if (Math.abs(angleDiff) > 0.9) {
            data.speed *= 0.90; // Big penalty for sharp turns
        }

        data.speed = Math.max(0, Math.min(targetSpeed, data.speed));

        // Move kart
        kart.position.x += Math.sin(data.angle) * data.speed * delta;
        kart.position.z += Math.cos(data.angle) * data.speed * delta;
        kart.rotation.y = data.angle;

        // Update wheels
        kart.wheels.forEach(wheel => {
            wheel.rotation.x += data.speed * delta * 0.5;
        });

        // Update waypoint
        const distToTarget = new THREE.Vector2(
            kart.position.x - targetPoint.center.x,
            kart.position.z - targetPoint.center.z
        ).length();

        if (distToTarget < 20) {
            data.aiWaypointIndex = (data.aiWaypointIndex + 1) % numPoints;
        }

        // Barrier collisions
        checkBarrierCollisions(kart);

        // Update lap progress
        updateLapProgress(kart);

        // Random item usage - less frequent
        if (data.item !== ITEMS.NONE && Math.random() < 0.005 * diffSettings.aiAggression) {
            if (data.item.boost) {
                data.boostTime = data.item.duration * 0.7; // AI boost is weaker
            }
            data.item = ITEMS.NONE;
        }
    });
}

function checkBarrierCollisions(kart) {
    const kartRadius = 1.5;

    trackBoundaries.forEach(barrier => {
        const closest = closestPointOnSegment(
            kart.position,
            barrier.start,
            barrier.end
        );

        const dist = kart.position.distanceTo(closest);
        if (dist < kartRadius) {
            // Push kart away from barrier (gentle bump)
            const pushDir = new THREE.Vector3()
                .subVectors(kart.position, closest)
                .normalize();

            // Push kart out of the wall
            kart.position.add(pushDir.multiplyScalar(kartRadius - dist + 0.2));

            // Only slight speed reduction - just a bump
            kart.userData.speed *= 0.92;

            // Don't change angle - let player keep their direction
            // This feels much better than spinning out
        }
    });
}

function closestPointOnSegment(point, start, end) {
    const line = new THREE.Vector3().subVectors(end, start);
    const len = line.length();
    line.normalize();

    const v = new THREE.Vector3().subVectors(point, start);
    let d = v.dot(line);
    d = Math.max(0, Math.min(len, d));

    return new THREE.Vector3().addVectors(start, line.multiplyScalar(d));
}

function updateLapProgress(kart) {
    const data = kart.userData;
    const t = getClosestTrackT(kart.position);
    const segmentProgress = t * track.points.length;

    // Detect checkpoint crossing
    const checkpointZones = [0, 0.25, 0.5, 0.75];
    const currentZone = Math.floor(t * 4);
    const prevCheckpoint = data.checkpoint;

    if (currentZone !== prevCheckpoint) {
        // Check if we're going forward
        if ((currentZone === (prevCheckpoint + 1) % 4) ||
            (prevCheckpoint === 3 && currentZone === 0)) {
            data.checkpoint = currentZone;

            // Lap completion
            if (currentZone === 0 && prevCheckpoint === 3) {
                data.lap++;
                if (data.isPlayer) {
                    currentLap = data.lap;
                    playSound('lap');

                    if (currentLap > CONFIG.laps) {
                        finishRace();
                    }
                }
            }
        }
    }

    // Calculate total progress for position calculation
    data.totalProgress = (data.lap - 1) * 100 + t * 100;
}

function getClosestTrackT(position) {
    let closestT = 0;
    let closestDist = Infinity;

    for (let t = 0; t <= 1; t += 0.01) {
        const point = track.curve.getPointAt(t);
        const dist = position.distanceTo(point);
        if (dist < closestDist) {
            closestDist = dist;
            closestT = t;
        }
    }

    return closestT;
}

function getTrackInfoAtPosition(position) {
    const t = getClosestTrackT(position);
    const point = track.curve.getPointAt(t);
    const tangent = track.curve.getTangentAt(t);
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();

    const toPosition = new THREE.Vector3().subVectors(position, point);
    const distFromCenter = Math.abs(toPosition.dot(normal));

    return {
        onTrack: distFromCenter < CONFIG.trackWidth / 2,
        tangent: tangent,
        normal: normal,
        distFromCenter: distFromCenter
    };
}

function isOnTrack(x, z) {
    const pos = new THREE.Vector3(x, 0, z);
    const info = getTrackInfoAtPosition(pos);
    return info.distFromCenter < CONFIG.trackWidth / 2 + 20;
}

function updateCamera() {
    const kart = playerKart;
    const data = kart.userData;

    // Dynamic camera based on speed
    const speedFactor = Math.min(1, data.speed / KART_CONFIG.maxSpeed);
    const boostFactor = (data.boostTime > 0 || data.starTime > 0 || data.bulletTime > 0) ? 1.3 : 1;

    // Camera pulls back at higher speeds for sense of speed
    const cameraDistance = 10 + speedFactor * 4 * boostFactor;
    const cameraHeight = 4 + speedFactor * 2;
    const lookAhead = 6 + speedFactor * 6;

    // Camera offset for drifting
    const driftOffset = isDrifting ? driftDirection * 2 : 0;

    const behindX = kart.position.x - Math.sin(data.angle) * cameraDistance + Math.cos(data.angle) * driftOffset;
    const behindZ = kart.position.z - Math.cos(data.angle) * cameraDistance - Math.sin(data.angle) * driftOffset;

    const targetPos = new THREE.Vector3(behindX, kart.position.y + cameraHeight, behindZ);

    // Smoother camera movement - faster when boosting
    const lerpSpeed = boostFactor > 1 ? 0.08 : 0.06;
    camera.position.lerp(targetPos, lerpSpeed);

    // Look at point ahead of kart
    const lookAtPoint = new THREE.Vector3(
        kart.position.x + Math.sin(data.angle) * lookAhead,
        kart.position.y + 1.5,
        kart.position.z + Math.cos(data.angle) * lookAhead
    );

    camera.lookAt(lookAtPoint);

    // FOV changes with speed for more immersion
    const targetFOV = 75 + speedFactor * 15 * boostFactor;
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFOV, 0.05);
    camera.updateProjectionMatrix();
}

function updateItemBoxes(delta) {
    if (!playerKart) return;

    itemBoxes.forEach(box => {
        // Floating animation
        box.position.y = box.userData.baseY + Math.sin(Date.now() * 0.003) * 0.3;
        box.rotation.y += delta * 2;

        // Respawn timer
        if (!box.userData.active) {
            box.userData.respawnTime -= delta;
            if (box.userData.respawnTime <= 0) {
                box.userData.active = true;
                box.visible = true;
            }
        }

        // Check collision with player (use 2D distance - ignore Y)
        if (box.userData.active) {
            const dx = playerKart.position.x - box.position.x;
            const dz = playerKart.position.z - box.position.z;
            const dist2D = Math.sqrt(dx * dx + dz * dz);

            if (dist2D < 4) {
                collectItem(box);
            }

            // Check collision with AI
            opponents.forEach(opp => {
                if (box.userData.active) {
                    const adx = opp.position.x - box.position.x;
                    const adz = opp.position.z - box.position.z;
                    const aDist2D = Math.sqrt(adx * adx + adz * adz);

                    if (aDist2D < 4) {
                        // Give AI a random item
                        const items = [ITEMS.MUSHROOM, ITEMS.BANANA, ITEMS.GREEN_SHELL];
                        opp.userData.item = items[Math.floor(Math.random() * items.length)];
                        box.userData.active = false;
                        box.visible = false;
                        box.userData.respawnTime = 5;
                    }
                }
            });
        }
    });
}

function collectItem(box) {
    if (playerItem !== ITEMS.NONE) return;

    box.userData.active = false;
    box.visible = false;
    box.userData.respawnTime = 5;

    playSound('item');

    // Mario Kart style item distribution based on position
    const positionRatio = (playerPosition - 1) / CONFIG.numOpponents;
    const rand = Math.random();

    if (positionRatio >= 0.75) {
        // 1st-2nd place - defensive items only
        if (rand < 0.35) playerItem = ITEMS.BANANA;
        else if (rand < 0.65) playerItem = ITEMS.GREEN_SHELL;
        else if (rand < 0.85) playerItem = ITEMS.SUPER_HORN;
        else playerItem = ITEMS.MUSHROOM;
        playerItemCount = 1;
    } else if (positionRatio >= 0.5) {
        // 3rd-4th place - mixed items
        if (rand < 0.15) playerItem = ITEMS.BANANA;
        else if (rand < 0.30) playerItem = ITEMS.GREEN_SHELL;
        else if (rand < 0.50) playerItem = ITEMS.RED_SHELL;
        else if (rand < 0.70) playerItem = ITEMS.MUSHROOM;
        else if (rand < 0.85) {
            playerItem = ITEMS.TRIPLE_MUSHROOM;
            playerItemCount = 3;
        } else playerItem = ITEMS.SUPER_HORN;
    } else if (positionRatio >= 0.25) {
        // 5th-6th place - good items
        if (rand < 0.20) playerItem = ITEMS.RED_SHELL;
        else if (rand < 0.40) {
            playerItem = ITEMS.TRIPLE_MUSHROOM;
            playerItemCount = 3;
        }
        else if (rand < 0.55) playerItem = ITEMS.STAR;
        else if (rand < 0.70) playerItem = ITEMS.GOLDEN_MUSHROOM;
        else if (rand < 0.85) playerItem = ITEMS.BULLET;
        else playerItem = ITEMS.LIGHTNING;
    } else {
        // 7th-8th place - POWERFUL items to catch up!
        if (rand < 0.20) playerItem = ITEMS.STAR;
        else if (rand < 0.40) playerItem = ITEMS.BULLET;
        else if (rand < 0.55) playerItem = ITEMS.GOLDEN_MUSHROOM;
        else if (rand < 0.70) playerItem = ITEMS.LIGHTNING;
        else if (rand < 0.85) playerItem = ITEMS.BLUE_SHELL;
        else {
            playerItem = ITEMS.TRIPLE_MUSHROOM;
            playerItemCount = 3;
        }
    }

    if (playerItemCount === 0) playerItemCount = 1;

    // Slot machine animation effect
    animateItemSlot();
}

function animateItemSlot() {
    const itemBox = document.getElementById('item-box');
    let iterations = 0;
    const maxIterations = 15;
    const allItems = Object.values(ITEMS).filter(i => i.name !== 'none');

    const interval = setInterval(() => {
        const randomItem = allItems[Math.floor(Math.random() * allItems.length)];
        itemBox.textContent = randomItem.emoji;
        iterations++;

        if (iterations >= maxIterations) {
            clearInterval(interval);
            itemBox.textContent = playerItem.emoji;
        }
    }, 50);
}

function useItem() {
    if (playerItem === ITEMS.NONE) return;

    switch (playerItem.name) {
        case 'mushroom':
        case 'triple_mushroom':
            playSound('boost');
            // BIG instant speed boost like Mario Kart
            playerKart.userData.boostTime = playerItem.duration;
            playerKart.userData.speed = Math.max(playerKart.userData.speed, playerItem.boost);

            // Screen shake effect
            camera.position.x += (Math.random() - 0.5) * 0.5;
            camera.position.y += (Math.random() - 0.5) * 0.3;

            playerItemCount--;
            if (playerItemCount <= 0) {
                playerItem = ITEMS.NONE;
            }
            break;

        case 'golden_mushroom':
            playSound('boost');
            // Golden mushroom - unlimited boosts for a duration
            if (!playerKart.userData.goldenMushroomTime) {
                playerKart.userData.goldenMushroomTime = playerItem.unlimitedDuration;
            }
            playerKart.userData.boostTime = playerItem.duration;
            playerKart.userData.speed = Math.max(playerKart.userData.speed, playerItem.boost);
            // Don't consume - can keep using until time runs out
            if (playerKart.userData.goldenMushroomTime <= 0) {
                playerItem = ITEMS.NONE;
                playerKart.userData.goldenMushroomTime = 0;
            }
            break;

        case 'star':
            playSound('boost');
            playSound('item');
            // Star power! Invincible and FAST
            playerKart.userData.starTime = playerItem.duration;
            playerKart.userData.speed = Math.max(playerKart.userData.speed, KART_CONFIG.maxSpeed * 1.3);
            playerItem = ITEMS.NONE;
            break;

        case 'bullet':
            playSound('boost');
            // Bullet Bill - auto-pilot at extreme speed
            playerKart.userData.bulletTime = playerItem.duration;
            playerKart.userData.speed = playerItem.speed;
            playerItem = ITEMS.NONE;
            break;

        case 'banana':
            playSound('shell');
            spawnBanana();
            playerItem = ITEMS.NONE;
            break;

        case 'green_shell':
            playSound('shell');
            spawnShell('green');
            playerItem = ITEMS.NONE;
            break;

        case 'red_shell':
            playSound('shell');
            spawnShell('red');
            playerItem = ITEMS.NONE;
            break;

        case 'blue_shell':
            playSound('shell');
            spawnBlueShell();
            playerItem = ITEMS.NONE;
            break;

        case 'lightning':
            useLightning();
            playerItem = ITEMS.NONE;
            break;

        case 'super_horn':
            useSuperHorn();
            playerItem = ITEMS.NONE;
            break;
    }

    document.getElementById('item-box').textContent = playerItem.emoji;
}

function useSuperHorn() {
    playSound('hit');

    // Visual shockwave effect
    const flash = document.getElementById('nitro-flash');
    flash.style.background = 'radial-gradient(circle, rgba(255,200,0,0.8) 0%, transparent 70%)';
    flash.style.opacity = '1';
    setTimeout(() => {
        flash.style.opacity = '0';
        flash.style.background = '';
    }, 300);

    // Destroy nearby shells and spin nearby karts
    const hornRadius = ITEMS.SUPER_HORN.radius;

    // Remove nearby shells
    shells = shells.filter(shell => {
        const dist = playerKart.position.distanceTo(shell.position);
        if (dist < hornRadius) {
            scene.remove(shell);
            return false;
        }
        return true;
    });

    // Remove nearby hazards
    hazards = hazards.filter(hazard => {
        const dist = playerKart.position.distanceTo(hazard.position);
        if (dist < hornRadius) {
            scene.remove(hazard);
            return false;
        }
        return true;
    });

    // Spin nearby opponents
    opponents.forEach(opp => {
        const dist = playerKart.position.distanceTo(opp.position);
        if (dist < hornRadius && opp.userData.invincibleTime <= 0) {
            opp.userData.spinTime = 1.5;
            opp.userData.speed *= 0.3;
        }
    });
}

function spawnBanana() {
    const banana = new THREE.Group();

    // Banana shape
    const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-0.3, 0, 0),
        new THREE.Vector3(0, 0.5, 0),
        new THREE.Vector3(0.3, 0, 0)
    );

    const geometry = new THREE.TubeGeometry(curve, 10, 0.15, 8, false);
    const material = new THREE.MeshStandardMaterial({ color: 0xffff00 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.z = Math.PI / 2;
    banana.add(mesh);

    // Place behind player
    const angle = playerKart.userData.angle;
    banana.position.set(
        playerKart.position.x - Math.sin(angle) * 3,
        0.2,
        playerKart.position.z - Math.cos(angle) * 3
    );

    banana.userData = { type: 'banana' };
    scene.add(banana);
    hazards.push(banana);
}

function spawnShell(type) {
    const shell = new THREE.Group();

    const geometry = new THREE.SphereGeometry(0.6, 16, 16);
    const color = type === 'green' ? 0x00ff00 : 0xff0000;
    const material = new THREE.MeshStandardMaterial({
        color: color,
        emissive: color,
        emissiveIntensity: 0.3
    });
    const mesh = new THREE.Mesh(geometry, material);
    shell.add(mesh);

    const angle = playerKart.userData.angle;
    shell.position.copy(playerKart.position);
    shell.position.x += Math.sin(angle) * 3; // Start ahead of kart
    shell.position.z += Math.cos(angle) * 3;
    shell.position.y = 0.5;

    const shellSpeed = type === 'green' ? ITEMS.GREEN_SHELL.speed : ITEMS.RED_SHELL.speed;

    shell.userData = {
        type: type + '_shell',
        velocity: new THREE.Vector3(
            Math.sin(angle) * shellSpeed,
            0,
            Math.cos(angle) * shellSpeed
        ),
        lifetime: 15,
        bounces: 0,
        maxBounces: type === 'green' ? 5 : 0
    };

    // For red shell, find target (closest kart ahead)
    if (type === 'red') {
        const ahead = getKartAhead();
        if (ahead) {
            shell.userData.target = ahead;
            shell.userData.homingStrength = 0.08; // How quickly it turns
        }
    }

    scene.add(shell);
    shells.push(shell);
}

function spawnBlueShell() {
    const shell = new THREE.Group();

    const geometry = new THREE.SphereGeometry(0.8, 16, 16);
    const material = new THREE.MeshStandardMaterial({
        color: 0x0066ff,
        emissive: 0x0088ff,
        emissiveIntensity: 0.7
    });
    const mesh = new THREE.Mesh(geometry, material);
    shell.add(mesh);

    // Add spiky shell appearance
    const spikeGeo = new THREE.ConeGeometry(0.15, 0.4, 6);
    const spikeMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    for (let i = 0; i < 8; i++) {
        const spike = new THREE.Mesh(spikeGeo, spikeMat);
        const angle = (i / 8) * Math.PI * 2;
        spike.position.set(Math.cos(angle) * 0.7, 0, Math.sin(angle) * 0.7);
        spike.rotation.z = -Math.PI / 2;
        spike.rotation.y = -angle;
        shell.add(spike);
    }

    // Add larger wings
    const wingGeo = new THREE.BoxGeometry(1.2, 0.15, 0.6);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.set(-0.9, 0.3, 0);
    leftWing.rotation.z = 0.4;
    shell.add(leftWing);

    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.set(0.9, 0.3, 0);
    rightWing.rotation.z = -0.4;
    shell.add(rightWing);

    shell.position.copy(playerKart.position);
    shell.position.y = 8; // Start higher

    // Target first place - ALWAYS finds them
    const firstPlace = getFirstPlaceKart();
    shell.userData = {
        type: 'blue_shell',
        target: firstPlace,
        lifetime: 60, // Long lifetime to ensure it reaches target
        speed: ITEMS.BLUE_SHELL.speed,
        phase: 'rising' // rising, tracking, diving
    };

    scene.add(shell);
    shells.push(shell);

    // Warning sound for first place
    if (firstPlace === playerKart) {
        playSound('hit');
    }
}

function useLightning() {
    playSound('hit');

    // Create dramatic flash effect
    const flash = document.getElementById('nitro-flash');
    flash.style.background = 'rgba(255, 255, 0, 0.9)';
    flash.style.opacity = '1';

    // Multiple flashes like real lightning
    let flashCount = 0;
    const flashInterval = setInterval(() => {
        flash.style.opacity = flashCount % 2 === 0 ? '0.9' : '0';
        flashCount++;
        if (flashCount > 5) {
            clearInterval(flashInterval);
            flash.style.opacity = '0';
            flash.style.background = '';
        }
    }, 100);

    // Shrink and spin ALL opponents - devastating effect!
    opponents.forEach(opp => {
        if (opp.userData.invincibleTime <= 0 && opp.userData.starTime <= 0) {
            opp.userData.shrinkTime = ITEMS.LIGHTNING.shrinkDuration;
            opp.userData.spinTime = ITEMS.LIGHTNING.spinDuration;
            opp.userData.speed *= 0.2; // Massive speed loss
            // Drop their items too
            opp.userData.item = ITEMS.NONE;
        }
    });
}

function updateHazards(delta) {
    // Update hazards (bananas, etc)
    for (let index = hazards.length - 1; index >= 0; index--) {
        const hazard = hazards[index];

        // Check collision with karts
        const checkKart = (kart) => {
            if (kart.userData.invincibleTime > 0 || kart.userData.starTime > 0) return false;

            const dist = kart.position.distanceTo(hazard.position);
            if (dist < 2.5) {
                kart.userData.spinTime = ITEMS.BANANA.spinDuration;
                kart.userData.speed *= 0.3; // Big speed loss
                scene.remove(hazard);
                hazards.splice(index, 1);

                if (kart.userData.isPlayer) {
                    playSound('hit');
                }
                return true;
            }
            return false;
        };

        if (!checkKart(playerKart)) {
            for (const opp of opponents) {
                if (checkKart(opp)) break;
            }
        }
    }

    // Update shells
    for (let index = shells.length - 1; index >= 0; index--) {
        const shell = shells[index];
        const data = shell.userData;
        data.lifetime -= delta;

        if (data.lifetime <= 0) {
            scene.remove(shell);
            shells.splice(index, 1);
            continue;
        }

        // Rotate shell for visual effect
        shell.rotation.y += delta * 10;

        if (data.type === 'blue_shell') {
            // Blue shell behavior - rises, tracks along track, then dives
            if (data.target) {
                const targetPos = data.target.position.clone();
                targetPos.y = 0;

                const shellPos2D = shell.position.clone();
                shellPos2D.y = 0;

                const distToTarget = shellPos2D.distanceTo(targetPos);

                if (data.phase === 'rising') {
                    // Rise up first
                    shell.position.y += 30 * delta;
                    if (shell.position.y > 15) {
                        data.phase = 'tracking';
                    }
                } else if (data.phase === 'tracking') {
                    // Move towards target at high altitude
                    const dir = new THREE.Vector3()
                        .subVectors(targetPos, shellPos2D)
                        .normalize();

                    shell.position.x += dir.x * data.speed * delta;
                    shell.position.z += dir.z * data.speed * delta;

                    // Start diving when close
                    if (distToTarget < 25) {
                        data.phase = 'diving';
                    }
                } else if (data.phase === 'diving') {
                    // Dive towards target!
                    const dir = new THREE.Vector3()
                        .subVectors(data.target.position, shell.position)
                        .normalize();

                    shell.position.add(dir.multiplyScalar(data.speed * 1.5 * delta));

                    // Check hit
                    if (shell.position.distanceTo(data.target.position) < 4) {
                        // EXPLOSION! Big hit
                        if (data.target.userData.invincibleTime <= 0 && data.target.userData.starTime <= 0) {
                            data.target.userData.spinTime = ITEMS.BLUE_SHELL.damage;
                            data.target.userData.speed = 0;

                            // Also hit nearby karts
                            const allKarts = [playerKart, ...opponents];
                            allKarts.forEach(kart => {
                                if (kart !== data.target) {
                                    const dist = kart.position.distanceTo(data.target.position);
                                    if (dist < 10 && kart.userData.invincibleTime <= 0) {
                                        kart.userData.spinTime = 1.5;
                                        kart.userData.speed *= 0.3;
                                    }
                                }
                            });

                            if (data.target === playerKart) {
                                playSound('hit');
                            }
                        }
                        scene.remove(shell);
                        shells.splice(index, 1);
                    }
                }
            }
        } else if (data.type === 'red_shell') {
            // Red shell - strong homing
            if (data.target && data.target.userData) {
                const targetPos = data.target.position.clone();
                targetPos.y = shell.position.y;

                const dir = new THREE.Vector3()
                    .subVectors(targetPos, shell.position)
                    .normalize();

                // Smooth homing - gradually turn towards target
                const currentDir = data.velocity.clone().normalize();
                const newDir = currentDir.lerp(dir, data.homingStrength);
                data.velocity = newDir.multiplyScalar(ITEMS.RED_SHELL.speed);
            }

            shell.position.add(data.velocity.clone().multiplyScalar(delta));

            // Check hit on all karts
            const allKarts = [playerKart, ...opponents];
            for (const kart of allKarts) {
                if (kart.userData.invincibleTime <= 0 && kart.userData.starTime <= 0 &&
                    shell.position.distanceTo(kart.position) < 2.5) {
                    kart.userData.spinTime = ITEMS.RED_SHELL.damage;
                    kart.userData.speed *= 0.2;
                    scene.remove(shell);
                    shells.splice(index, 1);

                    if (kart === playerKart) {
                        playSound('hit');
                    }
                    break;
                }
            }
        } else {
            // Green shell - straight line with bouncing
            shell.position.add(data.velocity.clone().multiplyScalar(delta));

            // Bounce off track edges
            const trackInfo = getTrackInfoAtPosition(shell.position);
            if (!trackInfo.onTrack && data.bounces < data.maxBounces) {
                data.velocity.reflect(trackInfo.normal);
                data.bounces++;
            } else if (!trackInfo.onTrack && data.bounces >= data.maxBounces) {
                // Destroy after too many bounces
                scene.remove(shell);
                shells.splice(index, 1);
                continue;
            }

            // Check hit on all karts
            const allKarts = [playerKart, ...opponents];
            for (const kart of allKarts) {
                if (kart.userData.invincibleTime <= 0 && kart.userData.starTime <= 0 &&
                    shell.position.distanceTo(kart.position) < 2.5) {
                    kart.userData.spinTime = ITEMS.GREEN_SHELL.damage;
                    kart.userData.speed *= 0.3;
                    scene.remove(shell);
                    shells.splice(index, 1);

                    if (kart === playerKart) {
                        playSound('hit');
                    }
                    break;
                }
            }
        }
    }
}

function getKartAhead() {
    const allKarts = [playerKart, ...opponents];
    allKarts.sort((a, b) => b.userData.totalProgress - a.userData.totalProgress);

    const playerIndex = allKarts.indexOf(playerKart);
    if (playerIndex > 0) {
        return allKarts[playerIndex - 1];
    }
    return null;
}

function getFirstPlaceKart() {
    const allKarts = [playerKart, ...opponents];
    allKarts.sort((a, b) => b.userData.totalProgress - a.userData.totalProgress);
    return allKarts[0];
}

function calculatePositions() {
    const allKarts = [playerKart, ...opponents];
    allKarts.sort((a, b) => b.userData.totalProgress - a.userData.totalProgress);

    playerPosition = allKarts.indexOf(playerKart) + 1;
}

function updateUI() {
    const data = playerKart.userData;

    // Speed with boost indication
    const speed = Math.abs(Math.round(data.speed));
    const speedEl = document.getElementById('speed-value');
    speedEl.textContent = speed;

    // Add boosting class for visual feedback
    const isBoosting = data.boostTime > 0 || data.starTime > 0 || data.bulletTime > 0;
    speedEl.classList.toggle('boosting', isBoosting);

    // Position with first place highlighting
    const posEl = document.getElementById('position');
    const suffix = ['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th'][playerPosition - 1];
    posEl.innerHTML = `${playerPosition}<sup>${suffix}</sup>`;
    posEl.classList.toggle('first', playerPosition === 1);

    // Animate position change
    if (posEl.dataset.lastPos !== String(playerPosition)) {
        posEl.style.transform = 'scale(1.2)';
        setTimeout(() => posEl.style.transform = '', 200);
        posEl.dataset.lastPos = String(playerPosition);
    }

    // Lap
    const lapEl = document.querySelector('.current-lap');
    lapEl.textContent = Math.min(currentLap, CONFIG.laps);

    // Timer
    const minutes = Math.floor(raceTime / 60);
    const seconds = Math.floor(raceTime % 60);
    const millis = Math.floor((raceTime % 1) * 1000);
    document.getElementById('timer').textContent =
        `${minutes}:${seconds.toString().padStart(2, '0')}.${millis.toString().padStart(3, '0')}`;

    // Item box animation
    const itemBox = document.getElementById('item-box');
    itemBox.classList.toggle('has-item', playerItem !== ITEMS.NONE);

    // Boost bar with gradient levels
    const boostFill = document.getElementById('boost-fill');
    const boostPercent = Math.min(100, (driftTime / 3) * 100);
    boostFill.style.width = isDrifting ? `${boostPercent}%` : '100%';

    if (isDrifting) {
        if (driftTime > 2) {
            boostFill.style.background = 'linear-gradient(90deg, #ff4400, #ff0000)';
        } else if (driftTime > 1) {
            boostFill.style.background = 'linear-gradient(90deg, #ffaa00, #ff4400)';
        } else {
            boostFill.style.background = 'linear-gradient(90deg, #00ccff, #00ffcc)';
        }
    } else if (isBoosting) {
        boostFill.style.background = 'linear-gradient(90deg, #ff6600, #ffcc00)';
    } else {
        boostFill.style.background = 'linear-gradient(90deg, #00ccff, #00ffcc)';
    }
}

function updateMinimap() {
    if (!minimapCtx) return;

    minimapCtx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    minimapCtx.fillRect(0, 0, 200, 200);

    // Draw track
    minimapCtx.strokeStyle = '#666';
    minimapCtx.lineWidth = 4;
    minimapCtx.beginPath();

    const scale = 0.5;
    const offsetX = 100;
    const offsetY = 100;

    for (let t = 0; t <= 1; t += 0.02) {
        const point = track.curve.getPointAt(t);
        const x = point.x * scale + offsetX;
        const y = point.z * scale + offsetY;

        if (t === 0) minimapCtx.moveTo(x, y);
        else minimapCtx.lineTo(x, y);
    }
    minimapCtx.closePath();
    minimapCtx.stroke();

    // Draw opponents
    opponents.forEach((opp, i) => {
        minimapCtx.fillStyle = '#' + KART_COLORS[i].toString(16).padStart(6, '0');
        minimapCtx.beginPath();
        minimapCtx.arc(
            opp.position.x * scale + offsetX,
            opp.position.z * scale + offsetY,
            4, 0, Math.PI * 2
        );
        minimapCtx.fill();
    });

    // Draw player
    minimapCtx.fillStyle = '#ff4444';
    minimapCtx.beginPath();
    minimapCtx.arc(
        playerKart.position.x * scale + offsetX,
        playerKart.position.z * scale + offsetY,
        6, 0, Math.PI * 2
    );
    minimapCtx.fill();
}

function finishRace() {
    gameState = 'finished';
    stopMusic();
    stopEngineSound();

    // Play victory or finish sound
    if (playerPosition === 1) {
        playVictoryFanfare();
    } else {
        playSound('lap');
    }

    const completeEl = document.getElementById('race-complete');
    const positionEl = document.getElementById('final-position');
    const timeEl = document.getElementById('final-time');

    const suffix = ['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th'][playerPosition - 1];
    positionEl.innerHTML = `<span style="font-size: 48px; color: ${playerPosition === 1 ? '#ffcc00' : '#fff'}">${playerPosition}${suffix} Place!</span>`;

    const minutes = Math.floor(raceTime / 60);
    const seconds = Math.floor(raceTime % 60);
    const millis = Math.floor((raceTime % 1) * 1000);
    timeEl.textContent = `Time: ${minutes}:${seconds.toString().padStart(2, '0')}.${millis.toString().padStart(3, '0')}`;

    completeEl.style.display = 'flex';
}

function playVictoryFanfare() {
    if (!audioContext || !masterGain) return;
    const now = audioContext.currentTime;

    // Victory melody
    const melody = [
        { freq: 523, time: 0, dur: 0.2 },
        { freq: 659, time: 0.15, dur: 0.2 },
        { freq: 784, time: 0.3, dur: 0.2 },
        { freq: 1047, time: 0.45, dur: 0.5 },
        { freq: 784, time: 0.7, dur: 0.15 },
        { freq: 1047, time: 0.85, dur: 0.8 }
    ];

    melody.forEach(note => {
        const osc = audioContext.createOscillator();
        const gain = audioContext.createGain();
        osc.type = 'square';
        osc.frequency.value = note.freq;
        gain.gain.setValueAtTime(0.3, now + note.time);
        gain.gain.exponentialRampToValueAtTime(0.01, now + note.time + note.dur);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now + note.time);
        osc.stop(now + note.time + note.dur);
    });
}

// ============================================
// Animation Loop
// ============================================

let lastTime = 0;

function animate(currentTime = 0) {
    requestAnimationFrame(animate);

    const delta = Math.min((currentTime - lastTime) / 1000, 0.1);
    lastTime = currentTime;

    if (gameState === 'racing') {
        raceTime += delta;

        updatePlayerKart(delta);
        updateAIKarts(delta);
        updateItemBoxes(delta);
        updateHazards(delta);
        calculatePositions();
        updateUI();
        updateMinimap();
        updateEngineSound();
    }

    // Animate item boxes even in menu
    itemBoxes.forEach(box => {
        box.rotation.y += delta * 2;
        if (box.userData.baseY) {
            box.position.y = box.userData.baseY + Math.sin(Date.now() * 0.003) * 0.3;
        }
    });

    renderer.render(scene, camera);
}

// Initialize the game when DOM is ready
function safeInit() {
    // Set up event listeners FIRST so buttons always work
    setupEventListeners();
    console.log('Event listeners set up');

    try {
        init();
        console.log('Game initialized successfully');
    } catch (e) {
        console.error('Game init error:', e);
        alert('Game failed to initialize: ' + e.message);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeInit);
} else {
    safeInit();
}

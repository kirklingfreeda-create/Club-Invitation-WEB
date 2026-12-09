import * as THREE from "three";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const PASS_W = 2.12;
const PASS_H = PASS_W * (538 / 1500);
const MACHINE_W = 3.2;
const BODY_TOP = 0.34;
const BODY_BOT = -0.44;
const FRONT_Z = 0.2;
const BODY_D = 0.54;
const BACK_Z = FRONT_Z - BODY_D;
const SLOT_FRONT = 0.035;
const SLOT_REAR = -0.095;
const SLOT_Z = (SLOT_FRONT + SLOT_REAR) / 2;
const CARD_GAP = 0.28;
const READY_Y = BODY_TOP + CARD_GAP + PASS_H * 0.5;
const SLOT_FEED_Y = BODY_TOP + PASS_H * 0.08;
const SUNK_Y = BODY_BOT - PASS_H * 0.55;
const SHOW_Y = BODY_TOP + PASS_H * 0.46;
const SHOW_Z = FRONT_Z + 0.22;
const THICK = 0.024;
const READER_SCALE = 0.8;

let active = false;
let started = false;

export function scannerActive() {
  return active;
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function makeGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  glow.addColorStop(0, "rgba(255,255,255,0.95)");
  glow.addColorStop(0.35, "rgba(255,255,255,0.35)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeShadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
  glow.addColorStop(0, "rgba(0,0,0,0.55)");
  glow.addColorStop(0.55, "rgba(0,0,0,0.16)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

function paintPass(name, onPainted) {
  const canvas = document.createElement("canvas");
  canvas.width = 1500;
  canvas.height = 538;
  const ctx = canvas.getContext("2d");
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const drawText = () => {
    const len = [...name].length;
    ctx.fillStyle = "#1b1b1f";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `600 ${Math.max(32, Math.min(46, 200 / Math.max(len, 1)))}px "Noto Sans SC", "PingFang SC", sans-serif`;
    ctx.fillText(name, 124, 228, 430);
    ctx.font = `600 ${Math.max(26, Math.min(36, 140 / Math.max(len, 1)))}px "Noto Sans SC", "PingFang SC", sans-serif`;
    ctx.fillText(name, 1168, 228, 250);
    ctx.textAlign = "left";
    ctx.font = "600 32px \"Noto Sans SC\", \"PingFang SC\", sans-serif";
    ctx.fillStyle = "#f7f4ee";
    ctx.fillRect(890, 186, 140, 44);
    ctx.fillStyle = "#1b1b1f";
    ctx.fillText(clock, 904, 208);
    ctx.fillStyle = "#f7f4ee";
    ctx.fillRect(1318, 308, 150, 32);
    ctx.fillStyle = "#1b1b1f";
    ctx.textAlign = "left";
    ctx.fillText(clock, 1322, 326);
    texture.needsUpdate = true;
    onPainted?.(canvas);
  };

  const image = new Image();
  image.onload = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    drawText();
  };
  image.src = "./assets/boarding-pass.webp";
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (image.complete && image.naturalWidth) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        drawText();
      }
    });
  }
  return texture;
}

function traceTicket(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const data = canvas.getContext("2d").getImageData(0, 0, w, h).data;
  const step = 5;
  const cols = Math.ceil(w / step);
  const rows = Math.ceil(h / step);
  const mask = new Uint8Array(cols * rows);
  const at = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && mask[r * cols + c];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x = Math.min(w - 1, c * step + 2);
      const y = Math.min(h - 1, r * step + 2);
      if (data[(y * w + x) * 4 + 3] > 48) mask[r * cols + c] = 1;
    }
  }
  let sc = -1;
  let sr = -1;
  for (let r = 0; r < rows && sc < 0; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (at(c, r) && !at(c - 1, r)) { sc = c; sr = r; break; }
    }
  }
  if (sc < 0) return [];
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const raw = [];
  let c = sc;
  let r = sr;
  let dir = 0;
  for (let n = 0; n < cols * rows; n += 1) {
    raw.push([c, r]);
    let found = false;
    for (let k = 0; k < 8; k += 1) {
      const nd = (dir + 6 + k) % 8;
      const nc = c + dirs[nd][0];
      const nr = r + dirs[nd][1];
      if (at(nc, nr)) {
        c = nc;
        r = nr;
        dir = nd;
        found = true;
        break;
      }
    }
    if (!found || (c === sc && r === sr && raw.length > 12)) break;
  }
  const points = [];
  for (let i = 0; i < raw.length; i += 2) {
    const [pc, pr] = raw[i];
    points.push([
      ((pc * step) / w - 0.5) * PASS_W,
      (0.5 - (pr * step) / h) * PASS_H,
    ]);
  }
  return points;
}

function roundedBox(w, h, d, radius, bevel = 0.016) {
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw - 0.001, hh - 0.001);
  shape.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);
  shape.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
  shape.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
  shape.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: 8,
    curveSegments: 20,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function paintScreen(word, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 180;
  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const redraw = (nextWord, nextColor) => {
    ctx.fillStyle = "#121418";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = nextColor;
    ctx.font = "700 96px ui-monospace, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(nextWord, canvas.width / 2, canvas.height / 2 + 2);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.fillStyle = "#121418";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = nextColor;
    const step = 7;
    for (let y = 6; y < canvas.height; y += step) {
      for (let x = 6; x < canvas.width; x += step) {
        const i = (y * canvas.width + x) * 4;
        if (pixels[i] > 48) {
          ctx.beginPath();
          ctx.arc(x, y, 2.15, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    texture.needsUpdate = true;
  };
  redraw(word, color);
  texture.userData.redraw = redraw;
  return texture;
}

export function startScanner(name) {
  if (started) return;
  started = true;
  active = true;

  const pane = document.getElementById("scanPane");
  const canvas = document.getElementById("scanCanvas");
  const caption = document.getElementById("scanHint");
  const cursor = document.getElementById("scanCursor");
  if (!pane || !canvas) return;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0xe4e8ec, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe4e8ec);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.58;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xf7f8fb, 0xc5ccd6, 0.32));
  const key = new THREE.DirectionalLight(0xfffaf4, 1.55);
  key.position.set(-0.8, 8.2, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 16;
  key.shadow.camera.left = -2.6;
  key.shadow.camera.right = 2.6;
  key.shadow.camera.top = 2.2;
  key.shadow.camera.bottom = -1.6;
  key.shadow.bias = -0.0005;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xeef2f6, 0.18);
  fill.position.set(0.4, 0.2, 6.2);
  scene.add(fill);
  const faceKey = new THREE.DirectionalLight(0xfff6ee, 0.55);
  faceKey.position.set(-1.5, 4.6, 5.2);
  scene.add(faceKey);
  const spec = new THREE.DirectionalLight(0xffffff, 0.48);
  spec.position.set(-2.4, 6.8, 4.6);
  scene.add(spec);
  const rimLight = new THREE.DirectionalLight(0xffffff, 0.62);
  rimLight.position.set(2.4, 3.4, -5.2);
  scene.add(rimLight);
  const sideL = new THREE.DirectionalLight(0xf7fbff, 0.24);
  sideL.position.set(-5.6, 1.6, 2.8);
  scene.add(sideL);
  const sideR = new THREE.DirectionalLight(0xf7fbff, 0.2);
  sideR.position.set(5.6, 1.6, 2.8);
  scene.add(sideR);
  const backL = new THREE.DirectionalLight(0xf4f7fb, 0.2);
  backL.position.set(-4.4, 1.8, -3.8);
  scene.add(backL);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 40);
  const baseCam = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();

  const metal = new THREE.MeshPhysicalMaterial({
    color: 0xd4dbe3,
    metalness: 0.88,
    roughness: 0.3,
    clearcoat: 0.22,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.68,
  });
  const panelMat = metal.clone();
  panelMat.color = new THREE.Color(0xe3e9ef);
  panelMat.roughness = 0.2;
  panelMat.metalness = 0.94;
  panelMat.clearcoat = 0.48;
  panelMat.clearcoatRoughness = 0.18;
  panelMat.envMapIntensity = 1.05;
  const highlightMat = metal.clone();
  highlightMat.color = new THREE.Color(0xf5f8fb);
  highlightMat.roughness = 0.1;
  highlightMat.metalness = 0.97;
  highlightMat.clearcoat = 0.62;
  highlightMat.clearcoatRoughness = 0.12;
  highlightMat.envMapIntensity = 1.2;
  const wellMat = new THREE.MeshStandardMaterial({
    color: 0x5c656e,
    roughness: 0.42,
    metalness: 0.7,
  });
  const cavityMat = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.62, metalness: 0.08 });
  const groove = new THREE.MeshStandardMaterial({ color: 0x1c2128, roughness: 0.55, metalness: 0.4 });

  const machine = new THREE.Group();
  machine.name = "reader";
  const shade = (mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  const housing = new THREE.Group();
  housing.name = "housing";
  const slot = new THREE.Group();
  slot.name = "slot";
  const display = new THREE.Group();
  display.name = "display";
  const button = new THREE.Group();
  button.name = "button";
  machine.add(housing, slot, display, button);

  const skin = 0.072;
  const deckY = BODY_TOP - skin;
  const shellBevel = 0.04;
  const shell = shade(new THREE.Mesh(roundedBox(MACHINE_W, deckY - BODY_BOT, BODY_D, 0.095, shellBevel), metal));
  shell.position.set(0, (deckY + BODY_BOT) / 2, (FRONT_Z + BACK_Z) / 2);
  housing.add(shell);
  const edgeMat = metal.clone();
  edgeMat.roughness = 0.24;
  edgeMat.metalness = 0.88;
  edgeMat.clearcoat = 0.32;
  const edgeR = 0.034;
  const bodyH = deckY - BODY_BOT;
  const edgeLen = Math.max(0.08, bodyH - edgeR * 2.15);
  const edgeX = MACHINE_W * 0.5 - edgeR * 0.62;
  const edgeY = (deckY + BODY_BOT) / 2;
  [-1, 1].forEach((side) => {
    [FRONT_Z - 0.012, BACK_Z + 0.012].forEach((z) => {
      const edge = shade(new THREE.Mesh(new THREE.CapsuleGeometry(edgeR, edgeLen, 7, 20), edgeMat));
      edge.position.set(side * edgeX, edgeY, z);
      housing.add(edge);
    });
  });
  const topSpan = MACHINE_W - 0.18;
  const lipD = FRONT_Z - SLOT_FRONT - 0.008;
  const lip = shade(new THREE.Mesh(roundedBox(MACHINE_W - 0.04, skin, lipD, 0.018, 0.008), metal));
  lip.position.set(0, deckY + skin / 2, FRONT_Z - lipD / 2);
  housing.add(lip);
  const railD = Math.max(0.04, SLOT_REAR - BACK_Z);
  const railY = deckY + skin / 2;
  const rear = shade(new THREE.Mesh(roundedBox(MACHINE_W, skin, railD, 0.095, 0.03), metal));
  rear.position.set(0, railY, BACK_Z + railD / 2);
  housing.add(rear);
  const rearCornerR = 0.048;
  const rearCapLen = Math.max(0.02, railD - rearCornerR * 2);
  [-1, 1].forEach((side) => {
    const cap = shade(new THREE.Mesh(new THREE.CapsuleGeometry(rearCornerR, rearCapLen, 8, 22), edgeMat));
    cap.rotation.x = Math.PI / 2;
    cap.position.set(
      side * (MACHINE_W * 0.5 - rearCornerR),
      deckY + skin - rearCornerR,
      BACK_Z + railD / 2,
    );
    housing.add(cap);
  });
  const mouthTop = BODY_TOP - 0.006;
  const mouthBot = deckY + 0.004;
  const cavity = new THREE.Mesh(
    new THREE.BoxGeometry(topSpan, mouthTop - mouthBot, Math.max(0.02, SLOT_FRONT - SLOT_REAR - 0.008)),
    cavityMat,
  );
  cavity.position.set(0, (mouthTop + mouthBot) / 2, SLOT_Z);
  slot.add(cavity);

  const ventW = 0.015;
  const ventH = 0.04;
  const ventD = 0.02;
  const ventPitch = 0.036;
  const ventY = deckY + skin / 2;
  const ventZ = FRONT_Z + 0.004;
  const addFrontVents = (centerX, count) => {
    const start = centerX - ((count - 1) * ventPitch) / 2;
    for (let i = 0; i < count; i += 1) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(ventW, ventH, ventD), cavityMat);
      vent.position.set(start + i * ventPitch, ventY, ventZ);
      vent.castShadow = true;
      slot.add(vent);
    }
  };
  addFrontVents(-1.08, 10);
  addFrontVents(1.08, 10);

  const faceZ = FRONT_Z + shellBevel + 0.02;
  const addInsetPanel = (w, h, x, y, radius) => {
    const well = shade(new THREE.Mesh(
      roundedBox(w + 0.018, h + 0.018, 0.012, Math.min(radius + 0.006, (h + 0.018) * 0.5 - 0.002), 0.003),
      wellMat,
    ));
    well.position.set(x, y, faceZ - 0.01);
    display.add(well);
    const plate = shade(new THREE.Mesh(roundedBox(w, h, 0.012, radius, 0.008), panelMat));
    plate.position.set(x, y, faceZ + 0.004);
    display.add(plate);
    const lip = shade(new THREE.Mesh(roundedBox(Math.max(0.08, w - 0.04), 0.01, 0.005, 0.004, 0.002), highlightMat));
    lip.position.set(x, y + h * 0.5 - 0.012, faceZ + 0.012);
    display.add(lip);
  };
  addInsetPanel(MACHINE_W - 0.42, 0.145, 0, 0.162, 0.03);
  addInsetPanel(0.64, 0.32, -1.08, -0.155, 0.05);
  addInsetPanel(0.58, 0.34, 1.14, -0.15, 0.05);
  const bayY = -0.15;
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x07090c,
    metalness: 0.05,
    roughness: 0.18,
    clearcoat: 0.6,
    clearcoatRoughness: 0.25,
    envMapIntensity: 0.65,
  });
  const screenWell = shade(new THREE.Mesh(roundedBox(1.22, 0.34, 0.018, 0.05, 0.005), cavityMat));
  screenWell.position.set(-0.02, bayY, faceZ - 0.02);
  display.add(screenWell);
  const bezel = new THREE.Mesh(roundedBox(1.16, 0.3, 0.014, 0.042, 0.004), glass);
  bezel.position.set(-0.02, bayY, faceZ - 0.008);
  bezel.receiveShadow = true;
  display.add(bezel);
  const screenTexture = paintScreen("READY", "#f2f5f8");
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.02, 0.2),
    new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false, depthWrite: false }),
  );
  screen.position.set(-0.02, bayY, faceZ + 0.012);
  screen.renderOrder = 2;
  display.add(screen);

  const buttonX = 1.14;
  const well = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.072, 0.008, 28),
    new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.45, metalness: 0.35 }),
  );
  well.rotation.x = Math.PI / 2;
  well.position.set(buttonX, bayY, faceZ + 0.008);
  button.add(well);
  const ringMat = metal.clone();
  ringMat.color = new THREE.Color(0xf7f9fb);
  ringMat.roughness = 0.22;
  ringMat.metalness = 0.88;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.008, 12, 36), ringMat);
  ring.position.set(buttonX, bayY, faceZ + 0.016);
  button.add(ring);
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 0.008, 28),
    new THREE.MeshStandardMaterial({ color: 0x0c0e12, roughness: 0.35, metalness: 0.25 }),
  );
  inner.rotation.x = Math.PI / 2;
  inner.position.set(buttonX, bayY, faceZ + 0.012);
  button.add(inner);
  const led = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.01, 20),
    metal.clone(),
  );
  led.material.roughness = 0.22;
  led.material.metalness = 0.85;
  led.rotation.x = Math.PI / 2;
  led.position.set(buttonX, bayY, faceZ + 0.016);
  button.add(led);
  const lamp = new THREE.PointLight(0xffb020, 0, 0.8, 2);
  lamp.position.set(buttonX, bayY, faceZ + 0.08);
  button.add(lamp);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0,
  }));
  halo.position.set(buttonX, bayY, faceZ + 0.03);
  halo.scale.set(0.2, 0.2, 1);
  button.add(halo);
  machine.scale.setScalar(READER_SCALE);
  scene.add(machine);

  const pass = new THREE.Group();
  const faceGeo = new THREE.PlaneGeometry(PASS_W, PASS_H, 28, 10);
  const backGeo = faceGeo.clone();
  const cardBase = Float32Array.from(faceGeo.attributes.position.array);
  let rimGeo = null;
  let rimBase = null;
  const passTexture = paintPass(name, (painted) => {
    const points = traceTicket(painted);
    if (points.length < 8) return;
    const n = points.length;
    const position = new Float32Array(n * 6);
    const index = [];
    rimBase = [];
    for (let i = 0; i < n; i += 1) {
      position[i * 6] = points[i][0];
      position[i * 6 + 1] = points[i][1];
      position[i * 6 + 2] = THICK * 0.5;
      position[i * 6 + 3] = points[i][0];
      position[i * 6 + 4] = points[i][1];
      position[i * 6 + 5] = -THICK * 0.5;
      rimBase.push(points[i][0], points[i][1]);
      const j = (i + 1) % n;
      const a = i * 2;
      const b = a + 1;
      const c = j * 2;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
    rimGeo = new THREE.BufferGeometry();
    rimGeo.setAttribute("position", new THREE.BufferAttribute(position, 3));
    rimGeo.setIndex(index);
    rimGeo.computeVertexNormals();
    const rim = new THREE.Mesh(rimGeo, new THREE.MeshStandardMaterial({
      color: 0xf2eadc,
      roughness: 0.48,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }));
    pass.add(rim);
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: passTexture,
    roughness: 0.58,
    metalness: 0,
    envMapIntensity: 0.38,
    transparent: true,
    alphaTest: 0.35,
    depthWrite: true,
  });
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.castShadow = true;
  face.receiveShadow = true;
  const back = new THREE.Mesh(backGeo, new THREE.MeshStandardMaterial({
    map: passTexture,
    color: 0xd4cbbd,
    roughness: 0.86,
    metalness: 0,
    transparent: true,
    alphaTest: 0.35,
    depthWrite: true,
    side: THREE.DoubleSide,
  }));
  pass.add(face, back);
  const bodyTop = BODY_TOP * READER_SCALE;
  const bodyBot = BODY_BOT * READER_SCALE;
  const machineHalf = MACHINE_W * READER_SCALE * 0.5;
  const slotZ = SLOT_Z * READER_SCALE;
  const restX = 0;
  const restY = bodyTop + 0.32 + PASS_H * 0.5;
  const exitX = machineHalf + 0.62;
  pass.position.set(0, reduceMotion ? restY : restY + 0.7, slotZ);
  pass.renderOrder = 0;
  faceMat.opacity = reduceMotion ? 1 : 0;
  back.material.opacity = faceMat.opacity;
  scene.add(pass);

  let waveAmt = reduceMotion ? 0 : 1;
  const flutter = (time) => {
    const flat = dragging || phase === "feed" || phase === "success" || phase === "reset" || phase === "drop";
    waveAmt += ((flat ? 0 : 1) - waveAmt) * 0.42;
    const bow = (0.028 + 0.012 * Math.sin(time * 0.55)) * waveAmt;
    const curl = (0.014 + 0.008 * Math.sin(time * 0.37 + 1.2)) * waveAmt;
    const ripple = 0.007 * Math.sin(time * 0.8) * waveAmt;
    const write = (attr, base, zOff) => {
      for (let i = 0; i < attr.count; i += 1) {
        const x = base[i * 3];
        const y = base[i * 3 + 1];
        const u = x / PASS_W;
        const v = y / PASS_H;
        const z = Math.sin(u * Math.PI) * bow
          + Math.sin(v * Math.PI + time * 0.4) * curl
          + zOff;
        const yShift = Math.sin(u * 3.2 + time * 0.7) * ripple;
        attr.setXYZ(i, x, y + yShift, z);
      }
      attr.needsUpdate = true;
    };
    write(faceGeo.attributes.position, cardBase, THICK * 0.5);
    write(backGeo.attributes.position, cardBase, -THICK * 0.5);
    faceGeo.computeVertexNormals();
    backGeo.computeVertexNormals();
    if (rimGeo && rimBase) {
      const attr = rimGeo.attributes.position;
      for (let i = 0; i < rimBase.length / 2; i += 1) {
        const x = rimBase[i * 2];
        const y = rimBase[i * 2 + 1];
        const u = x / PASS_W;
        const v = y / PASS_H;
        const z = Math.sin(u * Math.PI) * bow + Math.sin(v * Math.PI + time * 0.4) * curl;
        const yShift = Math.sin(u * 3.2 + time * 0.7) * ripple;
        attr.setXYZ(i * 2, x, y + yShift, z + THICK * 0.5);
        attr.setXYZ(i * 2 + 1, x, y + yShift, z - THICK * 0.5);
      }
      attr.needsUpdate = true;
    }
  };

  const shadowMap = makeShadowTexture();
  const passShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(PASS_W * 0.92, PASS_H * 0.72),
    new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, toneMapped: false }),
  );
  passShadow.position.z = -0.08;
  scene.add(passShadow);
  const machineShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(MACHINE_W * 1.15, 0.72),
    new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, opacity: 0.38, toneMapped: false }),
  );
  machineShadow.position.set(0, BODY_BOT - 0.02, 0.05);
  scene.add(machineShadow);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -slotZ);
  const hitPoint = new THREE.Vector3();
  const captionAnchor = new THREE.Vector3();

  let phase = reduceMotion ? "idle" : "enter";
  let enterT = 0;
  let dragging = false;
  let seated = false;
  let grabOX = 0;
  let grabOY = 0;
  let lastDragAt = 0;
  let dragSpeed = 0;
  let readTime = 0;
  let swipeLeft = 0;
  let seatAmt = 0;
  let seatTime = 0;
  let seatX = 0;
  let status = "READY";
  let shake = 0;
  let successT = 0;
  let faded = false;
  let vx = 0;
  let vy = 0;
  let vz = 0;
  let spinX = 0;
  let spinZ = 0;
  let hitLip = false;
  let pivotY = 0;
  let pivotZ = 0;
  const swipe = [];
  const clock = new THREE.Clock();

  const fit = () => {
    const width = pane.clientWidth || window.innerWidth;
    const height = pane.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    const aspect = width / Math.max(height, 1);
    const lookY = bodyTop - 0.02;
    const topY = restY + PASS_H * 0.5 + 0.22;
    const botY = bodyBot - 0.62;
    const spanY = Math.max(topY - lookY, lookY - botY) * 2;
    const fill = width < 780 ? 0.78 : 0.6;
    const viewW = Math.max((MACHINE_W * READER_SCALE) / fill, spanY * aspect);
    const viewH = viewW / aspect;
    camera.left = -viewW / 2;
    camera.right = viewW / 2;
    camera.top = viewH / 2;
    camera.bottom = -viewH / 2;
    const dist = 14;
    const tilt = 13 * Math.PI / 180;
    baseCam.set(0, lookY + Math.sin(tilt) * dist, Math.cos(tilt) * dist);
    lookTarget.set(0, lookY, 0);
    camera.position.copy(baseCam);
    camera.lookAt(lookTarget);
    camera.updateProjectionMatrix();
  };
  fit();
  window.addEventListener("resize", fit);

  const setStatus = (next) => {
    if (status === next) return;
    status = next;
    const color = {
      READY: "#e8edf2",
      READING: "#ffb020",
      ERROR: "#ff453a",
      SUCCESS: "#34c759",
    }[next];
    screenTexture.userData.redraw(next, color);
    if (next === "SUCCESS") caption.textContent = "Access granted";
    else caption.innerHTML = "Swipe <strong>boarding pass</strong> to enter";
  };

  const applyLamp = (now) => {
    const reading = status === "READING";
    const pulse = reading ? 0.35 + 0.65 * Math.abs(Math.sin(now * 0.02)) : 1;
    const errorOn = Math.sin(now * 0.028) > 0;
    const map = {
      READY: { color: 0x000000, intensity: 0, halo: 0 },
      READING: { color: 0xffb020, intensity: 1.15 * pulse, halo: 0.85 * pulse },
      ERROR: { color: 0xff3b30, intensity: errorOn ? 1.7 : 0.06, halo: errorOn ? 1 : 0.04 },
      SUCCESS: { color: 0x34c759, intensity: 1.45, halo: 1 },
    }[status];
    led.material.emissive.setHex(map.color);
    led.material.color.setHex(map.color === 0 ? 0x3a3834 : map.color);
    lamp.color.setHex(map.color || 0xffb020);
    lamp.intensity = map.intensity;
    halo.material.color.setHex(map.color || 0xffffff);
    halo.material.opacity = map.halo;
  };

  const pointerHit = (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray.intersectPlane(plane, hitPoint) ? hitPoint : null;
  };

  const overPass = (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    return raycaster.intersectObject(face, false).length > 0;
  };

  const beginError = () => {
    dragging = false;
    seated = false;
    phase = "error";
    shake = 1;
    successT = 0;
    vx = 0;
    setStatus("ERROR");
  };

  const beginDrop = () => {
    dragging = false;
    seated = false;
    phase = "drop";
    hitLip = false;
    seatAmt = 0;
    vz = -0.22;
    spinX = -(0.55 + Math.abs(vx) * 0.12);
    spinZ = -vx * 0.22;
    vy = Math.min(vy - 0.18, -0.22);
    setStatus("ERROR");
  };

  const beginSuccess = () => {
    dragging = false;
    seated = false;
    phase = "success";
    successT = 0;
    setStatus("SUCCESS");
  };

  const placeCard = (x, y, z = slotZ) => {
    pass.position.set(x, y, z);
    pass.rotation.set(0, 0, 0);
  };

  const inMouth = () => {
    const cardBottom = pass.position.y - PASS_H * 0.5;
    const cardTop = pass.position.y + PASS_H * 0.5;
    return cardBottom < bodyTop + 0.05 && cardTop > bodyTop - 0.04;
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (phase === "success" || phase === "reset" || phase === "error" || phase === "drop") return;
    if (phase === "enter" && enterT < 0.35) return;
    if (!overPass(event)) return;
    const point = pointerHit(event);
    if (!point) return;
    dragging = true;
    phase = "drag";
    grabOX = point.x - pass.position.x;
    grabOY = point.y - pass.position.y;
    lastDragAt = performance.now();
    dragSpeed = 0;
    readTime = 0;
    swipeLeft = pass.position.x;
    if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = "grabbing";
    setStatus("READY");
  });

  canvas.addEventListener("pointermove", (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    if (!dragging) {
      canvas.style.cursor = overPass(event) ? "grab" : "default";
      return;
    }
    const point = pointerHit(event);
    if (!point) return;
    const limit = machineHalf + PASS_W * 0.55;
    const slotInsert = 0.19;
    const nowMs = performance.now();
    const step = Math.max(0.016, (nowMs - lastDragAt) / 1000);
    const prevX = pass.position.x;
    const prevY = pass.position.y;
    pass.position.x = clamp(point.x - grabOX, -limit, limit);
    let y = clamp(point.y - grabOY, bodyBot - 0.15, restY + 0.55);
    const overSlot = Math.abs(pass.position.x) < machineHalf + PASS_W * 0.35;
    if (overSlot) y = Math.max(y, bodyTop - slotInsert + PASS_H * 0.5);
    pass.position.y = y;
    const cardBottom = y - PASS_H * 0.5;
    const insert = overSlot && cardBottom < bodyTop - 0.008
      ? clamp((bodyTop - cardBottom) / slotInsert, 0, 1)
      : 0;
    seatAmt += (insert - seatAmt) * 0.28;
    const pitch = 0.2 * seatAmt;
    pass.rotation.set(pitch, 0.028 * seatAmt, 0);
    pass.position.z = slotZ + Math.sin(pitch) * PASS_H * 0.42;
    dragSpeed = (prevY - pass.position.y) / step;
    vx = (pass.position.x - prevX) / step;
    vy = (pass.position.y - prevY) / step;
    lastDragAt = nowMs;
    if (inMouth() && overSlot && dragSpeed > 3.1) {
      beginError();
      return;
    }
    if (inMouth() && Math.abs(pass.position.x) < machineHalf + PASS_W * 0.2) {
      setStatus("READING");
      readTime += step;
    } else if (status === "READING") {
      setStatus("READY");
      readTime = 0;
    }
    swipeLeft = Math.min(swipeLeft, pass.position.x);
    const traveled = pass.position.x - swipeLeft;
    const through = pass.position.x > machineHalf * 0.92 && traveled > PASS_W * 0.5;
    if (status === "READING" && through && dragSpeed < 3.1) beginSuccess();
  });

  const release = () => {
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = "grab";
    if (phase !== "drag") return;
    if (status === "READING") beginError();
    else beginDrop();
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  const tick = (now) => {
    if (!active) return;
    const dt = Math.min(0.033, clock.getDelta());
    const t = now / 1000;

    if (phase === "enter") {
      enterT += dt;
      const u = clamp(enterT / 0.9, 0, 1);
      const e = reduceMotion ? 1 : easeOutBack(Math.min(u, 1));
      placeCard(0, THREE.MathUtils.lerp(restY + 0.72, restY, e), slotZ);
      const fade = clamp(enterT / 0.25, 0, 1);
      face.material.opacity = fade;
      back.material.opacity = fade;
      if (status === "ERROR" && u > 0.42 && Math.abs(pass.position.y - restY) < 0.1) setStatus("READY");
      if (u >= 1) phase = "idle";
    } else if (phase === "idle") {
      const hoverY = Math.sin(t * 1.05) * 0.03;
      const hoverX = Math.sin(t * 0.62) * 0.02;
      placeCard(
        THREE.MathUtils.lerp(pass.position.x, restX + hoverX, 0.08),
        THREE.MathUtils.lerp(pass.position.y, restY + hoverY, 0.08),
        THREE.MathUtils.lerp(pass.position.z, slotZ, 0.12),
      );
      pass.rotation.x = Math.sin(t * 0.7) * 0.05;
      pass.rotation.z = Math.sin(t * 0.48 + 0.6) * 0.035;
      face.material.opacity = 1;
      back.material.opacity = 1;
      if (status !== "READY") setStatus("READY");
      seatAmt += (0 - seatAmt) * 0.12;
    } else if (phase === "drop") {
      const cardH = PASS_H * 0.5;
      const backFace = BACK_Z * READER_SCALE;
      const targetHitZ = backFace + 0.05;
      const overX = Math.abs(pass.position.x) < machineHalf + 0.1;
      const lipY = bodyTop + 0.006;
      const bottomY = pass.position.y
        - Math.abs(Math.cos(pass.rotation.x)) * cardH
        - Math.abs(Math.sin(pass.rotation.x)) * THICK * 0.5;
      vx *= 0.995;
      if (!hitLip) {
        vy -= 4.1 * dt;
        vz += (targetHitZ - pass.position.z) * 2.2 * dt;
        vz *= 0.998;
        pass.position.x += vx * dt;
        pass.position.y += vy * dt;
        pass.position.z += vz * dt;
        pass.rotation.x += spinX * dt;
        pass.rotation.z += spinZ * dt;
        if (overX && vy < 0 && bottomY <= lipY && bottomY > lipY - 0.12) {
          hitLip = true;
          pivotY = lipY;
          pivotZ = targetHitZ;
          pass.rotation.x = Math.min(0, pass.rotation.x);
          spinX = -5.4 - Math.abs(vx) * 0.18;
          spinZ += (pass.position.x >= 0 ? -1.2 : 1.2) + vx * 0.25;
          vy = 0;
          vz = 0;
        }
      } else if (pass.rotation.x > -1.2) {
        pass.rotation.x += spinX * dt;
        pass.rotation.z += spinZ * dt;
        const angle = pass.rotation.x;
        pass.position.x += vx * dt;
        pass.position.y = pivotY + cardH * Math.cos(angle);
        pass.position.z = pivotZ + cardH * Math.sin(angle);
      } else {
        vy -= 4.1 * dt;
        vz -= 0.55 * dt;
        pass.position.x += vx * dt;
        pass.position.y += vy * dt;
        pass.position.z += vz * dt;
        pass.rotation.x += spinX * dt;
        pass.rotation.z += spinZ * dt;
        spinX *= 0.997;
        spinZ *= 0.997;
      }
      if (pass.position.y < bodyBot - 3.2) {
        vx = 0;
        vy = 0;
        vz = 0;
        spinX = 0;
        spinZ = 0;
        hitLip = false;
        enterT = 0;
        phase = "enter";
        placeCard(0, restY + 0.72, slotZ);
        face.material.opacity = 0;
        back.material.opacity = 0;
      }
    } else if (phase === "success") {
      successT += dt;
      pass.position.x = THREE.MathUtils.lerp(pass.position.x, exitX, 0.07);
      pass.position.y = THREE.MathUtils.lerp(pass.position.y, bodyTop + PASS_H * 0.22, 0.07);
      pass.position.z = slotZ;
      pass.rotation.z = THREE.MathUtils.lerp(pass.rotation.z, -0.72, 0.08);
      if (successT > 0.7 && !faded) {
        faded = true;
        pane.classList.add("is-out");
        window.dispatchEvent(new CustomEvent("scan-granted", { detail: { name } }));
      }
    } else if (phase === "error") {
      successT += dt;
      shake = Math.max(0, shake - dt * 1.3);
      const buzz = Math.sin(successT * 46) * 0.045 * shake;
      pass.position.x = THREE.MathUtils.lerp(pass.position.x, restX, 0.08) + buzz;
      pass.position.y = THREE.MathUtils.lerp(pass.position.y, restY, 0.09);
      pass.position.z = slotZ;
      pass.rotation.z = THREE.MathUtils.lerp(pass.rotation.z, 0, 0.14);
      const home = Math.abs(pass.position.x - restX) < 0.1 && Math.abs(pass.position.y - restY) < 0.08;
      if ((successT > 0.28 && home) || successT > 0.5) {
        shake = 0;
        phase = "idle";
        setStatus("READY");
      }
    } else if (phase === "reset") {
      successT += dt;
      pass.position.x = THREE.MathUtils.lerp(pass.position.x, restX, 0.07);
      pass.position.y = THREE.MathUtils.lerp(pass.position.y, restY, 0.07);
      pass.position.z = slotZ;
      pass.rotation.z = THREE.MathUtils.lerp(pass.rotation.z, 0, 0.1);
      if (Math.abs(pass.position.x - restX) < 0.04 && Math.abs(pass.position.y - restY) < 0.04 && Math.abs(pass.rotation.z) < 0.04) {
        pass.rotation.z = 0;
        faded = false;
        phase = "idle";
        setStatus("READY");
      }
    }

    const shade = seatAmt * seatAmt;
    face.material.roughness = 0.58 + 0.12 * shade;
    face.material.envMapIntensity = 0.38 - 0.24 * shade;
    face.material.color.setRGB(1 - 0.16 * shade, 1 - 0.17 * shade, 1 - 0.2 * shade);
    flutter(t, seated || phase === "success" || phase === "feed");
    const lift = clamp((READY_Y - pass.position.y) / (READY_Y - SUNK_Y), 0, 1);
    passShadow.position.set(pass.position.x * 0.96, pass.position.y - PASS_H * 0.46, pass.position.z - 0.2);
    passShadow.scale.set(1 + lift * 0.18, 0.42 + lift * 0.08, 1);
    passShadow.material.opacity = clamp(0.34 - lift * 0.12, 0.08, 0.34) * face.material.opacity;
    applyLamp(now);
    captionAnchor.set(0, bodyBot - 0.22, FRONT_Z * READER_SCALE);
    captionAnchor.project(camera);
    caption.style.left = `${(captionAnchor.x * 0.5 + 0.5) * canvas.clientWidth}px`;
    caption.style.top = `${(-captionAnchor.y * 0.5 + 0.5) * canvas.clientHeight + 36}px`;

    camera.position.copy(baseCam);
    camera.lookAt(lookTarget);
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

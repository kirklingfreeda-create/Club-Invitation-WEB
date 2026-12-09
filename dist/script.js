import * as THREE from "three";
import { GLTFLoader } from "./vendor/GLTFLoader.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { scannerActive, startScanner } from "./scanner.js?v=89";
import { startLetterPaper } from "./letter-paper.js?v=28";

const canvasWrap = document.getElementById("canvasWrap");
const statusEl = document.getElementById("status");
const startBtn = document.getElementById("startBtn");
const hudEl = document.querySelector(".hud");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Older iPhone glass is closer to 9:16 than modern tall screens.
const SCREEN_W = 750;
const SCREEN_H = 1334;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
camera.position.set(0, 0.06, 2.6);
camera.lookAt(0, 0.04, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = false;
canvasWrap.appendChild(renderer.domElement);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
pmrem.dispose();

scene.add(new THREE.HemisphereLight(0xf7f7f8, 0x8d939b, 0.42));
const key = new THREE.DirectionalLight(0xfffaf6, 1.15);
key.position.set(-2.4, 4.6, 3.4);
scene.add(key);
const fill = new THREE.DirectionalLight(0xe7ebf0, 0.22);
fill.position.set(3.2, 1.6, 2.2);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xffffff, 0.28);
rim.position.set(0.4, 1.2, -3.4);
scene.add(rim);

const phoneRoot = new THREE.Group();
scene.add(phoneRoot);

const screenCanvas = document.createElement("canvas");
screenCanvas.width = SCREEN_W;
screenCanvas.height = SCREEN_H;
const screenCtx = screenCanvas.getContext("2d");
const screenTexture = new THREE.CanvasTexture(screenCanvas);
screenTexture.colorSpace = THREE.SRGBColorSpace;
screenTexture.flipY = true;
screenTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

let screenMesh = null;
let phoneMesh = null;
let phoneLocalSize = new THREE.Vector3(0, 0, 0);
let phoneReady = false;
let started = false;
let shaking = false;
let shakeStart = 0;
let screenOn = false;
let screenReveal = 0;
let revealing = false;
let revealStart = 0;
let notifProgress = 0; // 0 = off-screen bottom, 1 = settled
let notifAnimating = false;
let notifStart = 0;
let rippleReadyAt = 0;
let openProgress = 0;
let opening = false;
let openStart = 0;
let cardHit = null;
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
let pointerNX = 0;
let pointerNY = 0;
let audioCtx = null;
const restPosition = new THREE.Vector3();
let restCameraZ = 2.6;
let maxDolly = 0.3;
const glassPoint = new THREE.Vector3();
const dollyBox = new THREE.Box3();
const dollyCorner = new THREE.Vector3();
const nameLayer = document.getElementById("nameLayer");
const nameForm = document.getElementById("nameForm");
const nameInput = document.getElementById("nameInput");
let nameReady = false;

function setStatus(text, hideSoon = false) {
  statusEl.textContent = text;
  statusEl.classList.remove("is-hidden");
  if (hideSoon) {
    window.setTimeout(() => statusEl.classList.add("is-hidden"), 1400);
  }
}

function roundBottomRect(ctx, x, y, w, h, r) {
  const radius = Math.min(Math.max(r, 0), w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.closePath();
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawMessagesIcon(ctx, x, y, size) {
  const g = ctx.createLinearGradient(x, y, x, y + size);
  g.addColorStop(0, "#5bf07a");
  g.addColorStop(1, "#1fbf4a");
  roundRect(ctx, x, y, size, size, size * 0.24);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(x + size * 0.22, y + size * 0.3);
  ctx.quadraticCurveTo(x + size * 0.22, y + size * 0.22, x + size * 0.32, y + size * 0.22);
  ctx.lineTo(x + size * 0.68, y + size * 0.22);
  ctx.quadraticCurveTo(x + size * 0.78, y + size * 0.22, x + size * 0.78, y + size * 0.3);
  ctx.lineTo(x + size * 0.78, y + size * 0.52);
  ctx.quadraticCurveTo(x + size * 0.78, y + size * 0.6, x + size * 0.68, y + size * 0.6);
  ctx.lineTo(x + size * 0.42, y + size * 0.6);
  ctx.lineTo(x + size * 0.3, y + size * 0.74);
  ctx.lineTo(x + size * 0.34, y + size * 0.6);
  ctx.lineTo(x + size * 0.32, y + size * 0.6);
  ctx.quadraticCurveTo(x + size * 0.22, y + size * 0.6, x + size * 0.22, y + size * 0.52);
  ctx.closePath();
  ctx.fill();
}

/** Soft spring: overshoot then settle. */
function spring01(t) {
  const x = Math.min(Math.max(t, 0), 1);
  return 1 - Math.exp(-6.2 * x) * Math.cos(x * Math.PI * 1.55);
}

function easeOutCubic(t) {
  const x = Math.min(Math.max(t, 0), 1);
  return 1 - (1 - x) ** 3;
}

// Lock screen lifts off as a rounded card. The page behind is already there.
function unlockPose(t) {
  const x = Math.min(Math.max(t, 0), 1);
  const detach = Math.min(1, x / 0.16);
  const card = detach * detach * (3 - 2 * detach);
  const flyT = Math.max(0, (x - 0.16) / 0.84);
  const rise = flyT * flyT * (3 - 2 * flyT);
  return { rise, card: Math.max(card, rise) };
}

const wallpaperImg = new Image();
let wallpaperReady = false;
const wallCanvas = document.createElement("canvas");
const frostCanvas = document.createElement("canvas");
const lockSheetCanvas = document.createElement("canvas");
const openPageCanvas = document.createElement("canvas");
let lockSheetReady = false;
let openPageReady = false;

function sizeOffscreen(canvas, w, h) {
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    return true;
  }
  return false;
}

function coverSource(img, dw, dh) {
  const frame = dw / dh;
  const photo = img.width / img.height;
  let sx;
  let sy;
  let sw;
  let sh;
  if (photo > frame) {
    sh = img.height * 0.9;
    sw = sh * frame;
    sx = (img.width - sw) * 0.58;
    sy = img.height * 0.01;
  } else {
    sw = img.width;
    sh = sw / frame;
    sx = 0;
    sy = Math.max(0, (img.height - sh) * 0.22);
  }
  return [sx, sy, sw, sh];
}

function paintBlurredPhoto(canvas, blur) {
  const w = canvas.width;
  const h = canvas.height;
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, w, h);
  const pad = Math.ceil(blur * 2.4);
  const [sx, sy, sw, sh] = coverSource(wallpaperImg, w, h);
  c.filter = `blur(${blur}px)`;
  c.drawImage(wallpaperImg, sx, sy, sw, sh, -pad, -pad, w + pad * 2, h + pad * 2);
  c.filter = "none";
}

function buildWallpaper() {
  if (!wallpaperReady) return;
  const w = screenCanvas.width;
  const h = screenCanvas.height;
  wallCanvas.width = w;
  wallCanvas.height = h;
  frostCanvas.width = w;
  frostCanvas.height = h;
  paintBlurredPhoto(wallCanvas, Math.max(5, Math.round(w * 0.007)));
  paintBlurredPhoto(frostCanvas, Math.max(18, Math.round(w * 0.028)));
  const c = wallCanvas.getContext("2d");
  const shade = c.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(8, 14, 18, 0.22)");
  shade.addColorStop(0.2, "rgba(8, 14, 18, 0.04)");
  shade.addColorStop(0.62, "rgba(8, 14, 18, 0)");
  shade.addColorStop(1, "rgba(8, 14, 18, 0.28)");
  c.fillStyle = shade;
  c.fillRect(0, 0, w, h);
  lockSheetReady = false;
  openPageReady = false;
}

wallpaperImg.onload = () => {
  wallpaperReady = true;
  buildWallpaper();
  paintScreen();
};
wallpaperImg.src = "./assets/frisbee-cover.jpg?v=2";

function drawGlass(ctx, x, y, w, h, r) {
  const rim = Math.max(7, Math.min(14, Math.min(w, h) * 0.07));
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.22)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = "rgba(255,255,255,0.02)";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  if (wallpaperReady) {
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(1.045, 1.06);
    ctx.translate(-(x + w / 2), -(y + h / 2));
    ctx.drawImage(wallCanvas, 0, 0);
    ctx.restore();
  }
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(x, y, w, h);

  const lipH = Math.min(12, h * 0.12);
  const lip = ctx.createLinearGradient(x, y, x, y + lipH);
  lip.addColorStop(0, "rgba(255,255,255,0.18)");
  lip.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = lip;
  ctx.fillRect(x, y, w, lipH);

  roundRect(ctx, x, y, w, h, r);
  ctx.shadowColor = "rgba(255,255,255,0.85)";
  ctx.shadowBlur = rim;
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.stroke();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.restore();
  ctx.restore();
}

const glyphMask = document.createElement("canvas");
const glyphGlass = document.createElement("canvas");

function drawGlassTime(ctx, text, x, y, size, align = "left") {
  const w = screenCanvas.width;
  const h = screenCanvas.height;
  if (glyphMask.width !== w || glyphMask.height !== h) {
    glyphMask.width = w;
    glyphMask.height = h;
    glyphGlass.width = w;
    glyphGlass.height = h;
  }
  const font = `700 ${size}px Nunito, "PingFang SC", system-ui, sans-serif`;
  const m = glyphMask.getContext("2d");
  m.clearRect(0, 0, w, h);
  m.font = font;
  m.textAlign = align;
  m.textBaseline = "alphabetic";
  m.lineJoin = "round";
  m.lineCap = "round";
  m.lineWidth = Math.max(2, size * 0.045);
  m.strokeStyle = "#fff";
  m.strokeText(text, x, y);
  m.fillStyle = "#fff";
  m.fillText(text, x, y);

  const g = glyphGlass.getContext("2d");
  g.globalCompositeOperation = "source-over";
  g.clearRect(0, 0, w, h);
  if (wallpaperReady && wallCanvas.width === w) {
    g.save();
    g.translate(w / 2, h * 0.28);
    g.scale(1.04, 1.06);
    g.translate(-w / 2, -h * 0.28);
    g.drawImage(wallCanvas, 0, 0);
    g.restore();
  } else {
    g.fillStyle = "rgba(236,244,248,0.55)";
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = "rgba(255,255,255,0.14)";
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "destination-in";
  g.drawImage(glyphMask, 0, 0);
  g.globalCompositeOperation = "source-atop";
  g.font = font;
  g.textAlign = align;
  g.textBaseline = "alphabetic";
  g.lineJoin = "round";
  g.lineWidth = Math.max(2, size * 0.028);
  g.strokeStyle = "rgba(255,255,255,0.38)";
  g.strokeText(text, x, y);
  g.globalCompositeOperation = "source-over";

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.22)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  ctx.drawImage(glyphGlass, 0, 0);
  ctx.restore();
}

function drawBattery(ctx, right, y) {
  const w = 28;
  const h = 13;
  const x = right - w - 4;
  ctx.save();
  ctx.translate(0, y - h + 2);
  roundRect(ctx, x, 0, w, h, 3.5);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "rgba(255,255,255,0.92)";
  ctx.stroke();
  roundRect(ctx, x + 2, 2, w - 6, h - 4, 2);
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillRect(x + w + 1.5, 4, 2, h - 8);
  ctx.restore();
}

function drawFlashlightIcon(ctx, cx, cy, s) {
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.96)";
  roundRect(ctx, cx - 9 * s, cy - 16 * s, 18 * s, 7.5 * s, 2.6 * s);
  ctx.fill();
  roundRect(ctx, cx - 4.6 * s, cy - 9 * s, 9.2 * s, 17.5 * s, 3 * s);
  ctx.fill();
  ctx.restore();
}

function drawCameraIcon(ctx, cx, cy, s) {
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.96)";
  const x = cx - 13 * s;
  const y = cy - 8 * s;
  const w = 26 * s;
  const h = 18 * s;
  const r = 4.2 * s;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.moveTo(cx + 5.2 * s, cy + 1.2 * s);
  ctx.arc(cx, cy + 1.2 * s, 5.2 * s, 0, Math.PI * 2, true);
  ctx.fill("evenodd");
  roundRect(ctx, cx - 4.2 * s, cy - 12.2 * s, 8.4 * s, 4.6 * s, 1.5 * s);
  ctx.fill();
  ctx.lineWidth = 1.5 * s;
  ctx.strokeStyle = "rgba(255,255,255,0.96)";
  ctx.beginPath();
  ctx.arc(cx, cy + 1.2 * s, 5.2 * s, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function lockCardLayout(w, h, settled) {
  const s = w / 750;
  const btn = 156 * s;
  const btnY = h - 186 * s;
  const cardH = 112 * s;
  const cardX = 16 * s;
  const cardW = w - 32 * s;
  const settledY = btnY - cardH - 20 * s;
  const startY = h + 24;
  const eased = settled ? 1 : (reduceMotion ? notifProgress : spring01(notifProgress));
  return {
    s,
    btn,
    btnY,
    cardX,
    cardY: startY + (settledY - startY) * eased,
    cardW,
    cardH,
    settledY,
    cardAlpha: Math.min(1, eased * 1.15),
  };
}

function paintLockFace(ctx, w, h, opts = {}) {
  const settled = opts.settled === true;
  const ripple = opts.ripple !== false;
  const trackHit = opts.trackHit === true;

  if (wallpaperReady && wallCanvas.width === w) {
    ctx.drawImage(wallCanvas, 0, 0, w, h);
  } else {
    ctx.fillStyle = "#1c2420";
    ctx.fillRect(0, 0, w, h);
  }

  const s = w / 750;
  ctx.fillStyle = "rgba(255,255,255,0.96)";
  ctx.font = `500 ${Math.round(22 * s)}px 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("中国移动", 36 * s, 52 * s);
  ctx.textAlign = "right";
  ctx.font = `500 ${Math.round(20 * s)}px 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif`;
  ctx.fillText("100%", w - 78 * s, 52 * s);
  drawBattery(ctx, w - 30 * s, 48 * s);

  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const dateLine = `${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}`;

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `500 ${Math.round(28 * s)}px 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif`;
  ctx.fillStyle = "rgba(255,255,255,0.94)";
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 8;
  const dateY = 142 * s;
  ctx.fillText(dateLine, w / 2, dateY);
  ctx.shadowBlur = 0;

  const timeSize = Math.round(252 * s);
  const timeY = dateY + timeSize * 0.86;
  drawGlassTime(ctx, `${hh}:${mm}`, w / 2, timeY, timeSize, "center");

  const layout = lockCardLayout(w, h, settled);
  const iconScale = s * 2.45;
  const side = 20 * s;
  drawGlass(ctx, side, layout.btnY, layout.btn, layout.btn, layout.btn / 2);
  drawFlashlightIcon(ctx, side + layout.btn / 2, layout.btnY + layout.btn / 2 + 3 * s, iconScale);
  drawGlass(ctx, w - side - layout.btn, layout.btnY, layout.btn, layout.btn, layout.btn / 2);
  drawCameraIcon(ctx, w - side - layout.btn / 2, layout.btnY + layout.btn / 2, iconScale);

  if (trackHit && notifProgress >= 1 && openProgress === 0) {
    cardHit = {
      x: layout.cardX,
      y: layout.settledY,
      w: layout.cardW,
      h: layout.cardH,
    };
  }

  if (layout.cardAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha *= layout.cardAlpha;
    drawGlass(ctx, layout.cardX, layout.cardY, layout.cardW, layout.cardH, layout.cardH * 0.5);

    const icon = 68 * s;
    const iconX = layout.cardX + 18 * s;
    const iconY = layout.cardY + (layout.cardH - icon) / 2;
    drawMessagesIcon(ctx, iconX, iconY, icon);
    const textX = iconX + icon + 16 * s;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `600 ${Math.round(20 * s)}px 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    ctx.fillText("信息", textX, layout.cardY + layout.cardH * 0.40);
    ctx.textAlign = "right";
    ctx.font = `500 ${Math.round(18 * s)}px 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.62)";
    ctx.fillText("现在", layout.cardX + layout.cardW - 28 * s, layout.cardY + layout.cardH * 0.40);

    ctx.textAlign = "left";
    ctx.font = `600 ${Math.round(28 * s)}px 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.96)";
    ctx.fillText("你收到了一条消息", textX, layout.cardY + layout.cardH * 0.74);
    ctx.restore();
  }

  if (ripple && rippleReadyAt && performance.now() >= rippleReadyAt) {
    drawTapRipple(
      ctx,
      layout.cardX + layout.cardW / 2,
      layout.cardY + layout.cardH * 0.5,
      layout.cardH * 1.08,
      performance.now() - rippleReadyAt,
    );
  }
}

function captureLockSheet() {
  const w = screenCanvas.width;
  const h = screenCanvas.height;
  sizeOffscreen(lockSheetCanvas, w, h);
  const c = lockSheetCanvas.getContext("2d");
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.clearRect(0, 0, w, h);
  paintLockFace(c, w, h, { settled: true, ripple: false, trackHit: false });
  lockSheetReady = true;
}

function captureOpenPage() {
  const w = screenCanvas.width;
  const h = screenCanvas.height;
  sizeOffscreen(openPageCanvas, w, h);
  const c = openPageCanvas.getContext("2d");
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  drawOpenedPage(c, w, h, { disc: false });
  openPageReady = true;
}

function paintOpenedTicket(ctx, w, h) {
  if (!openPageReady) captureOpenPage();
  ctx.drawImage(openPageCanvas, 0, 0, w, h);
  drawSketchDisc(ctx, w * 0.78, h * 0.38, w * 0.42);
}

function paintScreen() {
  const ctx = screenCtx;
  const w = screenCanvas.width;
  const h = screenCanvas.height;

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "#050505";
  ctx.fillRect(0, 0, w, h);
  if (!screenOn) {
    screenTexture.needsUpdate = true;
    return;
  }

  const pose = openProgress > 0 ? unlockPose(openProgress) : null;
  const cardFade = !pose || pose.rise <= 0.58
    ? 1
    : 1 - Math.min(1, (pose.rise - 0.58) / 0.36) ** 1.15;
  if (pose) {
    ctx.fillStyle = "#e4e4e6";
    ctx.fillRect(0, 0, w, h);
    if (openProgress >= 1) {
      paintOpenedTicket(ctx, w, h);
    } else {
      const popT = pose.rise <= 0.24 ? 0 : Math.min(1, (pose.rise - 0.24) / 0.7);
      const pop = 1 + 2.7 * (popT - 1) ** 3 + 1.7 * (popT - 1) ** 2;
      if (popT > 0.01) {
        ctx.save();
        ctx.globalAlpha = popT;
        ctx.translate(w / 2, h / 2);
        ctx.scale(0.78 + 0.22 * Math.min(pop, 1.06), 0.78 + 0.22 * Math.min(pop, 1.06));
        ctx.translate(-w / 2, -h / 2);
        paintOpenedTicket(ctx, w, h);
        ctx.restore();
      }

      const tuckT = pose.rise <= 0.22 ? 0 : Math.min(1, (pose.rise - 0.22) / 0.62);
      const tuck = tuckT * tuckT * (3 - 2 * tuckT);
      const wallFade = 1 - tuck;
      if (wallFade > 0.03 && wallpaperReady && wallCanvas.width === w) {
        const radius = tuck * w * 0.13;
        const shrink = 1 - tuck * 0.2;
        ctx.save();
        ctx.globalAlpha = wallFade;
        ctx.translate(w / 2, h / 2);
        ctx.scale(shrink, shrink);
        ctx.translate(-w / 2, -h / 2);
        if (tuck > 0.04) {
          ctx.save();
          ctx.shadowColor = "rgba(0,0,0,0.22)";
          ctx.shadowBlur = 12;
          ctx.shadowOffsetY = 8;
          roundRect(ctx, 0, 0, w, h, radius);
          ctx.fillStyle = "#1a1a1a";
          ctx.fill();
          ctx.restore();
          roundRect(ctx, 0, 0, w, h, radius);
          ctx.clip();
        }
        ctx.drawImage(wallCanvas, 0, 0, w, h);
        ctx.restore();
      }
    }
  }

  if ((!pose || pose.rise < 0.992) && cardFade > 0.02) {
    if (notifProgress >= 1 && !lockSheetReady) captureLockSheet();
    if (notifProgress >= 1 && !openPageReady) captureOpenPage();
    const reveal = reduceMotion ? 1 : Math.min(1, Math.max(0, screenReveal));
    const card = pose ? pose.card : 0;
    const rise = pose ? pose.rise : 0;
    const sheetBottom = h * (1 - rise);
    const radius = Math.min(w * (0.06 + rise * 0.32), sheetBottom * 0.5);
    ctx.save();
    ctx.globalAlpha = reveal * reveal * (3 - 2 * reveal) * cardFade;
    if (card > 0.02) {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.26)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 10;
      roundBottomRect(ctx, 0, 0, w, sheetBottom, radius);
      ctx.fillStyle = "#1a1a1a";
      ctx.fill();
      ctx.restore();
      roundBottomRect(ctx, 0, 0, w, sheetBottom, radius);
      ctx.clip();
    }
    ctx.translate(0, -h * rise);

    const blitLock = lockSheetReady && (notifProgress >= 1 || Boolean(pose));
    if (blitLock) {
      ctx.drawImage(lockSheetCanvas, 0, 0, w, h);
      if (!pose && rippleReadyAt && performance.now() >= rippleReadyAt) {
        const layout = lockCardLayout(w, h, true);
        drawTapRipple(
          ctx,
          layout.cardX + layout.cardW / 2,
          layout.cardY + layout.cardH * 0.5,
          layout.cardH * 1.08,
          performance.now() - rippleReadyAt,
        );
      }
      if (!pose && notifProgress >= 1) {
        const layout = lockCardLayout(w, h, true);
        cardHit = {
          x: layout.cardX,
          y: layout.settledY,
          w: layout.cardW,
          h: layout.cardH,
        };
      }
    } else {
      paintLockFace(ctx, w, h, {
        settled: false,
        ripple: !pose,
        trackHit: !pose,
      });
    }

    ctx.restore();
  }
  screenTexture.needsUpdate = true;
}

function nameMetrics(w, h) {
  const s = w / 750;
  const headerH = 108 * s;
  const notchR = 18 * s;
  const perfY = h * 0.628;
  const pad = 56 * s;
  const inputH = 64 * s;
  const inputY = perfY + 68 * s;
  const inputW = w - pad * 2;
  const buttonH = 88 * s;
  const buttonW = inputW * 0.96;
  const buttonX = (w - buttonW) / 2;
  const buttonY = inputY + inputH + 20 * s;
  return {
    s,
    headerH,
    pad,
    notchR,
    perfY,
    inputX: pad,
    inputY,
    inputW,
    inputH,
    inputR: 18 * s,
    buttonX,
    buttonY,
    buttonW,
    buttonH,
    buttonR: 24 * s,
    radius: 22 * s,
  };
}

function drawTicketBarcode(ctx, x, y, w, h, s, color = "#f4f1ea") {
  ctx.save();
  ctx.fillStyle = color;
  let cx = x;
  let i = 0;
  while (cx < x + w - 2 * s) {
    const bw = (i % 5 === 0 ? 3.1 : i % 3 === 0 ? 1.8 : 1.15) * s;
    ctx.fillRect(cx, y, bw, h);
    cx += bw + (1.15 + (i % 2) * 0.6) * s;
    i += 1;
  }
  ctx.restore();
}

function drawTicketMark(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = "#c5d0c0";
  ctx.lineWidth = Math.max(1.2, r * 0.08);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i += 1) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.55, r * 0.18, r * 0.28, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function sketchEllipse(ctx, cx, cy, rx, ry, wobble, segs, seed = 0) {
  ctx.beginPath();
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    const n = Math.sin(a * 19 + seed) * wobble
      + Math.cos(a * 31 - seed * 0.7) * wobble * 0.45
      + Math.sin(a * 47 + seed * 1.3) * wobble * 0.2;
    const x = cx + Math.cos(a) * (rx + n);
    const y = cy + Math.sin(a) * (ry + n);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
}

function drawSketchDisc(ctx, cx, cy, outerR) {
  ctx.save();
  ctx.translate(cx, cy);
  if (!reduceMotion) ctx.rotate(performance.now() * 0.0009);
  ctx.strokeStyle = "#3f4c46";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const jitter = outerR * 0.007;
  ctx.globalAlpha = 0.26;
  ctx.lineWidth = Math.max(1.5, outerR * 0.015);
  sketchEllipse(ctx, 0, 0, outerR, outerR * 0.98, jitter, 96, 0.4);
  ctx.globalAlpha = 0.16;
  ctx.lineWidth = Math.max(1.1, outerR * 0.01);
  sketchEllipse(ctx, outerR * 0.012, -outerR * 0.01, outerR * 1.01, outerR * 0.99, jitter * 1.15, 90, 2.1);
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = Math.max(1.3, outerR * 0.012);
  sketchEllipse(ctx, 0, 0, outerR * 0.44, outerR * 0.43, jitter * 0.7, 72, 1.2);
  ctx.globalAlpha = 0.14;
  sketchEllipse(ctx, outerR * 0.01, outerR * 0.006, outerR * 0.455, outerR * 0.44, jitter * 0.85, 68, 3.4);
  ctx.restore();
}

function drawFrisbeeGlyph(ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = "#1c2a38";
  ctx.lineWidth = 2.1 * s;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(-38 * s - i * 6 * s, -8 * s + i * 7 * s);
    ctx.quadraticCurveTo(-18 * s, -16 * s + i * 6 * s, 2 * s, -4 * s + i * 4 * s);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(18 * s, 2 * s);
  ctx.rotate(-0.35);
  ctx.lineWidth = 2 * s;
  sketchEllipse(ctx, 0, 0, 22 * s, 8 * s, 0.55 * s, 40, 0.8);
  ctx.lineWidth = 1.5 * s;
  sketchEllipse(ctx, 0.4 * s, -0.2 * s, 10 * s, 3.2 * s, 0.35 * s, 32, 1.6);
  ctx.restore();
  ctx.restore();
}

function drawTracked(ctx, text, x, y, tracking) {
  const chars = [...text];
  let cx = x;
  const align = ctx.textAlign;
  if (align === "right") {
    let width = 0;
    for (let i = 0; i < chars.length; i += 1) {
      width += ctx.measureText(chars[i]).width;
      if (i < chars.length - 1) width += tracking;
    }
    cx = x - width;
  } else if (align === "center") {
    let width = 0;
    for (let i = 0; i < chars.length; i += 1) {
      width += ctx.measureText(chars[i]).width;
      if (i < chars.length - 1) width += tracking;
    }
    cx = x - width / 2;
  }
  const prev = ctx.textAlign;
  ctx.textAlign = "left";
  chars.forEach((ch, i) => {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + (i < chars.length - 1 ? tracking : 0);
  });
  ctx.textAlign = prev;
}

function drawOpenedPage(ctx, w, h, opts = {}) {
  const m = nameMetrics(w, h);
  const s = m.s;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  if (opts.disc !== false) drawSketchDisc(ctx, w * 0.78, h * 0.38, w * 0.42);

  ctx.fillStyle = "#1c2a38";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, m.headerH - 26 * s);
  ctx.quadraticCurveTo(w, m.headerH, w - 26 * s, m.headerH);
  ctx.lineTo(26 * s, m.headerH);
  ctx.quadraticCurveTo(0, m.headerH, 0, m.headerH - 26 * s);
  ctx.closePath();
  ctx.fill();
  drawTicketBarcode(ctx, 22 * s, 28 * s, 86 * s, m.headerH - 56 * s, s);
  ctx.fillStyle = "#f4f1ea";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${Math.round(21 * s)}px Inter, "Noto Sans SC", sans-serif`;
  drawTracked(ctx, "BOARDING PASS", 124 * s, m.headerH * 0.52, 2.4 * s);
  drawTicketMark(ctx, w - 142 * s, m.headerH * 0.5, 13 * s);
  ctx.textAlign = "right";
  ctx.font = `500 ${Math.round(14 * s)}px Inter, sans-serif`;
  ctx.fillStyle = "#c5d0c0";
  drawTracked(ctx, "FRISBEE", w - 26 * s, m.headerH * 0.52, 2.8 * s);

  const contentX = 56 * s;
  const contentR = w - 48 * s;
  const fromY = m.headerH + 40 * s;

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#7a8474";
  ctx.font = `500 ${Math.round(14 * s)}px Inter, sans-serif`;
  drawTracked(ctx, "FROM", contentX, fromY, 2.2 * s);
  ctx.textAlign = "right";
  drawTracked(ctx, "TO", contentR, fromY, 2.2 * s);

  ctx.textAlign = "left";
  ctx.fillStyle = "#1c2a38";
  ctx.font = `600 ${Math.round(68 * s)}px Inter, "Noto Sans SC", sans-serif`;
  ctx.fillText("SZU", contentX, fromY + 70 * s);
  ctx.textAlign = "right";
  ctx.font = `600 ${Math.round(48 * s)}px "Noto Sans SC", "PingFang SC", sans-serif`;
  ctx.fillText("深大飞盘社", contentR, fromY + 66 * s);
  drawFrisbeeGlyph(ctx, w * 0.5, fromY + 48 * s, s);

  const titleY = fromY + 160 * s;
  ctx.textAlign = "left";
  ctx.fillStyle = "#1c2a38";
  ctx.font = `600 ${Math.round(50 * s)}px "Noto Sans SC", "PingFang SC", sans-serif`;
  ctx.fillText("你准备好了吗", contentX, titleY);
  ctx.fillStyle = "#5c6570";
  ctx.font = `400 ${Math.round(25 * s)}px "Noto Sans SC", "PingFang SC", sans-serif`;
  const lines = ["每一段新的旅程，都从名字开始。", "领取你的专属登机牌，", "加入我们的第一场飞行。"];
  lines.forEach((line, i) => {
    ctx.fillText(line, contentX, titleY + 52 * s + i * 40 * s);
  });

  const metaY = m.perfY - 86 * s;
  const cols = [
    ["FLIGHT", "AL0830"],
    ["GATE", "2"],
    ["DATE", "F/30AUG"],
  ];
  cols.forEach((col, i) => {
    const cx = contentX + i * 210 * s;
    ctx.fillStyle = "#7a8474";
    ctx.font = `500 ${Math.round(12 * s)}px Inter, sans-serif`;
    ctx.textAlign = "left";
    drawTracked(ctx, col[0], cx, metaY, 2.2 * s);
    ctx.fillStyle = "#1c2a38";
    ctx.font = `600 ${Math.round(26 * s)}px Inter, "Noto Sans SC", sans-serif`;
    ctx.fillText(col[1], cx, metaY + 36 * s);
  });

  ctx.fillStyle = "#e6e8ec";
  ctx.beginPath();
  ctx.arc(0, m.perfY, m.notchR, Math.PI * 1.5, Math.PI * 0.5);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(w, m.perfY, m.notchR, Math.PI * 0.5, Math.PI * 1.5);
  ctx.fill();
  ctx.save();
  ctx.strokeStyle = "rgba(28, 42, 56, 0.28)";
  ctx.setLineDash([4.5 * s, 6.5 * s]);
  ctx.lineWidth = 1.7 * s;
  ctx.beginPath();
  ctx.moveTo(m.notchR + 4 * s, m.perfY);
  ctx.quadraticCurveTo(w * 0.5, m.perfY + 3 * s, w - m.notchR - 4 * s, m.perfY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#7a8474";
  ctx.font = `500 ${Math.round(12 * s)}px Inter, sans-serif`;
  ctx.textAlign = "left";
  drawTracked(ctx, "PASSENGER NAME", m.inputX, m.inputY - 14 * s, 2.4 * s);
  roundRect(ctx, m.inputX, m.inputY, m.inputW, m.inputH, m.inputR);
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "rgba(28, 42, 56, 0.16)";
  ctx.lineWidth = 1.6 * s;
  ctx.fill();
  ctx.stroke();

  roundRect(ctx, m.buttonX, m.buttonY, m.buttonW, m.buttonH, m.buttonR);
  ctx.fillStyle = "#1c2a38";
  ctx.fill();
  ctx.fillStyle = "#f7f8fa";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `500 ${Math.round(26 * s)}px "Noto Sans SC", "PingFang SC", sans-serif`;
  ctx.fillText("领取登机牌", m.buttonX + m.buttonW / 2, m.buttonY + m.buttonH / 2);
}

function projectGlassRect() {
  if (!screenMesh) return null;
  screenMesh.updateWorldMatrix(true, false);
  const geom = screenMesh.geometry;
  if (!geom.boundingBox) geom.computeBoundingBox();
  const box = geom.boundingBox;
  const view = renderer.domElement.getBoundingClientRect();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const x of [box.min.x, box.max.x]) {
    for (const z of [box.min.z, box.max.z]) {
      glassPoint.set(x, box.max.y, z);
      glassPoint.applyMatrix4(screenMesh.matrixWorld);
      glassPoint.project(camera);
      const px = (glassPoint.x * 0.5 + 0.5) * view.width + view.left;
      const py = (-glassPoint.y * 0.5 + 0.5) * view.height + view.top;
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    }
  }
  if (!Number.isFinite(minX) || maxX - minX < 40) return null;
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
}

function placeNameLayer() {
  if (!nameLayer || openProgress < 0.98) {
    nameReady = false;
    nameLayer?.classList.remove("is-live");
    return;
  }
  const rect = projectGlassRect();
  if (!rect) return;
  const w = screenCanvas.width;
  const h = screenCanvas.height;
  const m = nameMetrics(w, h);
  const sx = rect.width / w;
  const sy = rect.height / h;
  nameLayer.hidden = false;
  nameLayer.classList.add("is-live");
  nameLayer.style.left = `${rect.left}px`;
  nameLayer.style.top = `${rect.top}px`;
  nameLayer.style.width = `${rect.width}px`;
  nameLayer.style.height = `${rect.height}px`;
  const input = nameForm.elements.name;
  const button = nameForm.querySelector("button");
  input.style.left = `${m.inputX * sx}px`;
  input.style.top = `${m.inputY * sy}px`;
  input.style.width = `${m.inputW * sx}px`;
  input.style.height = `${m.inputH * sy}px`;
  input.style.borderRadius = `${m.inputR * sy}px`;
  input.style.fontSize = `${Math.max(15, Math.round(26 * m.s * sy))}px`;
  button.style.left = `${m.buttonX * sx}px`;
  button.style.top = `${m.buttonY * sy}px`;
  button.style.width = `${m.buttonW * sx}px`;
  button.style.height = `${m.buttonH * sy}px`;
  button.style.borderRadius = `${m.buttonR * sy}px`;
  button.style.fontSize = `${Math.max(14, Math.round(22 * m.s * sy))}px`;
  if (!nameReady && !nameLayer.classList.contains("is-scan")) {
    nameReady = true;
    input.focus({ preventScroll: true });
  }
}

function drawTapRipple(ctx, cx, cy, maxR, elapsed) {
  const period = 1600;
  const count = reduceMotion ? 1 : 2;
  const rgb = "255, 244, 228";
  ctx.save();
  for (let i = 0; i < count; i++) {
    const start = reduceMotion ? 0 : (i / count) * period;
    if (elapsed < start) continue;
    const local = (elapsed - start) / period;
    const cycle = Math.floor(local);
    const phase = reduceMotion ? 0.55 : local - cycle;
    const intro = !reduceMotion && i === 0 && cycle === 0
      ? Math.min(1, phase / 0.42)
      : 1;
    const reveal = intro * intro * (3 - 2 * intro);
    const radius = maxR * (0.28 + phase * 0.72);
    const alpha = Math.pow(1 - phase, 0.42) * 0.82 * reveal;
    const glow = ctx.createRadialGradient(cx, cy, radius * 0.46, cx, cy, radius);
    glow.addColorStop(0, `rgba(${rgb},0)`);
    glow.addColorStop(0.42, `rgba(${rgb},${(alpha * 0.05).toFixed(3)})`);
    glow.addColorStop(0.68, `rgba(${rgb},${(alpha * 0.55).toFixed(3)})`);
    glow.addColorStop(0.84, `rgba(${rgb},${alpha.toFixed(3)})`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function screenPointFromEvent(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height || !screenMesh) return null;
  pointerNdc.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(screenMesh, false);
  if (!hits.length || !hits[0].uv) return null;
  return {
    x: hits[0].uv.x * screenCanvas.width,
    y: (1 - hits[0].uv.y) * screenCanvas.height,
  };
}

function hitCard(pt) {
  if (!pt || !cardHit || opening || openProgress > 0) return false;
  return pt.x >= cardHit.x && pt.x <= cardHit.x + cardHit.w
    && pt.y >= cardHit.y && pt.y <= cardHit.y + cardHit.h;
}

function openMessage() {
  if (opening || openProgress > 0 || notifProgress < 1) return;
  if (!lockSheetReady) captureLockSheet();
  if (!openPageReady) captureOpenPage();
  opening = true;
  openStart = performance.now();
  cardHit = null;
}

paintScreen();

function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === "suspended") {
    return audioCtx.resume();
  }
  return Promise.resolve();
}

function playNotificationSound() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + 0.02;
  const master = audioCtx.createGain();
  master.gain.setValueAtTime(0.0001, t0);
  master.gain.exponentialRampToValueAtTime(0.28, t0 + 0.02);
  master.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.05);
  master.connect(audioCtx.destination);

  for (const note of [
    { f: 1174.66, start: 0, dur: 0.22 },
    { f: 1396.91, start: 0.12, dur: 0.45 },
  ]) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    osc.type = "sine";
    osc.frequency.setValueAtTime(note.f, t0 + note.start);
    filter.type = "lowpass";
    filter.frequency.value = 3200;
    gain.gain.setValueAtTime(0.0001, t0 + note.start);
    gain.gain.exponentialRampToValueAtTime(0.9, t0 + note.start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.start + note.dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(t0 + note.start);
    osc.stop(t0 + note.start + note.dur + 0.05);
  }
}

function stylePhoneLikeReference(model) {
  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    const sourceMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = sourceMats.map((old) => {
      if (!old) return old;
      if (old.map) {
        old.map.colorSpace = THREE.SRGBColorSpace;
        old.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
      }
      // Upgrade to physical material for glossy white clearcoat like the reference.
      const mat = new THREE.MeshPhysicalMaterial({
        map: old.map || null,
        normalMap: old.normalMap || null,
        roughnessMap: old.roughnessMap || old.metalnessMap || null,
        metalnessMap: old.metalnessMap || null,
        color: new THREE.Color(0.97, 0.97, 0.98),
        roughness: 0.34,
        metalness: 0.08,
        envMapIntensity: 0.62,
        clearcoat: 0.5,
        clearcoatRoughness: 0.24,
        side: THREE.DoubleSide,
      });
      if (mat.normalScale) mat.normalScale.set(1.25, 1.25);
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vLocalPos;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLocalPos = position;");
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vLocalPos;")
          .replace(
            "#include <normal_fragment_maps>",
            /* glsl */ `
              #include <normal_fragment_maps>
              {
                float dx = max(max(vLocalPos.x - 0.22515, -0.2274 - vLocalPos.x), 0.0);
                float dz = max(max(vLocalPos.z + 0.1464, -0.99445 - vLocalPos.z), 0.0);
                float nearGlass = 1.0 - smoothstep(0.0, 0.010, length(vec2(dx, dz)));
                normal = mix(normal, vec3(0.0, 0.0, 1.0), nearGlass);
              }
            `,
          )
          .replace(
            "#include <opaque_fragment>",
            /* glsl */ `
              float facing = abs(normalize(normal).z);
              float edge = smoothstep(0.985, 0.55, facing);
              float btn = length(vLocalPos.xz - vec2(0.0, -0.076));
              float onButton = 1.0 - smoothstep(0.055, 0.068, btn);
              float dx = max(max(vLocalPos.x - 0.22515, -0.2274 - vLocalPos.x), 0.0);
              float dz = max(max(vLocalPos.z + 0.1464, -0.99445 - vLocalPos.z), 0.0);
              float nearGlass = 1.0 - smoothstep(0.004, 0.022, length(vec2(dx, dz)));
              outgoingLight *= mix(1.0, 0.34, edge * (1.0 - onButton) * (1.0 - nearGlass));
              float gray = 1.0 - smoothstep(0.2, 0.95, dot(outgoingLight, vec3(0.333)));
              outgoingLight += vec3(1.25) * onButton * gray;
              #include <opaque_fragment>
            `,
          );
      };
      old.dispose?.();
      return mat;
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
  });
}

function findPhoneMesh(model) {
  let best = null;
  let bestCount = 0;
  model.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const count = obj.geometry.attributes?.position?.count || 0;
    if (count >= bestCount) {
      best = obj;
      bestCount = count;
    }
  });
  return best;
}

// Black-glass bounds in the model's local space (measured from the albedo).
// Black-glass edges in mesh-local space.
// More-negative Z is the earpiece end, which is the top of the phone on screen.
const GLASS = {
  x0: -0.2274,
  x1: 0.22515,
  zTop: -0.99445,
  zBot: -0.1464,
};

function syncCanvasToGlass() {
  const aspect = (GLASS.zBot - GLASS.zTop) / (GLASS.x1 - GLASS.x0);
  screenCanvas.width = 800;
  screenCanvas.height = Math.round(800 * aspect);
  buildWallpaper();
  paintScreen();
}

/**
 * Pull the front glass triangles out of the phone mesh and map the UI
 * straight onto those faces, so the picture is the screen itself.
 */
function clipHalfPlane(poly, axis, limit, keepAbove) {
  const out = [];
  const count = poly.length;
  for (let i = 0; i < count; i += 1) {
    const cur = poly[i];
    const prev = poly[(i + count - 1) % count];
    const cv = axis === 0 ? cur[0] : cur[2];
    const pv = axis === 0 ? prev[0] : prev[2];
    const cin = keepAbove ? cv >= limit : cv <= limit;
    const pin = keepAbove ? pv >= limit : pv <= limit;
    if (cin !== pin && cv !== pv) {
      const t = (limit - pv) / (cv - pv);
      out.push([
        prev[0] + (cur[0] - prev[0]) * t,
        prev[1] + (cur[1] - prev[1]) * t,
        prev[2] + (cur[2] - prev[2]) * t,
      ]);
    }
    if (cin) out.push(cur);
  }
  return out;
}

function clipGlassPolygon(poly, x0, x1, zTop, zBot) {
  let next = clipHalfPlane(poly, 0, x0, true);
  next = clipHalfPlane(next, 0, x1, false);
  next = clipHalfPlane(next, 1, zTop, true);
  next = clipHalfPlane(next, 1, zBot, false);
  return next;
}

function extractScreenMesh(mesh) {
  const geom = mesh.geometry;
  const indexAttr = geom.getIndex();
  const pos = geom.getAttribute("position");
  const nor = geom.getAttribute("normal");
  if (!indexAttr || !pos || !nor) return null;

  const idx = indexAttr.array;
  const p = pos.array;
  const n = nor.array;
  const triCount = idx.length / 3;
  const bodyList = new Uint32Array(idx.length);
  let bodyCount = 0;
  const { x0, x1, zTop, zBot } = GLASS;
  const positions = [];
  const uvs = [];
  const uSpan = x1 - x0;
  const vSpan = zBot - zTop;

  const read = (vi) => [p[vi * 3], p[vi * 3 + 1], p[vi * 3 + 2]];
  const inside = (v) => v[0] > x0 && v[0] < x1 && v[2] > zTop && v[2] < zBot;

  for (let t = 0; t < triCount; t += 1) {
    const o = t * 3;
    const a = idx[o];
    const b = idx[o + 1];
    const c = idx[o + 2];
    const ny = (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) / 3;
    const cy = (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3;
    const va = read(a);
    const vb = read(b);
    const vc = read(c);
    const front = ny > 0.62 && cy > 0.012;
    const fullyInside = inside(va) && inside(vb) && inside(vc);

    if (front) {
      const clipped = clipGlassPolygon([va, vb, vc], x0, x1, zTop, zBot);
      for (let i = 1; i < clipped.length - 1; i += 1) {
        const tri = [clipped[0], clipped[i], clipped[i + 1]];
        for (let k = 0; k < 3; k += 1) {
          const v = tri[k];
          positions.push(v[0], v[1] + 0.00035, v[2]);
          uvs.push((v[0] - x0) / uSpan, (zBot - v[2]) / vSpan);
        }
      }
    }

    if (!fullyInside) {
      bodyList[bodyCount++] = a;
      bodyList[bodyCount++] = b;
      bodyList[bodyCount++] = c;
    }
  }

  if (positions.length < 90) return null;

  geom.setIndex(new THREE.BufferAttribute(bodyList.subarray(0, bodyCount), 1));
  geom.computeBoundingSphere();

  const screenGeom = new THREE.BufferGeometry();
  screenGeom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  screenGeom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  screenGeom.computeVertexNormals();
  screenGeom.computeBoundingSphere();

  syncCanvasToGlass();
  const screenMat = new THREE.MeshBasicMaterial({
    map: screenTexture,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const glass = new THREE.Mesh(screenGeom, screenMat);
  glass.name = "glass-ui";
  glass.frustumCulled = false;
  return glass;
}

function makeHomeButtonTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  const c = size / 2;

  g.fillStyle = "#f4f5f6";
  g.beginPath();
  g.arc(c, c, 96, 0, Math.PI * 2);
  g.fill();

  // Thin metal band, same size as before the cover was enlarged.
  g.save();
  g.beginPath();
  g.arc(c, c, 122, 0, Math.PI * 2);
  g.arc(c, c, 96, 0, Math.PI * 2, true);
  g.clip();
  const metal = g.createLinearGradient(48, 36, 214, 220);
  metal.addColorStop(0, "#fbfcfd");
  metal.addColorStop(0.28, "#d5d8dc");
  metal.addColorStop(0.55, "#9aa0a6");
  metal.addColorStop(0.78, "#aeb4ba");
  metal.addColorStop(1, "#d5d8dc");
  g.fillStyle = metal;
  g.fillRect(0, 0, size, size);
  g.restore();

  g.lineWidth = 2.5;
  g.strokeStyle = "rgba(255,255,255,0.85)";
  g.beginPath();
  g.arc(c, c, 97.5, 0, Math.PI * 2);
  g.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function addHomeButton(mesh) {
  // Chin button. The camera end is the more-negative Z, so the button is near z=0.
  // Local +Y is the front, so -90° X lays the disc on the chin facing out.
  const layFlat = -Math.PI / 2;

  const button = new THREE.Mesh(
    new THREE.CircleGeometry(0.043, 96),
    new THREE.MeshBasicMaterial({
      map: makeHomeButtonTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  button.position.set(0, 0.0334, -0.089);
  button.rotation.x = layFlat;
  button.renderOrder = 4;
  mesh.add(button);
}

function layoutPhone() {
  if (!phoneReady || phoneLocalSize.y <= 0) return;

  const width = canvasWrap.clientWidth || window.innerWidth;
  const height = canvasWrap.clientHeight || window.innerHeight;
  const isMobile = width <= 720 || height <= 720;

  // Smaller on phones so the full device stays in frame with HUD space.
  const targetHeight = isMobile ? 0.72 : 0.92;
  const scale = targetHeight / Math.max(phoneLocalSize.y, 0.001);
  phoneRoot.scale.setScalar(scale);
  phoneRoot.rotation.set(0, 0, 0);
  phoneRoot.position.set(0, 0, 0);
  phoneRoot.updateMatrixWorld(true);

  let fitted = new THREE.Box3().setFromObject(phoneRoot);
  const fittedCenter = fitted.getCenter(new THREE.Vector3());
  phoneRoot.position.sub(fittedCenter);
  phoneRoot.position.y += height < 760 ? 0 : 0.03;
  phoneRoot.updateMatrixWorld(true);

  fitted = new THREE.Box3().setFromObject(phoneRoot);
  const fittedSize = fitted.getSize(new THREE.Vector3());
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const halfH = fittedSize.y * 0.5;
  const halfW = fittedSize.x * 0.5;
  const distForH = halfH / Math.tan(vFov * 0.5);
  const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * Math.max(camera.aspect, 0.01));
  const distForW = halfW / Math.tan(hFov * 0.5);
  const margin = isMobile ? 1.72 : 1.42;
  let distance = Math.max(distForH, distForW) * margin;

  const lookY = fitted.getCenter(new THREE.Vector3()).y;
  const topPad = Math.max(16, height * 0.03);
  const hintReserve = hintGap(height) + 40;
  const projectY = (y) => {
    hintPoint.set(0, y, (fitted.min.z + fitted.max.z) * 0.5);
    hintPoint.project(camera);
    return (1 - hintPoint.y) * 0.5 * height;
  };
  for (let i = 0; i < 12; i += 1) {
    camera.position.set(0, lookY, distance);
    camera.lookAt(0, lookY, 0);
    camera.updateMatrixWorld(true);
    const top = projectY(fitted.max.y);
    const bottom = projectY(fitted.min.y);
    if (top >= topPad && bottom <= height - hintReserve) break;
    distance *= 1.07;
  }
  restPosition.copy(phoneRoot.position);
  restCameraZ = distance;
  measureMaxDolly();
}

function measureMaxDolly() {
  const viewH = canvasWrap.clientHeight || window.innerHeight;
  const viewW = canvasWrap.clientWidth || window.innerWidth;
  const pad = Math.max(10, Math.min(viewW, viewH) * 0.02);
  const span = restCameraZ - restPosition.z;
  if (span <= 0.01) {
    maxDolly = 0;
    return;
  }
  const fits = (amount) => {
    phoneRoot.position.z = restPosition.z + span * amount;
    phoneRoot.updateMatrixWorld(true);
    dollyBox.setFromObject(phoneRoot);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const x of [dollyBox.min.x, dollyBox.max.x]) {
      for (const y of [dollyBox.min.y, dollyBox.max.y]) {
        for (const z of [dollyBox.min.z, dollyBox.max.z]) {
          dollyCorner.set(x, y, z).project(camera);
          const px = (dollyCorner.x * 0.5 + 0.5) * viewW;
          const py = (-dollyCorner.y * 0.5 + 0.5) * viewH;
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
          minY = Math.min(minY, py);
          maxY = Math.max(maxY, py);
        }
      }
    }
    return minX >= pad && minY >= pad && maxX <= viewW - pad && maxY <= viewH - pad;
  };
  let lo = 0;
  let hi = 0.34;
  for (let i = 0; i < 8; i += 1) {
    const mid = (lo + hi) * 0.5;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  maxDolly = lo;
  phoneRoot.position.copy(restPosition);
  phoneRoot.updateMatrixWorld(true);
}

function preparePhone(model) {
  // Reset root so measurement is in true local units (not a pre-layout scale).
  phoneRoot.scale.set(1, 1, 1);
  phoneRoot.position.set(0, 0, 0);
  phoneRoot.rotation.set(0, 0, 0);
  phoneRoot.add(model);
  model.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  model.position.sub(center);
  model.updateMatrixWorld(true);
  phoneLocalSize.copy(size);

  phoneMesh = findPhoneMesh(model);
  setStatus("正在把画面铺进屏幕…");
  if (screenMesh) {
    screenMesh.parent?.remove(screenMesh);
    screenMesh = null;
  }
  screenMesh = phoneMesh ? extractScreenMesh(phoneMesh) : null;
  if (screenMesh) phoneMesh.add(screenMesh);
  if (phoneMesh) {
    addHomeButton(phoneMesh);
  }
  phoneReady = true;
  layoutPhone();

  return { size, glass: Boolean(screenMesh) };
}

function resize() {
  const width = canvasWrap.clientWidth || window.innerWidth;
  const height = canvasWrap.clientHeight || window.innerHeight;
  camera.aspect = width / Math.max(height, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  if (phoneReady) layoutPhone();
}

function animate(now) {
  const baseTiltX = pointerNY * 0.028;
  const baseTiltY = pointerNX * 0.05;
  let shakeY = 0;
  if (shaking) {
    const t = (now - shakeStart) / 1000;
    if (t < 0.7) {
      shakeY = Math.sin(t * 48) * 0.085 * Math.exp(-3.6 * t);
    } else {
      shaking = false;
    }
  }

  let screenDirty = false;
  if (revealing) {
    const duration = reduceMotion ? 1 : 420;
    screenReveal = Math.min(1, (now - revealStart) / duration);
    screenDirty = true;
    if (screenReveal >= 1) revealing = false;
  }

  if (notifAnimating) {
    const duration = reduceMotion ? 180 : 780;
    const t = (now - notifStart) / duration;
    notifProgress = Math.min(1, Math.max(0, t));
    screenDirty = true;
    if (notifProgress >= 1) {
      notifAnimating = false;
      if (!rippleReadyAt) rippleReadyAt = now + (reduceMotion ? 0 : 320);
    }
  }
  if (rippleReadyAt && now >= rippleReadyAt && !reduceMotion && openProgress === 0 && !opening) {
    screenDirty = true;
  }
  if (opening) {
    const duration = reduceMotion ? 1 : 520;
    openProgress = Math.min(1, (now - openStart) / duration);
    screenDirty = true;
    if (openProgress >= 1) opening = false;
  }
  if (openProgress > 0.2 && !reduceMotion && !scannerActive()) screenDirty = true;
  if (screenDirty) paintScreen();

  if (phoneReady) {
    const dolly = easeOutCubic(openProgress);
    phoneRoot.position.copy(restPosition);
    phoneRoot.position.z += (restCameraZ - restPosition.z) * maxDolly * dolly;
  }
  const straighten = 1 - easeOutCubic(openProgress);
  phoneRoot.rotation.x = THREE.MathUtils.lerp(phoneRoot.rotation.x, baseTiltX * straighten, 0.08);
  phoneRoot.rotation.y = THREE.MathUtils.lerp(phoneRoot.rotation.y, baseTiltY * straighten, 0.12) + shakeY * straighten;
  if (openProgress >= 1) {
    phoneRoot.rotation.x = 0;
    phoneRoot.rotation.y = 0;
  }
  placeNameLayer();
  placeHint();
  if (!scannerActive()) renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

const hintPoint = new THREE.Vector3();

function hintGap(height) {
  return Math.max(28, Math.min(46, height * 0.04));
}

function placeHint() {
  if (!phoneReady || startBtn.hidden) return;
  const box = new THREE.Box3().setFromObject(phoneRoot);
  hintPoint.set(0, box.min.y, 0);
  hintPoint.project(camera);
  const height = canvasWrap.clientHeight || window.innerHeight;
  const bottom = (1 - hintPoint.y) * 0.5 * height;
  const gap = hintGap(height);
  hudEl.style.top = `${bottom + gap}px`;
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function startExperience() {
  if (started) return;
  started = true;
  document.body.classList.remove("is-ready");
  startBtn.hidden = true;
  setStatus("来消息了…", true);
  await ensureAudio();

  // 1) Phone vibrates first while screen is still black.
  playNotificationSound();
  shaking = !reduceMotion;
  shakeStart = performance.now();
  await wait(reduceMotion ? 220 : 780);

  // 2) Screen brightens in, the way a phone wakes.
  screenOn = true;
  screenReveal = 0;
  notifProgress = 0;
  rippleReadyAt = 0;
  revealing = !reduceMotion;
  revealStart = performance.now();
  paintScreen();
  await wait(reduceMotion ? 80 : 460);

  // 3) Notification springs up from the bottom (iOS-style).
  notifAnimating = true;
  notifStart = performance.now();
  setStatus("你收到了一条消息", true);
}

window.addEventListener("pointermove", (event) => {
  if (scannerActive()) return;
  pointerNX = (event.clientX / window.innerWidth - 0.5) * 2;
  pointerNY = (event.clientY / window.innerHeight - 0.5) * 2;
  renderer.domElement.style.cursor = hitCard(screenPointFromEvent(event)) ? "pointer" : "";
});
window.addEventListener("resize", resize);
const scanPane = document.getElementById("scanPane");

function openScanner(name) {
  nameInput.blur();
  nameLayer.classList.remove("is-live");
  document.body.classList.add("is-scanner");
  scanPane.hidden = false;
  requestAnimationFrame(() => scanPane.classList.add("is-on"));
  startScanner(name);
}

function confetti() {
  const c = document.getElementById("fx");
  if (!c) return;
  const g = c.getContext("2d");
  const d = window.devicePixelRatio || 1;
  c.width = innerWidth * d;
  c.height = innerHeight * d;
  g.setTransform(d, 0, 0, d, 0, 0);
  const cols = ["#ff6b8b", "#ffc233", "#4cc9f0", "#7ae582", "#b388ff", "#ff9f68"];
  const P = Array.from({ length: 170 }, () => {
    const a = Math.random() * Math.PI * 2;
    const s = 7 + Math.random() * 13;
    return {
      x: innerWidth / 2,
      y: innerHeight / 2,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - 7,
      w: 7 + Math.random() * 7,
      h: 20 + Math.random() * 26,
      rx: Math.random() * 6,
      ry: Math.random() * 6,
      rz: Math.random() * 6,
      vrx: 0.08 + Math.random() * 0.2,
      vry: 0.08 + Math.random() * 0.2,
      vrz: (Math.random() - 0.5) * 0.2,
      c: cols[(Math.random() * 6) | 0],
      ph: Math.random() * 6,
    };
  });
  const t0 = performance.now();
  (function frame(t) {
    const e = t - t0;
    g.clearRect(0, 0, innerWidth, innerHeight);
    const fade = Math.max(0, Math.min(1, (5200 - e) / 1200));
    P.forEach((p) => {
      p.vx *= 0.965;
      p.vy = p.vy * 0.965 + 0.28;
      p.x += p.vx + Math.sin(e / 300 + p.ph) * 0.6;
      p.y += p.vy * 0.6;
      p.rx += p.vrx;
      p.ry += p.vry;
      p.rz += p.vrz;
      const sx = Math.cos(p.ry);
      const sy = Math.cos(p.rx);
      const persp = 1 + Math.sin(p.rx) * 0.12;
      g.save();
      g.globalAlpha = fade;
      g.translate(p.x, p.y);
      g.rotate(p.rz);
      g.scale(sx * persp, sy * persp);
      g.fillStyle = p.c;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.fillStyle = `rgba(${sx * sy > 0 ? "255,255,255" : "0,0,0"},.${Math.abs(sx * sy) > 0.5 ? 1 : 2})`;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    });
    if (e < 5400) requestAnimationFrame(frame);
    else g.clearRect(0, 0, innerWidth, innerHeight);
  })(t0);
}

window.addEventListener("scan-granted", (event) => {
  const v = event.detail?.name ?? "";
  const letterS = document.getElementById("letterS");
  const letter = document.getElementById("letter");
  const n = document.getElementById("lName");
  if (n) {
    const L = Math.max([...v].length, 1);
    n.textContent = v;
    n.style.fontSize = `${Math.min(6.8, 23 / L)}cqw`;
    document.fonts.load(`40px "ZCOOL KuaiLe"`, v).catch(() => {});
  }
  if (!letterS || !letter) return;
  letterS.hidden = false;
  startLetterPaper(v);
  setTimeout(() => {
    requestAnimationFrame(() => {
      letterS.classList.add("is-on");
      letter.classList.add("in");
      if (!reduceMotion) confetti();
    });
  }, 800);
});

nameForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name) {
    nameInput.classList.remove("is-err");
    void nameInput.offsetWidth;
    nameInput.classList.add("is-err");
    nameInput.focus();
    return;
  }
  nameInput.classList.remove("is-err");
  openScanner(name);
});

window.addEventListener("pointerdown", (event) => {
  if (scannerActive()) return;
  if (!phoneReady) return;
  if (!started) {
    startExperience();
    return;
  }
  if (hitCard(screenPointFromEvent(event))) openMessage();
});

resize();
requestAnimationFrame(animate);

const loader = new GLTFLoader();
loader.load(
  "./assets/models/iphone.glb",
  (gltf) => {
    const model = gltf.scene;
    stylePhoneLikeReference(model);
    const { size, glass } = preparePhone(model);
    window.__phoneDebug = {
      size: size.toArray(),
      glass,
      cam: camera.position.toArray(),
    };

    setStatus("模型已就绪");
    document.body.classList.add("is-ready");
    startBtn.hidden = false;
    placeHint();
    statusEl.textContent = "";
  },
  (event) => {
    if (!event.total) return;
    const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
    setStatus(`正在加载手机模型… ${pct}%`);
  },
  (error) => {
    console.error(error);
    setStatus("模型加载失败，请刷新重试");
  },
);

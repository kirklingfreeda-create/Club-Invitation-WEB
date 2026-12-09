import * as THREE from "three";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";

const PAPER_W = 1.02;
const PAPER_H = 1.44;
const THICK = 0.01;
const PW = PAPER_W.toFixed(4);
const PH = PAPER_H.toFixed(4);

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let started = false;

function findOpaqueBounds(data, w, h) {
  let x0 = w;
  let y0 = h;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 40 || r + g + b < 36) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (x1 <= x0 || y1 <= y0) return { x: 0, y: 0, w, h };
  const pad = Math.round(Math.min(w, h) * 0.028);
  x0 = Math.min(w - 2, Math.max(0, x0 + pad));
  y0 = Math.min(h - 2, Math.max(0, y0 + pad));
  x1 = Math.max(x0 + 1, Math.min(w, x1 - pad));
  y1 = Math.max(y0 + 1, Math.min(h, y1 - pad));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function recolorWarmFold(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const sx = Math.max(0, Math.min(w - 1, Math.floor(w * 0.42)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(h * 0.22)));
  const pi = (sy * w + sx) * 4;
  const pr = d[pi];
  const pg = d[pi + 1];
  const pb = d[pi + 2];
  const x0 = Math.floor(w * 0.58);
  const y1 = Math.floor(h * 0.24);
  for (let y = 0; y < y1; y++) {
    for (let x = x0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (lum < 168) continue;
      if (sat > 22 && b + 8 >= r) continue;
      if (r - b < 12 || g - b < 5) continue;
      const t = Math.min(1, (r - b - 12) / 28);
      d[i] = Math.round(r + (pr - r) * t);
      d[i + 1] = Math.round(g + (pg - g) * t);
      d[i + 2] = Math.round(b + (pb - b) * t);
    }
  }
  ctx.putImageData(img, 0, 0);
}

async function paintLetter(name) {
  const img = new Image();
  img.src = "./assets/letter.webp";
  await img.decode();

  const scale = 2;
  const sw = Math.round(img.naturalWidth * scale);
  const sh = Math.round(img.naturalHeight * scale);
  const src = document.createElement("canvas");
  src.width = sw;
  src.height = sh;
  const sctx = src.getContext("2d");
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(img, 0, 0, sw, sh);

  const v = (name || "").trim();
  if (v) {
    const namePx = 4.4 * (sw / 100);
    try {
      await document.fonts.load(`${namePx}px "ZCOOL KuaiLe"`, v);
      await document.fonts.ready;
    } catch (_) {}
    sctx.font = `${namePx}px "ZCOOL KuaiLe", "Noto Sans SC", sans-serif`;
    sctx.fillStyle = "#2a2a3a";
    sctx.textAlign = "center";
    sctx.textBaseline = "alphabetic";
    sctx.fillText(v, (0.248 + 0.11) * sw, (1 - 0.869) * sh);
  }

  const box = findOpaqueBounds(sctx.getImageData(0, 0, sw, sh).data, sw, sh);
  const canvas = document.createElement("canvas");
  canvas.width = box.w;
  canvas.height = box.h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  recolorWarmFold(ctx, canvas.width, canvas.height);
  return canvas;
}

function applyPaperDeform(mat, uniforms) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uAmp = uniforms.uAmp;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
      uniform float uTime;
      uniform float uAmp;
      varying float vLetter;
      const float PW = ${PW};
      const float PH = ${PH};

      vec3 deform(vec3 pos, float t) {
        float u = pos.x / PW + 0.5;
        float v = pos.y / PH + 0.5;
        float mid = smoothstep(0.08, 0.34, v) * smoothstep(0.78, 0.5, v);
        float body = smoothstep(0.03, 0.16, v) * smoothstep(0.97, 0.84, v);
        float flutter = 0.01 * sin(t * 0.7 + u * 1.2) + 0.007 * sin(t * 1.1 + v * 1.6);
        float ripple =
          0.0075 * sin(u * 4.2 + t * 0.52) * sin(v * 2.6 + 0.35) +
          0.0045 * sin(u * 7.1 - t * 0.34 + v * 1.8) +
          0.0028 * sin(u * 11.0 + v * 8.4 + t * 0.85);
        float wave = (mid * (0.024 + flutter) + body * ripple) * uAmp;

        vec2 A = vec2(PW * 0.5, PH * 0.24);
        vec2 B = vec2(PW * 0.04, PH * 0.5);
        vec2 axis = normalize(B - A);
        vec2 perp = vec2(-axis.y, axis.x);
        vec2 corner = vec2(PW * 0.5, PH * 0.5);
        if (dot(perp, corner - A) < 0.0) perp = -perp;

        float dist = dot(pos.xy - A, perp);
        wave *= 1.0 - smoothstep(-0.11, -0.015, dist);
        if (dist <= 0.0) {
          return vec3(pos.xy, pos.z + wave);
        }
        float R = 0.12;
        float thetaMax = 2.15;
        float theta = dist / R;
        vec2 foot = pos.xy - perp * dist;
        float thick = pos.z;
        float s;
        float c;
        float extra = 0.0;
        if (theta > thetaMax) {
          extra = dist - R * thetaMax;
          s = sin(thetaMax);
          c = cos(thetaMax);
        } else {
          s = sin(theta);
          c = cos(theta);
        }
        float perpN = R * s + extra * c - thick * s;
        float zN = R * (1.0 - c) + extra * s + thick * c;
        return vec3(foot + perp * perpN, zN);
      }`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <beginnormal_vertex>",
      `
      vec3 p0 = deform(position, uTime);
      vec3 px = deform(position + vec3(0.005, 0.0, 0.0), uTime);
      vec3 py = deform(position + vec3(0.0, 0.005, 0.0), uTime);
      vec3 objectNormal = normalize(cross(px - p0, py - p0));
      if (position.z < 0.0) objectNormal = -objectNormal;
      #ifdef FLIP_SIDED
        objectNormal = -objectNormal;
      #endif
      #ifdef USE_TANGENT
        vec3 objectTangent = vec3(tangent.xyz);
      #endif
      `,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `
      vLetter = position.z > 0.0 ? 1.0 : 0.0;
      vec3 transformed = deform(position, uTime);
      `,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      `#include <common>
      varying float vLetter;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
      #ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D(map, vMapUv);
        vec3 paperBack = vec3(0.910, 0.933, 0.961);
        sampledDiffuseColor.rgb = mix(paperBack, sampledDiffuseColor.rgb, vLetter);
        diffuseColor *= sampledDiffuseColor;
      #endif
      `,
    );
  };
  mat.customProgramCacheKey = () => "invite-sheet-curl-v7";
}

export function startLetterPaper(name) {
  if (started) return;
  started = true;

  const canvas = document.getElementById("letterCanvas");
  const wrap = canvas?.parentElement;
  if (!canvas || !wrap) return;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.LinearToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40);
  camera.position.set(0, 0, 3.85);
  camera.lookAt(0, 0, 0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.05).texture;
  pmrem.dispose();
  scene.environmentIntensity = 0.3;
  scene.add(new THREE.HemisphereLight(0xf7f8fa, 0x8a9098, 0.42));
  const key = new THREE.DirectionalLight(0xfff8f2, 0.95);
  key.position.set(-1.55, 1.85, 1.15);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xeef2f6, 0.32);
  rim.position.set(1.7, 1.1, 1.5);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xd8dee6, 0.16);
  fill.position.set(0.2, -1.1, 1.0);
  scene.add(fill);

  const uniforms = { uTime: { value: 0 }, uAmp: { value: 0 } };
  const geo = new THREE.BoxGeometry(PAPER_W, PAPER_H, THICK, 120, 168, 2);
  const blank = document.createElement("canvas");
  blank.width = 2;
  blank.height = 2;
  const bctx = blank.getContext("2d");
  bctx.fillStyle = "#faf8f4";
  bctx.fillRect(0, 0, 2, 2);
  const mat = new THREE.MeshStandardMaterial({
    map: new THREE.CanvasTexture(blank),
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0,
    envMapIntensity: 0.28,
  });
  applyPaperDeform(mat, uniforms);
  const sheet = new THREE.Mesh(geo, mat);
  scene.add(sheet);

  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  {
    const g = shadowCanvas.getContext("2d");
    const grd = g.createRadialGradient(128, 128, 20, 128, 128, 124);
    grd.addColorStop(0, "rgba(40,45,52,0.28)");
    grd.addColorStop(0.55, "rgba(40,45,52,0.1)");
    grd.addColorStop(1, "rgba(40,45,52,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
  }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(PAPER_W * 1.55, PAPER_H * 1.45),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false, toneMapped: false }),
  );
  shadow.position.set(0, -0.04, -0.16);
  scene.add(shadow);

  const fit = () => {
    const w = wrap.clientWidth || 1;
    const h = wrap.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const dist = camera.position.z;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((PAPER_H * 0.56) / dist));
    camera.updateProjectionMatrix();
  };
  fit();
  window.addEventListener("resize", fit);

  const t0 = performance.now();
  paintLetter(name).then((painted) => {
    const tex = new THREE.CanvasTexture(painted);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 1;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    mat.map = tex;
    mat.needsUpdate = true;
  });

  const tick = (now) => {
    const t = (now - t0) / 1000;
    const enter = Math.min(1, t / 2.15);
    const e = 1 - (1 - enter) ** 3;
    uniforms.uTime.value = reduceMotion ? 0 : t;
    uniforms.uAmp.value = reduceMotion ? 0.35 : e;
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

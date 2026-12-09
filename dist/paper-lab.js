import * as THREE from "three";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";

const PAPER_W = 1.02;
const PAPER_H = 1.44;
const THICK = 0.01;

const canvas = document.getElementById("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
renderer.setClearColor(0xc5c9ce, 1);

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

function grainTexture() {
  const s = 512;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const g = c.getContext("2d");
  const img = g.createImageData(s, s);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 8;
    d[i] = 252 + n;
    d[i + 1] = 251 + n;
    d[i + 2] = 248 + n * 0.6;
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 3.2);
  tex.anisotropy = 4;
  return tex;
}

const PW = PAPER_W.toFixed(4);
const PH = PAPER_H.toFixed(4);

const uniforms = { uTime: { value: 0 } };
const geo = new THREE.BoxGeometry(PAPER_W, PAPER_H, THICK, 96, 140, 1);
const mat = new THREE.MeshStandardMaterial({
  map: grainTexture(),
  color: 0xfaf8f4,
  roughness: 0.78,
  metalness: 0,
  envMapIntensity: 0.28,
});
mat.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = uniforms.uTime;
  shader.vertexShader = shader.vertexShader.replace(
    "#include <common>",
    `#include <common>
    uniform float uTime;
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
      float wave = mid * (0.024 + flutter) + body * ripple;

      vec2 A = vec2(PW * 0.5, PH * 0.24);
      vec2 B = vec2(PW * 0.04, PH * 0.5);
      vec2 axis = normalize(B - A);
      vec2 perp = vec2(-axis.y, axis.x);
      vec2 corner = vec2(PW * 0.5, PH * 0.5);
      if (dot(perp, corner - A) < 0.0) perp = -perp;

      float dist = dot(pos.xy - A, perp);
      if (dist <= 0.0) {
        return vec3(pos.xy, pos.z + wave);
      }
      float R = 0.12 * (0.95 + 0.05 * sin(t * 1.05));
      float theta = clamp(dist / R, 0.0, 2.5);
      vec2 foot = pos.xy - perp * dist;
      float s = sin(theta);
      float c = cos(theta);
      float thick = pos.z;
      float perpN = R * s - thick * s;
      float zN = R * (1.0 - c) + thick * c;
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
    "vec3 transformed = deform(position, uTime);",
  );
};
mat.customProgramCacheKey = () => "blank-sheet-curl-v7";

const sheet = new THREE.Mesh(geo, mat);
scene.add(sheet);

const shadowCanvas = document.createElement("canvas");
shadowCanvas.width = 256;
shadowCanvas.height = 256;
{
  const g = shadowCanvas.getContext("2d");
  const grd = g.createRadialGradient(128, 128, 20, 128, 128, 124);
  grd.addColorStop(0, "rgba(40,45,52,0.35)");
  grd.addColorStop(0.55, "rgba(40,45,52,0.12)");
  grd.addColorStop(1, "rgba(40,45,52,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
}
const shadow = new THREE.Mesh(
  new THREE.PlaneGeometry(PAPER_W * 1.55, PAPER_H * 1.45),
  new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false }),
);
shadow.position.set(0, -0.04, -0.16);
scene.add(shadow);

sheet.rotation.set(0, 0, 0);
shadow.rotation.set(0, 0, 0);

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    camera.position.z = Math.max(1.6, Math.min(5.2, camera.position.z + e.deltaY * 0.002));
  },
  { passive: false },
);

function fit() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", fit);
fit();

const t0 = performance.now();
const tick = (now) => {
  const t = (now - t0) / 1000;
  uniforms.uTime.value = t;
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);

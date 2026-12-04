// Scroll-driven 3D scene: a length of silk that unfurls, twists and changes dye as the page scrolls,
// with zari (gold thread) particles around it.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const vertex = /* glsl */ `
uniform float uTime; uniform float uScroll;
varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
vec3 shape(vec2 p) {
  float t = uTime * 0.55;
  float wave = sin(p.x * 1.1 + t) * 0.45 + sin(p.x * 2.3 - p.y * 1.7 + t * 1.4) * 0.18 + cos(p.y * 2.9 + t * 0.8) * 0.12;
  float a = p.x * (0.18 + uScroll * 0.55) + uScroll * 3.1416;
  float y = p.y * cos(a) - wave * sin(a);
  float z = p.y * sin(a) + wave * cos(a);
  return vec3(p.x, y + sin(p.x * 0.7 + t * 0.6) * 0.25, z);
}
void main() {
  vUv = uv;
  vec2 p = position.xy;
  vec3 pos = shape(p);
  vec3 dx = shape(p + vec2(0.02, 0.0)) - pos;
  vec3 dy = shape(p + vec2(0.0, 0.02)) - pos;
  vNormal = normalize(normalMatrix * normalize(cross(dx, dy)));
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const fragment = /* glsl */ `
uniform float uScroll;
varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
void main() {
  vec3 n = normalize(vNormal); if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(vView);
  vec3 l = normalize(vec3(0.4, 0.7, 0.8));
  vec3 maroon = vec3(0.46, 0.07, 0.19), indigo = vec3(0.11, 0.12, 0.42), emerald = vec3(0.02, 0.31, 0.27);
  vec3 dye = mix(maroon, indigo, smoothstep(0.15, 0.5, uScroll));
  dye = mix(dye, emerald, smoothstep(0.55, 0.9, uScroll));
  float diff = max(dot(n, l), 0.0);
  float sheen = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float spec = pow(max(dot(n, normalize(l + v)), 0.0), 38.0);
  vec3 gold = vec3(0.86, 0.66, 0.29);
  float edge = step(vUv.y, 0.07) + step(0.93, vUv.y);
  float motif = step(0.82, sin(vUv.x * 260.0) * sin(vUv.y * 90.0)) * edge;
  float line = step(abs(vUv.y - 0.09), 0.004) + step(abs(vUv.y - 0.91), 0.004);
  float weave = 0.94 + 0.06 * sin(vUv.x * 900.0) * sin(vUv.y * 380.0);
  vec3 color = dye * (0.28 + diff * 0.95) * weave + gold * (sheen * 0.35 + spec * 0.55);
  color = mix(color, gold * (0.55 + diff * 0.6 + spec), clamp(motif + line, 0.0, 1.0));
  gl_FragColor = vec4(color, 1.0);
}`;

export default function Scene() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); }
    catch { el.classList.add('no-webgl'); return; }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const uniforms = { uTime: { value: 0 }, uScroll: { value: 0 } };
    const clothGeo = new THREE.PlaneGeometry(9, 2.6, 220, 60);
    const clothMat = new THREE.ShaderMaterial({ uniforms, vertexShader: vertex, fragmentShader: fragment, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.frustumCulled = false;
    scene.add(cloth);

    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) positions.set([(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7], i * 3);
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dustMat = new THREE.PointsMaterial({ color: 0xd6a84a, size: 0.028, transparent: true, opacity: 0.75 });
    const dust = new THREE.Points(dustGeo, dustMat);
    scene.add(dust);

    const pointer = { x: 0, y: 0 };
    let target = 0, frame = 0, wide = true;
    const onScroll = () => { const max = document.documentElement.scrollHeight - innerHeight; target = max > 0 ? Math.min(1, scrollY / max) : 0; if (still) draw(0); };
    const onMove = (e: PointerEvent) => { pointer.x = e.clientX / innerWidth - 0.5; pointer.y = e.clientY / innerHeight - 0.5; };
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      wide = w > 820;
      if (still) draw(0);
    };
    function draw(time: number) {
      const s = uniforms.uScroll.value + (target - uniforms.uScroll.value) * (still ? 1 : 0.06);
      uniforms.uScroll.value = s;
      uniforms.uTime.value = time / 1000;
      cloth.position.x = wide ? 1.9 - Math.sin(s * Math.PI * 2) * 2.2 : 0;
      cloth.position.y = wide ? 0 : -1.1;
      cloth.rotation.set(0.15 + s * 0.5, -0.35 + s * 1.1 + pointer.x * 0.25, 0.32 - s * 0.65);
      dust.rotation.set(s * 0.8 + pointer.y * 0.1, time * 0.00003 + s * 1.6, 0);
      camera.position.set(0, -pointer.y * 0.4, (wide ? 8.2 : 11) - Math.sin(s * Math.PI) * 1.4);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
    }
    const loop = (time: number) => { if (!document.hidden) draw(time); frame = requestAnimationFrame(loop); };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    addEventListener('scroll', onScroll, { passive: true });
    if (!still) addEventListener('pointermove', onMove, { passive: true });
    resize(); onScroll();
    if (still) draw(0); else frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame); observer.disconnect();
      removeEventListener('scroll', onScroll); removeEventListener('pointermove', onMove);
      clothGeo.dispose(); clothMat.dispose(); dustGeo.dispose(); dustMat.dispose(); renderer.dispose(); renderer.domElement.remove();
    };
  }, []);
  return <div ref={host} className="scene" aria-hidden="true" />;
}

/**
 * Risk landscape: a space-time view of the trip. Time runs left to right, distance runs back to front,
 * and forecast risk rises as terrain. The trip is a tube laid over it; changing the departure slides
 * the tube through time. Plain three.js in one isolated leaf (no Motion in this tree), lazy-loaded.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RISK_LEVELS, type RiskLevel } from '../../domain/modes';
import { riskField, type Plan } from '../../domain/window';
import { useColorScheme } from '../../hooks/useColorScheme';
import { clock, distance, type UnitSystem } from '../../lib/format';
import { resolveRiskColors } from '../../lib/riskStyle';

interface Props {
  plan: Plan;
  journeyIndex: number;
  offset: number;
  onOffset: (offset: number) => void;
  units: UnitSystem;
}

const HOUR = 3_600_000;
const WIDTH = 14; // world units for the time axis
const DEPTH = 5.6; // world units for the distance axis
const LIFT = 0.55; // height per risk level

export default function RiskTerrain3D({ plan, journeyIndex, offset, onOffset, units }: Readonly<Props>) {
  const host = useRef<HTMLDivElement>(null);
  const scheme = useColorScheme();
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  // The render loop reads these without re-creating the scene.
  const offsetRef = useRef(offset);
  const onOffsetRef = useRef(onOffset);
  /** Asks the scene for a frame (it renders on demand). */
  const requestRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    offsetRef.current = offset;
    onOffsetRef.current = onOffset;
    // A new departure: the trip slides to it, a frame at a time, then rendering stops again.
    requestRef.current();
  }, [offset, onOffset]);

  const journey = plan.journeys[journeyIndex]!;
  const coverage = Math.floor(
    (Math.min(...plan.forecasts.map((f) => f.startMs + f.hours.length * HOUR)) - plan.anchorMs) / HOUR,
  );
  const hours = Math.max(2, Math.min(coverage, plan.maxOffset + Math.ceil(journey.totalS / 3600) + 2));
  const field = useMemo(() => riskField(plan, journeyIndex, hours), [plan, journeyIndex, hours]);
  /** Softened copy for the surface, so single cells read as ridges rather than spikes. */
  const relief = useMemo(
    () =>
      field.map((row, i) =>
        row.map((_, h) => {
          let sum = 0;
          let n = 0;
          for (let di = -1; di <= 1; di++) {
            for (let dh = -1; dh <= 1; dh++) {
              const val = field[i + di]?.[h + dh];
              if (val === undefined) continue;
              const w = di === 0 && dh === 0 ? 4 : 1;
              sum += (val ?? 0) * w;
              n += w;
            }
          }
          return n ? sum / n : 0;
        }),
      ),
    [field],
  );

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    const palette = resolveRiskColors();
    const cps = journey.checkpoints;
    const total = journey.distanceKm;

    /* ---------- coordinate system ---------- */
    const xOf = (h: number) => (h / (hours - 1)) * WIDTH - WIDTH / 2;
    const zOf = (km: number) => (km / total) * DEPTH - DEPTH / 2;
    const levelAt = (h: number, km: number): number => {
      // bilinear over (hour, checkpoint) so the surface is smooth
      const hi = Math.max(0, Math.min(hours - 1, h));
      let i = cps.findIndex((cp) => cp.km >= km);
      if (i <= 0) i = 1;
      const a = cps[i - 1]!;
      const b = cps[i] ?? a;
      const fz = b.km > a.km ? (km - a.km) / (b.km - a.km) : 0;
      const h0 = Math.floor(hi);
      const h1 = Math.min(hours - 1, h0 + 1);
      const fh = hi - h0;
      const get = (row: number, col: number) => relief[row]?.[col] ?? 0;
      const top = get(i - 1, h0) * (1 - fh) + get(i - 1, h1) * fh;
      const bot = get(i, h0) * (1 - fh) + get(i, h1) * fh;
      return top * (1 - fz) + bot * fz;
    };
    const yOf = (level: number) => Math.pow(level, 1.25) * LIFT;

    /* ---------- renderer, scene, camera ---------- */
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.setAttribute('aria-hidden', 'true');

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(new THREE.Color(v('--panel')), 9, 20);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const home = new THREE.Vector3(-0.8, 5.4, 8.4);
    camera.position.copy(reduce ? home : new THREE.Vector3(-10, 1.6, 12));
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 5;
    controls.maxDistance = 20;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.target.set(0.3, 0.1, 0.5);

    scene.add(new THREE.HemisphereLight(0xffffff, new THREE.Color(v('--bg')), scheme === 'dark' ? 1.1 : 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, scheme === 'dark' ? 1.5 : 1.9);
    sun.position.set(-4, 9, 6);
    scene.add(sun);

    /* ---------- terrain ---------- */
    const segX = Math.min(220, (hours - 1) * 4);
    const segZ = Math.min(120, Math.max(24, cps.length * 3));
    const geo = new THREE.PlaneGeometry(WIDTH, DEPTH, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position!;
    const colors = new Float32Array(pos.count * 3);
    const tmp = new THREE.Color();
    const ground = new THREE.Color(v('--raised'));
    // Calm ground sits close to the panel colour; colour saturates as risk climbs, so storms carry the eye.
    const stops = [0, 1, 2, 3, 4].map((l) => ground.clone().lerp(new THREE.Color(palette[l as RiskLevel]), [0.32, 0.8, 0.92, 1, 1][l]!));
    const unknown = new THREE.Color(palette.x);
    for (let k = 0; k < pos.count; k++) {
      const h = ((pos.getX(k) + WIDTH / 2) / WIDTH) * (hours - 1);
      const km = ((pos.getZ(k) + DEPTH / 2) / DEPTH) * total;
      const lvl = levelAt(h, km);
      pos.setY(k, yOf(lvl));
      const lo = Math.floor(lvl);
      const f = lvl - lo;
      tmp.copy(stops[lo] ?? unknown).lerp(stops[Math.min(4, lo + 1)] ?? unknown, f);
      colors.set([tmp.r, tmp.g, tmp.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, transparent: true, opacity: 0.94 });
    const terrain = new THREE.Mesh(geo, terrainMat);
    scene.add(terrain);

    // Contour-like wire over the surface for an instrument feel.
    const wire = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.PlaneGeometry(WIDTH, DEPTH, Math.round(segX / 4), Math.round(segZ / 3)).rotateX(-Math.PI / 2)),
      new THREE.LineBasicMaterial({ color: new THREE.Color(v('--ink')), transparent: true, opacity: scheme === 'dark' ? 0.08 : 0.06 }),
    );
    const wpos = wire.geometry.attributes.position!;
    for (let k = 0; k < wpos.count; k++) {
      const h = ((wpos.getX(k) + WIDTH / 2) / WIDTH) * (hours - 1);
      const km = ((wpos.getZ(k) + DEPTH / 2) / DEPTH) * total;
      wpos.setY(k, yOf(levelAt(h, km)) + 0.006);
    }
    scene.add(wire);

    // Base plate and "now" wall.
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(WIDTH + 0.4, 0.08, DEPTH + 0.4),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(v('--line')), roughness: 1 }),
    );
    base.position.y = -0.06;
    scene.add(base);
    const nowX = xOf((plan.createdMs - plan.anchorMs) / HOUR);
    const nowWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.02, DEPTH + 0.3),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(v('--brand')), transparent: true, opacity: 0.8 }),
    );
    nowWall.position.set(nowX, 0.02, 0);
    scene.add(nowWall);

    /* ---------- trip tube ---------- */
    const tubeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(v('--brand')),
      emissive: new THREE.Color(v('--brand')),
      emissiveIntensity: scheme === 'dark' ? 1.1 : 0.45,
      roughness: 0.25,
      metalness: 0.1,
    });
    const beadGeo = new THREE.SphereGeometry(0.1, 18, 14);
    const beadMat = new THREE.MeshStandardMaterial({ roughness: 0.4 });
    const beads = new THREE.InstancedMesh(beadGeo, beadMat, cps.length);
    scene.add(beads);
    let tube: THREE.Mesh | null = null;
    const m4 = new THREE.Matrix4();

    const depHours = (k: number) => (k === 0 ? plan.createdMs - plan.anchorMs : k * HOUR) / HOUR;
    const buildTrip = (dep: number) => {
      const pts: THREE.Vector3[] = [];
      const events = cps.map((cp) => ({ t: dep + cp.elapsedS / 3600, km: cp.km }));
      for (const s of journey.stops) {
        events.push({ t: dep + s.startS / 3600, km: s.km }, { t: dep + (s.startS + s.durationS) / 3600, km: s.km });
      }
      events.sort((a, b) => a.t - b.t);
      for (const e of events) pts.push(new THREE.Vector3(xOf(e.t), yOf(levelAt(e.t, e.km)) + 0.2, zOf(e.km)));
      if (tube) {
        tube.geometry.dispose();
        scene.remove(tube);
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(480, pts.length * 8), 0.075, 12, false), tubeMat);
      scene.add(tube);
      cps.forEach((cp, i) => {
        const t = dep + cp.elapsedS / 3600;
        const lvl = field[i]?.[Math.round(t)];
        m4.makeTranslation(xOf(t), yOf(levelAt(t, cp.km)) + 0.2, zOf(cp.km));
        beads.setMatrixAt(i, m4);
        beads.setColorAt(i, new THREE.Color(palette[lvl ?? 'x']));
      });
      beads.instanceMatrix.needsUpdate = true;
      if (beads.instanceColor) beads.instanceColor.needsUpdate = true;
    };
    let shownDep = depHours(offsetRef.current);
    buildTrip(shownDep);

    /* ---------- interaction ---------- */
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const [first] = ray.intersectObject(terrain);
      if (!first) return null;
      const h = ((first.point.x + WIDTH / 2) / WIDTH) * (hours - 1);
      const km = ((first.point.z + DEPTH / 2) / DEPTH) * total;
      return { h, km, x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    const elapsedAtKm = (km: number) => {
      const i = cps.findIndex((cp) => cp.km >= km);
      if (i <= 0) return 0;
      const a = cps[i - 1]!;
      const b = cps[i]!;
      return a.elapsedS + (b.elapsedS - a.elapsedS) * (b.km > a.km ? (km - a.km) / (b.km - a.km) : 0);
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (ev: PointerEvent) => {
      down = { x: ev.clientX, y: ev.clientY };
    };
    const onUp = (ev: PointerEvent) => {
      // A click (not an orbit drag) moves the departure so the trip passes through that point.
      if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return;
      const p = hit(ev);
      if (!p) return;
      const dep = p.h - elapsedAtKm(p.km) / 3600;
      onOffsetRef.current(Math.max(0, Math.min(plan.maxOffset, Math.round(dep))));
    };
    let pending = false;
    const onMove = (ev: PointerEvent) => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        const p = hit(ev);
        if (!p) return setTip(null);
        const row = cps.findIndex((cp) => cp.km >= p.km);
        const lvl = field[Math.max(0, row)]?.[Math.round(p.h)];
        setTip({
          x: p.x,
          y: p.y,
          text: `${distance(p.km, units)} · ${clock(plan.anchorMs + Math.round(p.h) * HOUR, plan.createdMs)} · ${
            lvl === null || lvl === undefined ? 'no forecast' : RISK_LEVELS[lvl]
          }`,
        });
      });
    };
    const onLeave = () => setTip(null);
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);

    /* ---------- size and loop ---------- */
    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(() => {
      resize();
      requestRef.current();
    });
    ro.observe(el);
    resize();

    /*
     * Rendered on demand: a frame is drawn only while something is changing (the intro flight, the
     * trip sliding to a new departure, orbit damping settling, a resize). Idle, it costs nothing.
     */
    let frame = 0;
    let intro = reduce ? 1 : 0;
    const start = camera.position.clone();
    const draw = () => {
      frame = 0;
      let busy = false;
      if (intro < 1) {
        intro = Math.min(1, intro + 0.018);
        const e = 1 - Math.pow(1 - intro, 4);
        camera.position.lerpVectors(start, home, e);
        busy = intro < 1;
      }
      const target = depHours(offsetRef.current);
      if (Math.abs(target - shownDep) > 0.01) {
        shownDep = reduce || Math.abs(target - shownDep) < 0.02 ? target : shownDep + (target - shownDep) * 0.16;
        buildTrip(shownDep);
        busy ||= shownDep !== target;
      }
      // With damping on, update() keeps reporting a change until the orbit has settled.
      if (controls.update()) busy = true;
      renderer.render(scene, camera);
      if (busy) request();
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    requestRef.current = request;
    controls.addEventListener('change', request);
    controls.addEventListener('start', request);
    request();

    return () => {
      cancelAnimationFrame(frame);
      requestRef.current = () => undefined;
      controls.removeEventListener('change', request);
      controls.removeEventListener('start', request);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
      renderer.dispose();
      // Give the GL context back now rather than at garbage collection (browsers cap live contexts).
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [plan, journey, field, relief, hours, scheme, units]);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className="h-full w-full cursor-grab active:cursor-grabbing" />
      <div className="pointer-events-none absolute bottom-2 left-3 font-mono text-[12px] text-ink-3">
        time →
      </div>
      <div className="pointer-events-none absolute right-3 top-1 font-mono text-[12px] text-ink-3">
        Drag to orbit · click to set departure
      </div>
      {tip && (
        <div
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg border border-line bg-raised px-2 py-1 font-mono text-[11px] tnum text-ink shadow-lg"
          style={{ left: tip.x + 12, top: Math.max(0, tip.y - 30) }}
        >
          {tip.text}
        </div>
      )}
    </div>
  );
}

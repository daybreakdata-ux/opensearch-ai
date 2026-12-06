'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ── Logo3D — the Orion logo as a real 3D element (test page only) ───
// Justin's 2026-12-06 request: build the three-bar Orion mark as a
// real 3D element so he can decide whether it replaces the globe on
// the home page — and make it look as good as the AI render (glossy
// cyan bars, beveled edges, soft reflections). The first canvas
// version was flat-shaded and the bars merged into one blob, so this
// is a proper Three.js scene: the exact SVG polygons extruded with
// rounded bevels, a glossy clearcoat material, and a studio
// environment for reflections.
//
// Viewed from the LEFT — the extrusion faces the opposite way from
// the image render (which was viewed from the right). The logo group
// is rotated +30deg around Y (verified with a Python replica of the
// projection: +30deg shows the extrusion on the left side of each
// bar) and sways gently around it (22-38deg) so it stays
// left-facing. Drag to rotate freely; the drag offset eases back to
// the sway when released.
//
// Extrusion is SHALLOW (6 units + 2-unit bevels = 10 total): the
// bars are only 14-15 units apart, so a deep extrusion fills the
// gaps when the logo turns and the three bars merge into one blob
// (Justin's 2026-12-06 "No good"). At 10 the gap stays open across
// the whole sway.

const BARS: [number, number][][] = [
  [[0, 52], [22, 31], [22, 98], [0, 119]],
  [[37, 21], [59, 0], [59, 113], [37, 132]],
  [[73, 35], [93, 52], [93, 91], [73, 108]],
];
const CYAN = 0x22d3ee;
const CX = 46.5;
const CY = 66;
// Extrusion depth + bevels. Total depth = DEPTH + 2*bevelThickness.
const DEPTH = 6;
const BEVEL_THICKNESS = 2;
const BEVEL_SIZE = 1.5;
const BEVEL_SEGMENTS = 3;
const GROUP_SCALE = 0.045;
const BASE_RY = (30 * Math.PI) / 180;
const BASE_RX = (-8 * Math.PI) / 180;
const SWAY_AMP = (8 * Math.PI) / 180;
const SWAY_PERIOD_MS = 6000;

function viewportLogoSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.85, window.innerHeight * 0.65, 600),
  );
}

export default function Logo3D() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef({
    dragging: false,
    lastX: 0,
    lastY: 0,
    dry: 0,
    drx: 0,
  });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let size = viewportLogoSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Renderer: transparent so the Blobs gradient shows through.
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 0, 14);
    camera.lookAt(0, 0, 0);

    // Studio environment for reflections — this is what makes the
    // clearcoat read as glossy instead of flat.
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Lights: a key light from front-right-top and a soft fill from
    // the left, plus low ambient so the shadows stay deep.
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 6, 8);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x88ccff, 0.7);
    fill.position.set(-6, 2, 6);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0xffffff, 0.25));

    // The logo: one extruded, beveled mesh per bar, in a group.
    const group = new THREE.Group();
    const material = new THREE.MeshPhysicalMaterial({
      color: CYAN,
      metalness: 0.1,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.0,
    });
    for (const bar of BARS) {
      const shape = new THREE.Shape();
      bar.forEach(([x, y], i) => {
        // SVG y points down; Three.js y points up, so flip y.
        const px = x - CX;
        const py = CY - y;
        if (i === 0) shape.moveTo(px, py);
        else shape.lineTo(px, py);
      });
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: DEPTH,
        bevelEnabled: true,
        bevelThickness: BEVEL_THICKNESS,
        bevelSize: BEVEL_SIZE,
        bevelSegments: BEVEL_SEGMENTS,
        steps: 1,
      });
      // Centre the extrusion on z=0 so the group rotates cleanly.
      geo.translate(0, 0, -(DEPTH / 2 + BEVEL_THICKNESS));
      const mesh = new THREE.Mesh(geo, material);
      group.add(mesh);
    }
    group.scale.setScalar(GROUP_SCALE);
    scene.add(group);

    const resize = () => {
      size = viewportLogoSize();
      renderer.setSize(size, size);
      camera.aspect = 1;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize);

    let raf = 0;
    const animate = (now: number) => {
      const drag = dragRef.current;
      if (!drag.dragging) {
        drag.dry *= 0.92;
        drag.drx *= 0.92;
        if (Math.abs(drag.dry) < 0.0005) drag.dry = 0;
        if (Math.abs(drag.drx) < 0.0005) drag.drx = 0;
      }
      const sway = SWAY_AMP * Math.sin((now / SWAY_PERIOD_MS) * Math.PI * 2);
      group.rotation.y = BASE_RY + sway + drag.dry;
      group.rotation.x = BASE_RX + drag.drx;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    const canvas = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      dragRef.current.dragging = true;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.dragging) return;
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      drag.dry += dx * 0.005;
      drag.drx += dy * 0.005;
      drag.drx = Math.max(-0.6, Math.min(0.6, drag.drx));
    };
    const onPointerUp = () => {
      dragRef.current.dragging = false;
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      material.dispose();
      scene.environment?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="touch-none select-none" aria-label="Orion logo in 3D" />;
}

'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

// ── Logo3D — the Orion logo as a real 3D element (test page only) ───
// Justin's 2026-12-06 requests, in order:
//  1. Build it as a real 3D element, viewed from the LEFT (the AI
//     render was viewed from the right; the extrusion faces the
//     opposite way here).
//  2. It must look as good as the AI render — glossy cyan bars,
//     beveled edges, soft shadows and dramatic lighting.
//  3. (2026-12-06 18:45 EST) It must ROTATE FULLY, the perspective
//     must be from the LEFT not the right when looking at it head
//     on, and the shadows/lighting from the photo must be there.
//
// So this is a proper Three.js scene: the exact SVG polygons
// extruded with rounded bevels, a glossy clearcoat material, a
// studio environment for reflections, a shadow-casting key light
// with a ground shadow plane, a cyan rim light, and a soft glow
// behind the logo — the photo's look, live.
//
// View: the group starts at -30deg around Y. Justin confirmed the
// earlier +30deg build read as the RIGHT view, so the sign is
// flipped — -30deg is the LEFT view (extrusion on the left side of
// each bar). The logo then slowly turntables a full 360deg, so it
// rotates fully; dragging pauses the spin, rotates it freely, and
// it stays where he leaves it (no snap-back). The spin resumes
// 1.5 s after he lets go.
//
// Extrusion is SHALLOW (6 units + 2-unit bevels = 10 total): the
// bars are only 14-15 units apart, so a deep extrusion fills the
// gaps when the logo turns and the three bars merge into one blob
// (Justin's 2026-12-06 "No good"). At 10 the gap stays open.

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
// Left view: -30deg around Y (the earlier +30deg read as the right
// view, so the sign is flipped).
const BASE_RY = (-30 * Math.PI) / 180;
const BASE_RX = (-8 * Math.PI) / 180;
// Full turntable: one revolution in ~15 s.
const SPIN_SPEED = (Math.PI * 2) / 15;
// Resume the spin this long after the user lets go.
const RESUME_DELAY_MS = 1500;
// The logo is 132 units tall * 0.045 = 5.94, so its bottom edge is
// at y = -2.97. The shadow plane sits just below it.
const GROUND_Y = -3.05;

function viewportLogoSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.85, window.innerHeight * 0.65, 600),
  );
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(34, 211, 238, 0.55)');
  g.addColorStop(0.45, 'rgba(34, 211, 238, 0.18)');
  g.addColorStop(1, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export default function Logo3D() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef({
    dragging: false,
    lastX: 0,
    lastY: 0,
  });
  // Single source of truth for the rotation: the auto-spin and the
  // drag both write the same angles, so a drag persists instead of
  // snapping back.
  const angleRef = useRef({ y: BASE_RY, x: BASE_RX });
  const spinRef = useRef({ resumeAt: 0 });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let size = viewportLogoSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Renderer: transparent so the Blobs gradient shows through,
    // with soft shadows on.
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 0, 14);
    camera.lookAt(0, 0, 0);

    // No studio environment: the RoomEnvironment was the main
    // washout. Even at envMapIntensity 0.5 its bright studio
    // reflections, bounced through the clearcoat, still blew the
    // faces to white on the live page (verified by a browser
    // check 2026-12-06 19:01 EST — bars white, while the cyan
    // "Logo 3D" button and the background glow stayed saturated).
    // The gloss now comes only from the directional lights, so the
    // cyan diffuse holds.

    // Lighting, matched to the photo: a key light from
    // upper-front-right (casts the shadows), a cyan rim light from
    // behind-left for edge definition, a soft fill from the front,
    // and low ambient so the shadows stay deep.
    // Intensities are deliberately LOW: the logo cyan (#22D3EE) is
    // already bright, and a strong white key (3.0) + a strong
    // environment (1.2) blew the faces out to pure white on
    // Justin's phone (2026-12-06 18:55 EST: "looks nothing like
    // the photo"). The total light on the front face must stay
    // near 1.0 or the red channel catches up to green/blue and
    // the cyan clips to white. The photo's bars are SATURATED
    // cyan — bright, but the colour holds.
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(5, 8, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -6;
    key.shadow.camera.right = 6;
    key.shadow.camera.top = 6;
    key.shadow.camera.bottom = -6;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 30;
    key.shadow.bias = -0.0005;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x22d3ee, 1.2);
    rim.position.set(-6, 3, -5);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0x88ccff, 0.3);
    fill.position.set(-4, 0, 8);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0xffffff, 0.12));

    // The logo: one extruded, beveled mesh per bar, in a group.
    const group = new THREE.Group();
    const material = new THREE.MeshPhysicalMaterial({
      color: CYAN,
      metalness: 0.15,
      roughness: 0.15,
      // Cut from 1.0: a full clearcoat over a bright environment
      // was a white specular sheet across the whole face. At 0.5
      // the gloss sits on the bevels/edges, like the photo, and
      // the cyan face shows through.
      clearcoat: 0.5,
      clearcoatRoughness: 0.1,
      // Kept low for the same reason as the lights: a strong
      // environment wash washes the cyan out to white.
      envMapIntensity: 0.0,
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
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.scale.setScalar(GROUP_SCALE);
    scene.add(group);

    // Ground shadow plane: invisible except for the shadows it
    // catches, so the Blobs background shows through.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 20),
      new THREE.ShadowMaterial({ opacity: 0.45 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = GROUND_Y;
    ground.receiveShadow = true;
    scene.add(ground);

    // Soft cyan glow behind the logo, like the photo's halo.
    const glowTex = makeGlowTexture();
    let glow: THREE.Mesh | null = null;
    if (glowTex) {
      glow = new THREE.Mesh(
        new THREE.PlaneGeometry(11, 11),
        new THREE.MeshBasicMaterial({
          map: glowTex,
          transparent: true,
          opacity: 0.35,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glow.position.z = -2.5;
      scene.add(glow);
    }

    const resize = () => {
      size = viewportLogoSize();
      renderer.setSize(size, size);
      camera.aspect = 1;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize);

    let raf = 0;
    let prevNow = 0;
    const animate = (now: number) => {
      const dt = prevNow ? Math.min((now - prevNow) / 1000, 0.05) : 0;
      prevNow = now;
      const drag = dragRef.current;
      const spin = spinRef.current;
      const angle = angleRef.current;
      // Full turntable: spin whenever the user is not dragging and
      // the resume delay after a drag has passed.
      if (!drag.dragging && now >= spin.resumeAt) {
        angle.y += SPIN_SPEED * dt;
      }
      group.rotation.y = angle.y;
      group.rotation.x = angle.x;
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
      const angle = angleRef.current;
      angle.y += dx * 0.008;
      angle.x += dy * 0.005;
      angle.x = Math.max(-0.6, Math.min(0.6, angle.x));
    };
    const onPointerUp = () => {
      dragRef.current.dragging = false;
      spinRef.current.resumeAt = performance.now() + RESUME_DELAY_MS;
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
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      if (glow) {
        glow.geometry.dispose();
        (glow.material as THREE.Material).dispose();
      }
      glowTex?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="touch-none select-none" aria-label="Orion logo in 3D" />;
}

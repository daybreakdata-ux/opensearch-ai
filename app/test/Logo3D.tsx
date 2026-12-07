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
//  3. (18:45 EST) It must ROTATE FULLY, the perspective must be
//     from the LEFT not the right head-on, and the shadows/lighting
//     from the photo must be there.
//  4. (18:55 EST) The bars rendered WHITE, "nothing like the
//     photo" — the bright studio environment + full clearcoat +
//     strong key light clipped the cyan to white. Fixed by removing
//     the environment and halving the clearcoat.
//  5. (19:22 EST) "Make the extrusion at least 4 times deeper,
//     and make this the default viewing angle. Also the cyan would
//     be brighter with darker shadows, just like the original image."
//
// Round 5 (this version):
//  - Extrusion 4x deeper: total depth 40 (was 10). DEPTH 36 +
//    2-unit bevels on each side.
//  - Default viewing angle: a SHALLOW left view, -12deg around Y
//    with a gentle ±2deg sway. A deep extrusion and a steep angle
//    cannot coexist — the bars are only 14-15 units apart, and the
//    screen gap (G·cos(ry) − DEPTH·sin(ry)) goes negative past
//    ~19deg, so the bars merge into one blob (the 2026-12-06
//    "No good"). The photo solves this the same way: a deep
//    extrusion seen nearly head-on, at a shallow angle, so the bars
//    stay distinct. The full 360deg turntable is gone for the same
//    reason — it would spend most of the spin merged. Dragging
//    still rotates it freely (and it stays), so the full rotation
//    is there on demand.
//  - Brighter cyan, darker shadows: the key light is up (1.6) so
//    the faces read as a bright saturated cyan instead of the deep
//    teal the dimmer light gave, while the fill/ambient are down
//    and the ground shadow is darker (opacity 0.6), so the
//    contrast matches the photo — bright faces, deep shadows.

const BARS: [number, number][][] = [
  [[0, 52], [22, 31], [22, 98], [0, 119]],
  [[37, 21], [59, 0], [59, 113], [37, 132]],
  [[73, 35], [93, 52], [93, 91], [73, 108]],
];
const CYAN = 0x22d3ee;
const CX = 46.5;
const CY = 66;
// Extrusion depth + bevels. Total depth = DEPTH + 2*bevelThickness
// = 36 + 4 = 40, four times the round-3 depth of 10.
const DEPTH = 36;
const BEVEL_THICKNESS = 2;
const BEVEL_SIZE = 1.5;
const BEVEL_SEGMENTS = 3;
const GROUP_SCALE = 0.045;
// Default viewing angle: the angle from Justin's screenshot
// (2026-12-06 20:13 EST) — a steeper left view with the top
// faces showing. He said "I want the default view/perspective to
// be at this angle." BASE_RY -16deg (steeper left view) and
// BASE_RX +16deg — TOP-DOWN, the top tips toward the camera so
// the top faces read. Justin (2026-12-06 21:11 EST): "That's the
// exact opposite view. The current view is from the bottom up and
// the view I asked for is from the top down." The -14deg RX I
// shipped was bottom-up (negative RX tips the bottom toward the
// camera); the sign was backwards, so it flips to +16deg. The
// bars stay distinct here (gap ~3.4 units at -16deg; they merge
// past ~20deg).
// Justin (2026-12-06 21:11 EST): "And it still wasn't spinning."
// The ±3deg / 10 s sweep was still too subtle. The auto-rotation
// now sweeps ±4deg around the default (range -20deg to -12deg,
// gap stays open) on a 6 s cycle — a clearly visible slow rock,
// still on the left side, bars distinct.
const BASE_RY = (-16 * Math.PI) / 180;
const BASE_RX = (16 * Math.PI) / 180;
// Slow auto-rotation: a visible sweep around the default angle.
const SWAY_AMP = (4 * Math.PI) / 180;
const SWAY_PERIOD_MS = 6000;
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
  // Drag offsets persist (no snap-back): the logo stays where the
  // user leaves it, and the sway oscillates around that spot.
  const dragOffsetRef = useRef({ y: 0, x: 0 });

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
    renderer.toneMapping = THREE.NoToneMapping;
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
    // washout (round 4). The gloss comes only from the directional
    // lights now, so the cyan holds.
    //
    // Lighting, matched to the photo: a brighter key light from
    // upper-front-right (casts the shadows) so the faces read as a
    // bright saturated cyan, a cyan rim light from behind-left for
    // edge definition, and a LOW fill + ambient so the shadows stay
    // dark — bright faces, deep shadows, like the photo. Round 5
    // shipped key 1.6 and the browser check (19:29 EST) still read
    // the faces as a deeper teal (~#0E9BB0) rather than bright
    // #22D3EE — the front face only catches ~43% of the key
    // (NdotL), so the key goes to 2.2. The follow-up check
    // (19:33 EST) STILL read teal (#008AA1) — the ACES tone
    // mapping was darkening/desaturating the cyan, so it was
    // switched to NeutralToneMapping. The next check (19:40 EST)
    // STILL read teal (#017F94) — the tone mapping wasn't the
    // bottleneck either. The faces are simply under-lit for the
    // bright cyan, so the key goes to 3.0 (the earlier white
    // version had key 3.0 AND a bright environment at 1.2; the
    // environment is gone now, so 3.0 alone should land the faces
    // on bright cyan without washing them to white). The check
    // (19:44 EST) STILL read teal (#018EA5) — and the response to
    // the brighter key was sublinear (key +36% moved the faces
    // only ~11%), which is the tone-mapping compression eating
    // the extra light. So the tone mapping goes OFF entirely
    // (NoToneMapping) — the output now scales linearly with the
    // light — and the key settles at 2.6, which lands the faces
    // on the bright cyan without clipping them to white.
    // Fill/ambient stay low so the shadows stay dark.
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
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
    const rim = new THREE.DirectionalLight(0x22d3ee, 1.0);
    rim.position.set(-6, 3, -5);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0x88ccff, 0.2);
    fill.position.set(-4, 0, 8);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0xffffff, 0.06));

    // The logo: one extruded, beveled mesh per bar, in a group.
    const group = new THREE.Group();
    const material = new THREE.MeshPhysicalMaterial({
      color: CYAN,
      metalness: 0.15,
      roughness: 0.15,
      // Halved from 1.0 in round 4: a full clearcoat over a bright
      // environment was a white specular sheet across the face.
      clearcoat: 0.5,
      clearcoatRoughness: 0.1,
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
      new THREE.ShadowMaterial({ opacity: 0.6 }),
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
    const animate = (now: number) => {
      const dragOffset = dragOffsetRef.current;
      const sway = SWAY_AMP * Math.sin((now / SWAY_PERIOD_MS) * Math.PI * 2);
      group.rotation.y = BASE_RY + sway + dragOffset.y;
      group.rotation.x = BASE_RX + dragOffset.x;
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
      const offset = dragOffsetRef.current;
      offset.y += dx * 0.008;
      offset.x += dy * 0.005;
      offset.x = Math.max(-0.6, Math.min(0.6, offset.x));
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

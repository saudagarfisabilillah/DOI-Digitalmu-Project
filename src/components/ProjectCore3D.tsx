import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { ThemeMode } from '../types/portal';

interface ProjectCore3DProps {
  theme: ThemeMode;
  completionRate?: number;
  variant?: 'auth' | 'banner';
  className?: string;
}

// Module-level reusable scratch objects to eliminate GC pressure in animation loop
const _scratchColor = new THREE.Color();
const _scratchDummy = new THREE.Object3D();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createDialCanvasTexture(isDark: boolean): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;

    // Concentric precision guide rings
    ctx.strokeStyle = isDark ? 'rgba(59, 130, 246, 0.32)' : 'rgba(29, 78, 216, 0.28)';
    ctx.lineWidth = 2;
    [140, 195, 236].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Radial coordinate ticks
    for (let i = 0; i < 48; i++) {
      const angle = (i / 48) * Math.PI * 2;
      const isMajor = i % 6 === 0;
      const r0 = isMajor ? 182 : 190;
      const r1 = 204;
      ctx.strokeStyle = isMajor
        ? 'rgba(245, 158, 11, 0.65)'
        : isDark
        ? 'rgba(148, 163, 184, 0.28)'
        : 'rgba(100, 116, 139, 0.3)';
      ctx.lineWidth = isMajor ? 2.5 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
      ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(3, 7, 18, 0.65)');
    grad.addColorStop(0.55, 'rgba(3, 7, 18, 0.25)');
    grad.addColorStop(1, 'rgba(3, 7, 18, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const ProjectCore3D: React.FC<ProjectCore3DProps> = ({
  theme,
  completionRate = 65,
  variant = 'banner',
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<ThemeMode>(theme);
  const progressRef = useRef<number>(completionRate);
  const [webglFailed, setWebglFailed] = useState(false);

  themeRef.current = theme;
  progressRef.current = completionRate;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 360;
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initialBg = themeRef.current === 'dark' ? 0x090e1a : 0xeef2f7;
    scene.background = new THREE.Color(initialBg);
    scene.fog = new THREE.FogExp2(initialBg, variant === 'auth' ? 0.055 : 0.045);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      variant === 'auth' ? 40 : 38,
      width / Math.max(height, 1),
      0.1,
      100
    );
    camera.position.set(variant === 'auth' ? 2.4 : 2.1, 1.85, variant === 'auth' ? 6.2 : 5.4);
    camera.lookAt(0, 1.15, 0);

    // 3-Point Studio Lighting (Warm Key + Cool Hemisphere Fill + Cobalt Rim)
    const hemiLight = new THREE.HemisphereLight(0x60a5fa, 0x0f172a, 0.9);
    hemiLight.position.set(0, 10, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe0b2, 2.2);
    keyLight.position.set(4.5, 6.5, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 18;
    const frustum = 4.2;
    keyLight.shadow.camera.left = -frustum;
    keyLight.shadow.camera.right = frustum;
    keyLight.shadow.camera.top = frustum;
    keyLight.shadow.camera.bottom = -frustum;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x3b82f6, 1.4);
    rimLight.position.set(-4.5, 3.2, -3.8);
    scene.add(rimLight);

    // Procedural Ground & Contact Shadow
    const disposables: Array<{ dispose: () => void }> = [envTex];
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const floorGeo = new THREE.CircleGeometry(14, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: themeRef.current === 'dark' ? 0x0b1222 : 0xe2e8f0,
      roughness: 0.88,
      metalness: 0.08,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);
    disposables.push(floorGeo, floorMat);

    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(3.4, 3.4);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.015;
    scene.add(shadowPlane);
    disposables.push(shadowTex, shadowGeo, shadowMat);

    const dialTex = createDialCanvasTexture(themeRef.current === 'dark');
    dialTex.anisotropy = maxAniso;
    const dialGeo = new THREE.PlaneGeometry(3.6, 3.6);
    const dialMat = new THREE.MeshBasicMaterial({
      map: dialTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const dialPlane = new THREE.Mesh(dialGeo, dialMat);
    dialPlane.rotation.x = -Math.PI / 2;
    dialPlane.position.y = 0.025;
    scene.add(dialPlane);
    disposables.push(dialTex, dialGeo, dialMat);

    // Composite 8-Part Procedural Assembly ("DOI Digitalmu Kinetic Core")
    const rootAssembly = new THREE.Group();
    rootAssembly.position.set(variant === 'auth' ? -1.1 : 0, 0, 0);
    scene.add(rootAssembly);

    // Materials with calibrated roughness/metalness contrast (>= 0.25 delta between adjacent parts)
    const slateMat = new THREE.MeshStandardMaterial({
      color: 0x162033,
      roughness: 0.78,
      metalness: 0.18,
    });
    const brushedMetalMat = new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      roughness: 0.22,
      metalness: 0.92,
      anisotropy: 0.75,
    });
    const cobaltEmblemMat = new THREE.MeshPhysicalMaterial({
      color: 0x2563eb,
      roughness: 0.24,
      metalness: 0.65,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const amberAccentMat = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.82,
      clearcoat: 0.6,
    });
    const crystalCoreMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.55,
      roughness: 0.12,
      metalness: 0.15,
      clearcoat: 1.0,
    });
    disposables.push(slateMat, brushedMetalMat, cobaltEmblemMat, amberAccentMat, crystalCoreMat);

    // Part 1: Stepped LatheGeometry Plinth (bottom-center flush at y=0)
    const plinthPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.05, 0.0),
      new THREE.Vector2(1.02, 0.09),
      new THREE.Vector2(0.84, 0.12),
      new THREE.Vector2(0.8, 0.2),
      new THREE.Vector2(0.32, 0.24),
      new THREE.Vector2(0.28, 0.3),
      new THREE.Vector2(0.0, 0.3),
    ];
    const plinthGeo = new THREE.LatheGeometry(plinthPoints, 48);
    const plinthMesh = new THREE.Mesh(plinthGeo, slateMat);
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    rootAssembly.add(plinthMesh);
    disposables.push(plinthGeo);

    // Part 2: Brushed Metallic Bezel Collar Ring
    const collarGeo = new THREE.TorusGeometry(0.82, 0.028, 16, 64);
    const collarMesh = new THREE.Mesh(collarGeo, brushedMetalMat);
    collarMesh.rotation.x = Math.PI / 2;
    collarMesh.position.y = 0.21;
    collarMesh.castShadow = true;
    rootAssembly.add(collarMesh);
    disposables.push(collarGeo);

    // Part 3: Vertical Support Pylon & Gimbal Neck
    const pylonGeo = new THREE.CylinderGeometry(0.055, 0.085, 0.36, 24);
    const pylonMesh = new THREE.Mesh(pylonGeo, brushedMetalMat);
    pylonMesh.position.y = 0.45;
    pylonMesh.castShadow = true;
    rootAssembly.add(pylonMesh);
    disposables.push(pylonGeo);

    // Kinetic Suspended Core Group
    const kineticGroup = new THREE.Group();
    kineticGroup.position.set(0, 1.32, 0);
    rootAssembly.add(kineticGroup);

    // Part 4: Beveled ExtrudeGeometry "D" Architectural Emblem
    const dShape = new THREE.Shape();
    dShape.moveTo(-0.34, -0.48);
    dShape.lineTo(0.04, -0.48);
    dShape.absarc(0.04, 0.0, 0.48, -Math.PI / 2, Math.PI / 2, false);
    dShape.lineTo(-0.34, 0.48);
    dShape.closePath();

    const dHole = new THREE.Path();
    dHole.moveTo(-0.16, -0.28);
    dHole.lineTo(0.02, -0.28);
    dHole.absarc(0.02, 0.0, 0.28, -Math.PI / 2, Math.PI / 2, false);
    dHole.lineTo(-0.16, 0.28);
    dHole.closePath();
    dShape.holes.push(dHole);

    const emblemGeo = new THREE.ExtrudeGeometry(dShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 4,
      curveSegments: 32,
    });
    emblemGeo.center();
    const emblemMesh = new THREE.Mesh(emblemGeo, cobaltEmblemMat);
    emblemMesh.castShadow = true;
    kineticGroup.add(emblemMesh);
    disposables.push(emblemGeo);

    // Part 5: Warm Amber Faceted Inner Energy Crystal
    const coreGeo = new THREE.OctahedronGeometry(0.16, 0);
    const coreMesh = new THREE.Mesh(coreGeo, crystalCoreMat);
    coreMesh.position.set(0.04, 0, 0);
    coreMesh.castShadow = true;
    kineticGroup.add(coreMesh);
    disposables.push(coreGeo);

    // Part 6: Primary Cobalt Gyroscopic Ring
    const ring1Geo = new THREE.TorusGeometry(0.76, 0.026, 20, 80);
    const ring1Mesh = new THREE.Mesh(ring1Geo, brushedMetalMat);
    ring1Mesh.rotation.set(0.45, 0.25, 0);
    ring1Mesh.castShadow = true;
    kineticGroup.add(ring1Mesh);
    disposables.push(ring1Geo);

    // Part 7: Secondary Warm Amber Orbital Ring
    const ring2Geo = new THREE.TorusGeometry(0.92, 0.02, 18, 96);
    const ring2Mesh = new THREE.Mesh(ring2Geo, amberAccentMat);
    ring2Mesh.rotation.set(-0.55, 0.4, 0.35);
    ring2Mesh.castShadow = true;
    kineticGroup.add(ring2Mesh);
    disposables.push(ring2Geo);

    // Part 8: TubeGeometry Energy Arc + 3 Orbiting Milestone Satellites
    const arcCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-1.08, -0.15, 0.25),
        new THREE.Vector3(-0.6, 0.68, -0.75),
        new THREE.Vector3(0.55, 0.72, 0.7),
        new THREE.Vector3(1.08, -0.12, -0.25),
        new THREE.Vector3(0.35, -0.78, 0.85),
        new THREE.Vector3(-1.08, -0.15, 0.25),
      ],
      true
    );
    const arcGeo = new THREE.TubeGeometry(arcCurve, 72, 0.012, 10, true);
    const arcMesh = new THREE.Mesh(arcGeo, cobaltEmblemMat);
    kineticGroup.add(arcMesh);
    disposables.push(arcGeo);

    const satGeo = new THREE.IcosahedronGeometry(0.065, 0);
    const satellites: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const sat = new THREE.Mesh(satGeo, i === 1 ? amberAccentMat : cobaltEmblemMat);
      sat.castShadow = true;
      kineticGroup.add(sat);
      satellites.push(sat);
    }
    disposables.push(satGeo);

    // Part 9: InstancedMesh Ambient Coordinate Nodes (48 instances, Cobalt + Warm Amber)
    const nodeCount = 48;
    const nodeGeo = new THREE.OctahedronGeometry(0.032, 0);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.6,
    });
    const instancedNodes = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
    instancedNodes.frustumCulled = false;

    const nodeSeeds: Array<{ angle: number; radius: number; y: number; speed: number; scale: number }> = [];
    for (let i = 0; i < nodeCount; i++) {
      const angle = (i / nodeCount) * Math.PI * 2;
      const radius = 1.65 + ((i * 37) % 100) / 45;
      const y = 0.25 + ((i * 53) % 100) / 48;
      const speed = 0.12 + ((i * 19) % 10) * 0.018;
      const scale = 0.75 + ((i * 23) % 30) / 100;
      nodeSeeds.push({ angle, radius, y, speed, scale });

      _scratchDummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      _scratchDummy.scale.setScalar(scale);
      _scratchDummy.updateMatrix();
      instancedNodes.setMatrixAt(i, _scratchDummy.matrix);

      _scratchColor.setHex(i % 4 === 0 ? 0xf59e0b : 0x3b82f6);
      instancedNodes.setColorAt(i, _scratchColor);
    }
    instancedNodes.instanceMatrix.needsUpdate = true;
    if (instancedNodes.instanceColor) instancedNodes.instanceColor.needsUpdate = true;
    instancedNodes.computeBoundingSphere();
    rootAssembly.add(instancedNodes);
    disposables.push(nodeGeo, nodeMat);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Smooth Pointer & Drag Damping State
    let targetYaw = 0;
    let targetPitch = 0;
    let currentYaw = 0;
    let currentPitch = 0;
    let dragging = false;
    let lastPtrX = 0;
    let lastPtrY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastPtrX = e.clientX;
      lastPtrY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (dragging) {
        const dx = e.clientX - lastPtrX;
        const dy = e.clientY - lastPtrY;
        lastPtrX = e.clientX;
        lastPtrY = e.clientY;
        targetYaw += dx * 0.008;
        targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.005, -0.38, 0.38);
      } else if (rect.width > 0 && rect.height > 0) {
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        targetYaw = nx * 0.25;
        targetPitch = -ny * 0.12;
      }
    };
    const onPointerUp = () => {
      dragging = false;
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    dom.addEventListener('webglcontextlost', handleContextLost);

    // ResizeObserver for clean container fitting
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(container);

    // Frame loop with software WebGL fence pacing
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl.isContextLost()) return;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || gl.isContextLost()) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateScene(dt: number, elapsed: number) {
      // Smooth theme color interpolation
      const targetBgHex = themeRef.current === 'dark' ? 0x090e1a : 0xeef2f7;
      const targetFloorHex = themeRef.current === 'dark' ? 0x0b1222 : 0xe2e8f0;
      _scratchColor.setHex(targetBgHex);
      if (scene.background instanceof THREE.Color) {
        scene.background.lerp(_scratchColor, 1 - Math.exp(-8 * dt));
      }
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(scene.background as THREE.Color);
      }
      _scratchColor.setHex(targetFloorHex);
      floorMat.color.lerp(_scratchColor, 1 - Math.exp(-8 * dt));

      // Exponentially damped pointer/drag orientation
      const dampFactor = 1 - Math.exp(-7 * dt);
      currentYaw += (targetYaw - currentYaw) * dampFactor;
      currentPitch += (targetPitch - currentPitch) * dampFactor;

      const motionScale = prefersReducedMotion ? 0 : 1;
      const energy = 0.55 + (progressRef.current / 100) * 0.75;

      rootAssembly.rotation.y = currentYaw + elapsed * 0.14 * motionScale;
      rootAssembly.rotation.x = currentPitch;

      // Kinetic internal choreography
      kineticGroup.position.y = 1.32 + Math.sin(elapsed * 1.4) * 0.045 * motionScale;
      emblemMesh.rotation.y = Math.sin(elapsed * 0.65) * 0.28 * motionScale;
      coreMesh.rotation.y = elapsed * 0.9 * energy * motionScale;
      coreMesh.rotation.x = elapsed * 0.5 * energy * motionScale;
      crystalCoreMat.emissiveIntensity = 0.35 + (progressRef.current / 100) * 0.5;

      ring1Mesh.rotation.z += dt * 0.55 * energy * motionScale;
      ring1Mesh.rotation.x = 0.45 + Math.sin(elapsed * 0.6) * 0.15 * motionScale;
      ring2Mesh.rotation.y -= dt * 0.72 * energy * motionScale;
      ring2Mesh.rotation.z = 0.35 + Math.cos(elapsed * 0.5) * 0.15 * motionScale;

      for (let i = 0; i < satellites.length; i++) {
        const sat = satellites[i];
        const tCurve = ((elapsed * 0.16 * energy * motionScale + i / 3) % 1 + 1) % 1;
        arcCurve.getPointAt(tCurve, sat.position);
        sat.rotation.y += dt * 1.5 * motionScale;
      }

      if (!prefersReducedMotion) {
        for (let i = 0; i < nodeCount; i++) {
          const seed = nodeSeeds[i];
          const a = seed.angle + elapsed * seed.speed;
          const yBob = seed.y + Math.sin(elapsed * 1.2 + i) * 0.08;
          _scratchDummy.position.set(Math.cos(a) * seed.radius, yBob, Math.sin(a) * seed.radius);
          _scratchDummy.rotation.set(elapsed * 0.5, a, 0);
          _scratchDummy.scale.setScalar(seed.scale);
          _scratchDummy.updateMatrix();
          instancedNodes.setMatrixAt(i, _scratchDummy.matrix);
        }
        instancedNodes.instanceMatrix.needsUpdate = true;
      }
    }

    function tick() {
      if (disposed || renderer.getContext().isContextLost()) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      updateScene(dt, elapsed);
      renderer.render(scene, camera);

      if (prefersReducedMotion) {
        return; // Single initial studio frame when reduced motion is preferred
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('webglcontextlost', handleContextLost);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, [variant]);

  if (webglFailed) {
    return (
      <div
        className={`w-full h-full flex items-center justify-center bg-[#090E1A] text-slate-400 text-xs ${className}`}
      >
        DOI Digitalmu Studio
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className={`w-full h-full select-none cursor-grab active:cursor-grabbing ${className}`}
      aria-label="Interactive 3D DOI Digitalmu Sculpture"
    />
  );
};

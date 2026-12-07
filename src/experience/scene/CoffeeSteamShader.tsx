import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useLabStore } from '../../stores/useLabStore'
import { QUALITY_CONFIGS } from '../assets/AssetManifest'
import { interactionController } from '../interactions/interactionController'

const STEAM_WORLD_POS = new THREE.Vector3(0.34, 0.922, 0.18)
const MAX_VISIBLE_DIST_M = 4.6

/**
 * Build a single 6-triangle (3 crossed planes at 0°/60°/120°) merged BufferGeometry
 * with per-plane phase attribute `aPhase` so volumetric coffee steam renders in
 * 1 lightweight WebGL draw call with zero hard edge seams from any 360° angle.
 */
function buildCrossedSteamGeometry(width = 0.098, height = 0.195): THREE.BufferGeometry {
  const angles = [0, Math.PI / 3, (2 * Math.PI) / 3]
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const phases: number[] = []
  const indices: number[] = []

  const hw = width * 0.5
  const hh = height * 0.5

  angles.forEach((ang, idx) => {
    const c = Math.cos(ang)
    const s = Math.sin(ang)
    const nx = -s
    const nz = c
    const phase = idx * 2.0943951 // 120° phase offset per wisp layer
    const base = idx * 4

    const corners: Array<[number, number, number, number]> = [
      [-hw, -hh, 0, 0],
      [hw, -hh, 1, 0],
      [hw, hh, 1, 1],
      [-hw, hh, 0, 1],
    ]

    for (const [lx, ly, u, v] of corners) {
      positions.push(lx * c, ly, lx * s)
      normals.push(nx, 0, nz)
      uvs.push(u, v)
      phases.push(phase)
    }

    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  })

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geom.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1))
  geom.setIndex(indices)
  geom.computeBoundingSphere()
  return geom
}

/**
 * Part 4: Realistic Multi-Layer Coffee Steam Shader with Frustum & Visibility Culling
 * -----------------------------------------------------------------------------------
 * - 1 draw call (6 triangles across 3 crossed planes at 0°/60°/120°) anchored cleanly
 *   above `Coffee_Surface` (`[0.34, 0.922, 0.18]`).
 * - View-angle Fresnel edge fade completely hides grazing planes so zero hard edges
 *   ever appear during 360° room exploration.
 * - Lighting-aware tint (warm ivory under Twilight, cool soft mist under Daylight).
 * - Automatically pauses & hides (0 draw calls, 0 idle frames) when the mug is outside
 *   the camera frustum, >4.6m away, on Studio Display focus, Low quality, Reduced Motion,
 *   Accessible Mode, Terminal Boot, or when the browser tab is hidden.
 */
export function CoffeeSteamShader() {
  const { camera, invalidate } = useThree()
  const meshRef = useRef<THREE.Mesh>(null)
  const ndcScratchRef = useRef(new THREE.Vector3())
  const stateRef = useRef({ enabled: true, visible: false, inFrustum: false, distanceM: 0 })

  const steamEnabled = useLabStore((s) => s.steamEnabled)
  const quality = useLabStore((s) => s.quality)
  const lightingPreset = useLabStore((s) => s.lightingPreset)
  const reducedMotion = useLabStore((s) => s.reducedMotion)
  const accessibleMode = useLabStore((s) => s.accessibleMode)
  const activeDevice = useLabStore((s) => s.activeDevice)
  const experiencePhase = useLabStore((s) => s.experiencePhase)

  const geometry = useMemo(() => buildCrossedSteamGeometry(), [])

  const shaderMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uTint: { value: new THREE.Color('#f4ede3') },
          uOpacityScale: { value: 1.0 },
        },
        vertexShader: `
          attribute float aPhase;
          varying vec2 vUv;
          varying float vPhase;
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;

          void main() {
            vUv = uv;
            vPhase = aPhase;
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vViewDir = normalize(cameraPosition - worldPos.xyz);
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uTint;
          uniform float uOpacityScale;
          varying vec2 vUv;
          varying float vPhase;
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;

          // Lightweight smooth 2D hash noise for organic curling vapor
          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          void main() {
            // Smoothly vanish grazing planes so crossed ribbons never reveal sharp seams
            float facing = abs(dot(normalize(vWorldNormal), normalize(vViewDir)));
            float angleSoft = smoothstep(0.14, 0.56, facing);

            float y = vUv.y;
            float x = vUv.x - 0.5;
            float t = uTime * 0.62;

            // Gentle curling ribbon trajectories expanding gradually as steam rises
            float curl1 = sin(y * 6.2 - t * 2.1 + vPhase) * (0.075 + y * 0.11);
            float curl2 = cos(y * 10.5 - t * 2.9 + vPhase * 1.7) * (0.045 + y * 0.07);

            float width1 = 0.14 + y * 0.21;
            float width2 = 0.10 + y * 0.17;
            float wisp1 = exp(-pow((x - curl1) / width1, 2.0));
            float wisp2 = exp(-pow((x + curl2 * 0.85) / width2, 2.0)) * 0.72;

            // Rising soft vapor density modulation (2-octave lightweight value noise)
            float n1 = vnoise(vec2(x * 4.5 + vPhase, y * 4.2 - t * 1.45));
            float n2 = vnoise(vec2(x * 8.2 - vPhase * 0.6, y * 7.8 - t * 2.25));
            float vapor = mix(0.55, 1.15, n1 * 0.65 + n2 * 0.35);

            // Soft horizontal edge clamp + warm origin lift + delicate top dissipation
            float edgeX = 1.0 - smoothstep(0.32, 0.50, abs(x));
            float liftFade = smoothstep(0.0, 0.18, y);
            float topFade = 1.0 - smoothstep(0.48, 0.98, y);

            float density = (wisp1 + wisp2) * vapor * edgeX * liftFade * topFade * angleSoft;
            float alpha = clamp(density * 0.185 * uOpacityScale, 0.0, 0.21);

            if (alpha < 0.003) discard;
            gl_FragColor = vec4(uTint, alpha);
          }
        `,
      }),
    [],
  )

  useEffect(() => {
    shaderMat.uniforms.uTint.value.set(lightingPreset === 'twilight' ? '#f5eee4' : '#f4f8fc')
    shaderMat.uniforms.uOpacityScale.value = lightingPreset === 'twilight' ? 1.0 : 0.78
    invalidate()
  }, [lightingPreset, shaderMat, invalidate])

  useEffect(() => {
    interactionController.getSteamState = () => ({ ...stateRef.current })
    return () => {
      geometry.dispose()
      shaderMat.dispose()
    }
  }, [geometry, shaderMat])

  const baseAllowed =
    steamEnabled &&
    QUALITY_CONFIGS[quality].steamAllowed &&
    !reducedMotion &&
    !accessibleMode &&
    activeDevice !== 'studioDisplay' &&
    (experiencePhase === 'ROOM_EXPLORATION' ||
      experiencePhase === 'DEVICE_INTERACTION' ||
      experiencePhase === 'ENTRANCE_TRANSITION')

  // Resume smoothly if the user returns to the browser tab while looking at the mug
  useEffect(() => {
    const onVis = () => {
      if (!document.hidden && baseAllowed) invalidate()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [baseAllowed, invalidate])

  useFrame((_, delta) => {
    const mesh = meshRef.current
    if (!mesh) return

    if (!baseAllowed || (typeof document !== 'undefined' && document.hidden)) {
      mesh.visible = false
      stateRef.current = { enabled: steamEnabled, visible: false, inFrustum: false, distanceM: 0 }
      return
    }

    const dist = camera.position.distanceTo(STEAM_WORLD_POS)
    const ndc = ndcScratchRef.current.copy(STEAM_WORLD_POS).project(camera)
    const inFrustum =
      dist < MAX_VISIBLE_DIST_M &&
      ndc.z >= -1.0 &&
      ndc.z <= 1.0 &&
      Math.abs(ndc.x) <= 1.15 &&
      Math.abs(ndc.y) <= 1.15

    mesh.visible = inFrustum
    stateRef.current = {
      enabled: steamEnabled,
      visible: inFrustum,
      inFrustum,
      distanceM: Number(dist.toFixed(2)),
    }

    if (!inFrustum) return

    shaderMat.uniforms.uTime.value += Math.min(delta, 0.05)
    invalidate()
  })

  return (
    <mesh
      ref={meshRef}
      name="Coffee_Steam_Shader"
      position={[STEAM_WORLD_POS.x, STEAM_WORLD_POS.y, STEAM_WORLD_POS.z]}
      geometry={geometry}
      material={shaderMat}
      visible={false}
      frustumCulled={false}
      renderOrder={4}
    />
  )
}

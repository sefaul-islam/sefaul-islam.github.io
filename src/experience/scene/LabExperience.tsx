import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { useLabStore } from '../../stores/useLabStore'
import {
  LAB_LIGHTING,
  LAB_MODULES,
  P0_MODULES,
  QUALITY_CONFIGS,
  SUPPLEMENTARY_MODULES,
  getQueryFlag,
  type ModuleSpec,
  type ServerLedState,
} from '../assets/AssetManifest'
import {
  ensureLoadersInitialized,
  loadKtx2TextureWithFallback,
  loadModularGlb,
} from '../assets/Ktx2Manager'
import { sharedMaterialRegistry } from '../assets/MaterialRegistry'
import { CoffeeSteamShader } from './CoffeeSteamShader'
import { InteractionBounds } from '../interactions/InteractionBounds'
import { PORTFOLIO_PHOTOS } from '../../content/portfolioContent'
import { resolveAssetUrl } from '../../utils/assetUrl'

const LED_PALETTES: Record<
  ServerLedState,
  { greenColor: string; greenIntensity: number; amberColor: string; amberIntensity: number; pulseHz: number }
> = {
  healthy: { greenColor: '#2ee68a', greenIntensity: 2.4, amberColor: '#f59e0b', amberIntensity: 0.9, pulseHz: 0.55 },
  processing: { greenColor: '#38bdf8', greenIntensity: 3.4, amberColor: '#fbbf24', amberIntensity: 2.6, pulseHz: 3.2 },
  warning: { greenColor: '#f59e0b', greenIntensity: 1.4, amberColor: '#ff7a18', amberIntensity: 3.8, pulseHz: 2.1 },
  unavailable: { greenColor: '#ef4444', greenIntensity: 2.8, amberColor: '#7f1d1d', amberIntensity: 1.6, pulseHz: 1.1 },
}

const FAN_RAD_PER_SEC: Record<ServerLedState, number> = {
  healthy: 8.5,
  processing: 18.0,
  warning: 14.0,
  unavailable: 0.0,
}

const HORIZ_MESHES = new Set(LAB_LIGHTING.uv1AtlasBindings.room_horiz.meshes)
const WALL_MESHES = new Set([
  ...LAB_LIGHTING.uv1AtlasBindings.room_walls.meshes,
  'Wall_North',
  'Wall_East',
  'Wall_South_Left',
  'Wall_South_Right',
  'Wall_South_Header',
  'Wall_West_Sill',
  'Wall_West_Header',
  'Wall_West_SouthPier',
  'Wall_West_NorthPier',
])

const PLANT_VISIBLE_VIEWS = new Set(['overview', 'entrance', 'entranceArrived', 'workstation', 'front', 'window'])

function createPhotoPlaceholderTexture(index: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 384
  const ctx = canvas.getContext('2d')!
  const palettes = [
    ['#181c24', '#262e3d', '#d9b589', 'PLACEHOLDER // 01', 'PERSONAL ARCHIVE SLOT'],
    ['#1b1918', '#2f2924', '#cbb08a', 'PLACEHOLDER // 02', 'AWAITING OWNER PHOTOGRAPH'],
    ['#151c20', '#23313a', '#9fc5de', 'PLACEHOLDER // 03', 'THE OBSIDIAN LAB MEMORIES'],
  ]
  const [bg0, bg1, acc, title, sub] = palettes[index % palettes.length]
  const grad = ctx.createLinearGradient(0, 0, 512, 384)
  grad.addColorStop(0, bg0)
  grad.addColorStop(1, bg1)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 384)

  ctx.strokeStyle = acc
  ctx.lineWidth = 2
  ctx.strokeRect(24, 24, 464, 336)

  ctx.strokeStyle = 'rgba(255,255,255,0.22)'
  ctx.beginPath()
  ctx.arc(256, 168, 44, 0, Math.PI * 2)
  ctx.stroke()

  ctx.fillStyle = acc
  ctx.font = '600 20px monospace'
  ctx.textAlign = 'center'
  ctx.fillText(title, 256, 260)
  ctx.fillStyle = 'rgba(235,240,245,0.72)'
  ctx.font = '400 14px sans-serif'
  ctx.fillText(sub, 256, 292)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.flipY = false
  tex.needsUpdate = true
  return tex
}

function triggerClip(action: THREE.AnimationAction | undefined, active: boolean, reducedMotion: boolean) {
  if (!action) return
  const dur = action.getClip().duration
  action.clampWhenFinished = true
  action.setLoop(THREE.LoopOnce, 1)
  if (reducedMotion) {
    action.play()
    action.paused = true
    action.time = active ? dur : 0
    action.getMixer().update(0)
    return
  }
  action.paused = false
  if (active) {
    action.timeScale = 1
    if (action.time >= dur - 1e-4) action.time = dur
    action.play()
  } else {
    action.timeScale = -1
    if (action.time <= 1e-4) {
      action.time = 0
      action.paused = true
    } else {
      action.play()
    }
  }
}

export function LabExperience() {
  const { gl, scene, camera, invalidate } = useThree()
  const rootRef = useRef<THREE.Group>(null)
  const shadersCompiledRef = useRef(false)

  const [loadedModules, setLoadedModules] = useState<Partial<Record<ModuleSpec['id'], GLTF>>>({})
  const [sceneRevision, setSceneRevision] = useState(0)
  const [presetRevision, setPresetRevision] = useState(0)

  const quality = useLabStore((s) => s.quality)
  const lightingMode = useLabStore((s) => s.lightingMode)
  const lightingPreset = useLabStore((s) => s.lightingPreset)
  const cameraView = useLabStore((s) => s.cameraView)
  const retryCounter = useLabStore((s) => s.retryCounter)
  const doorOpen = useLabStore((s) => s.doorOpen)
  const macbookOpen = useLabStore((s) => s.macbookOpen)
  const screenAwake = useLabStore((s) => s.screenAwake)
  const rackDoorOpen = useLabStore((s) => s.rackDoorOpen)
  const serverLedState = useLabStore((s) => s.serverLedState)
  const fansRunning = useLabStore((s) => s.fansRunning)
  const activeBook = useLabStore((s) => s.activeBook)
  const photoSlideIndex = useLabStore((s) => s.photoSlideIndex)
  const chairSwivelTarget = useLabStore((s) => s.chairSwivelTarget)
  const steamEnabled = useLabStore((s) => s.steamEnabled)
  const reducedMotion = useLabStore((s) => s.reducedMotion)

  const setModuleState = useLabStore((s) => s.setModuleState)
  const markP0Loaded = useLabStore((s) => s.markP0Loaded)
  const markAllModulesLoaded = useLabStore((s) => s.markAllModulesLoaded)
  const setDedupStats = useLabStore((s) => s.setDedupStats)
  const updatePerf = useLabStore((s) => s.updatePerf)

  const mixersRef = useRef<Map<string, THREE.AnimationMixer>>(new Map())
  const actionsRef = useRef<Record<string, THREE.AnimationAction>>({})
  const fanRotorsRef = useRef<THREE.Object3D[]>([])
  const chairSeatRef = useRef<THREE.Object3D | null>(null)
  const plantLeavesRef = useRef<THREE.Object3D | null>(null)
  const ledMatsRef = useRef<{ green: THREE.MeshStandardMaterial | null; amber: THREE.MeshStandardMaterial | null }>({
    green: null,
    amber: null,
  })
  const screenMatsRef = useRef<{ macbook: THREE.MeshStandardMaterial | null; studio: THREE.MeshStandardMaterial | null }>({
    macbook: null,
    studio: null,
  })
  const photoMatRef = useRef<THREE.MeshStandardMaterial | null>(null)
  const exteriorMatsRef = useRef<{ sky: THREE.MeshStandardMaterial | null; tower: THREE.MeshStandardMaterial | null }>({
    sky: null,
    tower: null,
  })
  const archLedMatsRef = useRef<{ strong: THREE.MeshStandardMaterial | null; soft: THREE.MeshStandardMaterial | null }>({
    strong: null,
    soft: null,
  })
  const bakedMeshesRef = useRef<{ horiz: THREE.Mesh[]; walls: THREE.Mesh[] }>({ horiz: [], walls: [] })
  const aoMapsRef = useRef<{ horiz: THREE.Texture | null; walls: THREE.Texture | null }>({ horiz: null, walls: null })
  const presetMapsRef = useRef<{
    preset: string | null
    hLM: THREE.Texture | null
    wLM: THREE.Texture | null
    skyT: THREE.Texture | null
    twrT: THREE.Texture | null
  }>({ preset: null, hLM: null, wLM: null, skyT: null, twrT: null })
  const activePresetMapsRef = useRef<THREE.Texture[]>([])
  const photoTexturesRef = useRef<THREE.Texture[]>([])
  const acquiredOwnersRef = useRef<Set<string>>(new Set())
  const loadedIdsRef = useRef<Set<string>>(new Set())
  const elapsedRef = useRef(0)

  // 1. Progressive Asset Loader: P0 (workstation + architecture + exterior) first, then P1/P2 seamlessly!
  useEffect(() => {
    let cancelled = false
    const { capabilities } = ensureLoadersInitialized(gl)
    updatePerf({
      decoderInitMs: capabilities.decoderInitMs,
      ktx2Active: capabilities.ktx2Supported,
    })

    const failInject = getQueryFlag('failModule')
    const skipDedup = getQueryFlag('dedup') === '0'

    const loadOne = async (mod: ModuleSpec) => {
      // Skip if already loaded cleanly in this mounted instance
      if (loadedIdsRef.current.has(mod.id)) return
      setModuleState(mod.id, { status: 'loading' })

      try {
        // Test hook: fail first attempt for simulated asset-error/retry verification when `?failModule=<id>`
        if (failInject === mod.id && retryCounter === 0) {
          throw new Error(`Simulated asset load failure for ${mod.id}`)
        }
        const { gltf, usedFallback, loadMs } = await loadModularGlb(
          gl,
          mod.url,
          mod.fallbackUrl,
          retryCounter > 0,
        )
        if (cancelled) return

        if (!skipDedup) {
          const stats = sharedMaterialRegistry.acquire(mod.id, gltf.scene)
          acquiredOwnersRef.current.add(mod.id)
          setDedupStats(stats)
        }

        // Bind embedded GLB animations for this module
        if (gltf.animations && gltf.animations.length > 0 && !mixersRef.current.has(mod.id)) {
          const mx = new THREE.AnimationMixer(gltf.scene)
          mixersRef.current.set(mod.id, mx)
          for (const clip of gltf.animations) {
            const act = mx.clipAction(clip)
            act.clampWhenFinished = true
            act.setLoop(THREE.LoopOnce, 1)
            actionsRef.current[clip.name] = act
          }
        }

        loadedIdsRef.current.add(mod.id)
        setModuleState(mod.id, { status: 'loaded', usedFallback, loadMs })
        setLoadedModules((prev) => ({ ...prev, [mod.id]: gltf }))
        setSceneRevision((r) => r + 1)
        invalidate()
      } catch (err) {
        if (cancelled) return
        setModuleState(mod.id, {
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    const runProgressive = async () => {
      // Stage 1: Critical P0 modules (workstation + architecture + exterior) in parallel
      await Promise.all(P0_MODULES.map((m) => loadOne(m)))
      if (cancelled) return
      const stAfterP0 = useLabStore.getState().moduleStates
      if (P0_MODULES.every((m) => stAfterP0[m.id]?.status === 'loaded')) {
        markP0Loaded()
      }

      // Stage 2: Supplementary P1/P2 laboratory modules progressively right behind P0
      await Promise.all(SUPPLEMENTARY_MODULES.map((m) => loadOne(m)))
      if (cancelled) return
      const stAll = useLabStore.getState().moduleStates
      if (LAB_MODULES.every((m) => stAll[m.id]?.status === 'loaded')) {
        markAllModulesLoaded()
      }
    }

    runProgressive()
    return () => {
      cancelled = true
    }
  }, [gl, retryCounter, setModuleState, markP0Loaded, markAllModulesLoaded, setDedupStats, updatePerf, invalidate])

  // 2. Load shared static UV1 AO KTX2 maps (+ WebP fallback) & placeholder photo textures once
  useEffect(() => {
    let cancelled = false
    const horizBind = LAB_LIGHTING.uv1AtlasBindings.room_horiz as { aoMap: string; aoMapFallback?: string }
    const wallsBind = LAB_LIGHTING.uv1AtlasBindings.room_walls as { aoMap: string; aoMapFallback?: string }

    photoTexturesRef.current = [0, 1, 2].map((i) => createPhotoPlaceholderTexture(i))

    // Load any genuine owner-supplied photographs configured in content/photographs/photos.json
    const photoLoader = new THREE.TextureLoader()
    for (const slide of PORTFOLIO_PHOTOS.slides) {
      if (!slide.imageUrl) continue
      const idx = slide.index
      photoLoader.load(resolveAssetUrl(slide.imageUrl), (loadedTex) => {
        if (cancelled) {
          loadedTex.dispose()
          return
        }
        loadedTex.colorSpace = THREE.SRGBColorSpace
        loadedTex.flipY = false
        loadedTex.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy())
        loadedTex.needsUpdate = true
        const prev = photoTexturesRef.current[idx]
        photoTexturesRef.current[idx] = loadedTex
        prev?.dispose()
        setSceneRevision((r) => r + 1)
        invalidate()
      })
    }

    Promise.all([
      loadKtx2TextureWithFallback(gl, horizBind.aoMap, horizBind.aoMapFallback ?? horizBind.aoMap, {
        colorSpace: THREE.NoColorSpace,
        uvChannel: 1,
        flipY: false,
      }),
      loadKtx2TextureWithFallback(gl, wallsBind.aoMap, wallsBind.aoMapFallback ?? wallsBind.aoMap, {
        colorSpace: THREE.NoColorSpace,
        uvChannel: 1,
        flipY: false,
      }),
    ]).then(([hRes, wRes]) => {
      if (cancelled) {
        hRes.texture.dispose()
        wRes.texture.dispose()
        return
      }
      aoMapsRef.current = { horiz: hRes.texture, walls: wRes.texture }
      setSceneRevision((r) => r + 1)
      invalidate()
    })

    return () => {
      cancelled = true
      aoMapsRef.current.horiz?.dispose()
      aoMapsRef.current.walls?.dispose()
      activePresetMapsRef.current.forEach((t) => t.dispose())
      photoTexturesRef.current.forEach((t) => t.dispose())
      for (const mx of mixersRef.current.values()) mx.stopAllAction()
      mixersRef.current.clear()
      for (const owner of acquiredOwnersRef.current) {
        sharedMaterialRegistry.release(owner)
      }
      acquiredOwnersRef.current.clear()
    }
  }, [gl, invalidate])

  // 3A. Fetch active Twilight/Daylight KTX2 lightmaps & exterior skies ONCE per lightingPreset change (0 redundant fetches!)
  useEffect(() => {
    let cancelled = false
    const pCfg = LAB_LIGHTING.presets[lightingPreset]
    const prevMaps = activePresetMapsRef.current
    const lmCfg = pCfg.lightmaps as {
      room_horiz: string
      room_horizFallback?: string
      room_walls: string
      room_wallsFallback?: string
    }
    const extCfg = pCfg.exterior as {
      skyTexture: string
      skyTextureFallback?: string
      skyEmissiveIntensity: number
      towerTexture: string
      towerTextureFallback?: string
      towerEmissiveIntensity: number
    }

    Promise.all([
      loadKtx2TextureWithFallback(gl, lmCfg.room_horiz, lmCfg.room_horizFallback ?? lmCfg.room_horiz, {
        colorSpace: THREE.SRGBColorSpace,
        uvChannel: 1,
        flipY: false,
      }),
      loadKtx2TextureWithFallback(gl, lmCfg.room_walls, lmCfg.room_wallsFallback ?? lmCfg.room_walls, {
        colorSpace: THREE.SRGBColorSpace,
        uvChannel: 1,
        flipY: false,
      }),
      loadKtx2TextureWithFallback(gl, extCfg.skyTexture, extCfg.skyTextureFallback ?? extCfg.skyTexture, {
        colorSpace: THREE.SRGBColorSpace,
        flipY: false,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
      }),
      loadKtx2TextureWithFallback(gl, extCfg.towerTexture, extCfg.towerTextureFallback ?? extCfg.towerTexture, {
        colorSpace: THREE.SRGBColorSpace,
        flipY: false,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
      }),
    ]).then(([hLM, wLM, skyT, twrT]) => {
      if (cancelled) {
        ;[hLM.texture, wLM.texture, skyT.texture, twrT.texture].forEach((t) => t.dispose())
        return
      }
      presetMapsRef.current = {
        preset: lightingPreset,
        hLM: hLM.texture,
        wLM: wLM.texture,
        skyT: skyT.texture,
        twrT: twrT.texture,
      }
      activePresetMapsRef.current = [hLM.texture, wLM.texture, skyT.texture, twrT.texture]
      // Dispose previous lighting preset textures cleanly AFTER new textures are cached so active VRAM never accumulates!
      prevMaps.forEach((t) => t.dispose())
      setPresetRevision((r) => r + 1)
      invalidate()
    })

    return () => {
      cancelled = true
    }
  }, [lightingPreset, gl, invalidate])

  // 3B. Synchronously index procedural handles, configure PBR materials/shadows/anisotropy & bind cached KTX2 maps
  useEffect(() => {
    const group = rootRef.current
    if (!group) return

    const qCfg = QUALITY_CONFIGS[quality]
    const maxAniso = Math.min(qCfg.anisotropy, gl.capabilities.getMaxAnisotropy())
    const useShadows = qCfg.shadows && lightingMode === 'lightmap_hybrid'
    const pCfg = LAB_LIGHTING.presets[lightingPreset]
    const extCfg = pCfg.exterior as {
      skyEmissiveIntensity: number
      towerEmissiveIntensity: number
    }

    const rotors: THREE.Object3D[] = []
    const horiz: THREE.Mesh[] = []
    const walls: THREE.Mesh[] = []
    ledMatsRef.current = { green: null, amber: null }
    screenMatsRef.current = { macbook: null, studio: null }
    photoMatRef.current = null
    exteriorMatsRef.current = { sky: null, tower: null }
    archLedMatsRef.current = { strong: null, soft: null }

    group.traverse((obj) => {
      if (obj.name.startsWith('ServerRack_FanRotor_')) rotors.push(obj)
      if (obj.name === 'Chair_Seat') chairSeatRef.current = obj
      if (obj.name === 'Plant_Leaves') plantLeavesRef.current = obj
      if (!(obj instanceof THREE.Mesh)) return
      if (obj.name.startsWith('Hitbox_') || obj.name === 'Coffee_Steam_Shader') return

      obj.frustumCulled = true
      if (obj.name === 'Temp_Floor' || obj.name === 'Temp_BackWall') {
        obj.visible = false
        return
      }
      if (HORIZ_MESHES.has(obj.name)) horiz.push(obj)
      if (WALL_MESHES.has(obj.name)) walls.push(obj)

      const isExt = obj.name.startsWith('Exterior_')
      const isGlass =
        obj.name.includes('Glass') ||
        (obj.material instanceof THREE.MeshStandardMaterial && obj.material.name.includes('Glass'))
      const isScreen = obj.name.endsWith('_Screen')
      const isStaticShell = HORIZ_MESHES.has(obj.name) || WALL_MESHES.has(obj.name)

      obj.castShadow = useShadows && !isExt && !isGlass && !isScreen && !isStaticShell
      obj.receiveShadow = useShadows && !isExt && !isGlass && !isScreen

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue
        if (mat.name === 'Mat_Infra_StatusLED_Green') ledMatsRef.current.green = mat
        else if (mat.name === 'Mat_Infra_StatusLED_Amber') ledMatsRef.current.amber = mat
        else if (mat.name === 'Mat_Screen_MacBook') screenMatsRef.current.macbook = mat
        else if (mat.name === 'Mat_Screen_StudioDisplay') screenMatsRef.current.studio = mat
        else if (mat.name === 'Mat_Personal_PhotoFrameScreen') photoMatRef.current = mat
        else if (mat.name === 'Mat_Exterior_TwilightSky') exteriorMatsRef.current.sky = mat
        else if (mat.name === 'Mat_Exterior_TowerFacade') exteriorMatsRef.current.tower = mat
        else if (mat.name === 'Mat_Arch_WarmLED') archLedMatsRef.current.strong = mat
        else if (mat.name === 'Mat_Arch_WarmLEDSoft') archLedMatsRef.current.soft = mat

        for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.emissiveMap]) {
          if (t && t.anisotropy !== maxAniso) {
            t.anisotropy = maxAniso
            t.needsUpdate = true
          }
        }
        if (mat.name === 'Mat_Plant_Leaf') {
          mat.side = THREE.DoubleSide
          mat.alphaTest = 0.45
          mat.transparent = false
          mat.depthWrite = true
          mat.roughness = 0.46
          mat.envMapIntensity = qCfg.envIntensity * 0.65
        } else if (mat.name.includes('WindowGlass') || mat.name.includes('Gallery_Glass')) {
          mat.transparent = true
          mat.opacity = 0.14
          mat.depthWrite = false
          mat.roughness = 0.08
          mat.envMapIntensity = 0.42
        } else if (mat.name.includes('SmokedGlass')) {
          mat.transparent = true
          mat.opacity = 0.4
          mat.depthWrite = false
          mat.roughness = 0.08
          mat.envMapIntensity = 0.52
        } else if (mat.name === 'Mat_Screen_Glass') {
          mat.roughness = 0.1
          mat.envMapIntensity = 0.14
          mat.needsUpdate = true
        } else if (mat.name === 'Mat_Screen_MacBook' || mat.name === 'Mat_Screen_StudioDisplay') {
          mat.color.set('#05070b')
          mat.metalness = 0.0
          mat.roughness = 0.15
          mat.envMapIntensity = 0.015
          if (mat instanceof THREE.MeshPhysicalMaterial) {
            mat.clearcoat = 0.0
          }
          mat.needsUpdate = true
        } else if (mat.name === 'Mat_Walnut' || mat.name === 'Mat_Walnut_Edge' || mat.name === 'Mat_Arch_Walnut') {
          mat.envMapIntensity = qCfg.envIntensity * 0.24
        } else if (mat.name.includes('CharcoalPlaster') || mat.name.includes('Ceiling') || mat.name.includes('AreaRug')) {
          mat.envMapIntensity = qCfg.envIntensity * 0.2
        } else if (mat.name.includes('DarkWoodFloor')) {
          mat.envMapIntensity = qCfg.envIntensity * 0.34
        } else if (isExt) {
          mat.envMapIntensity = 0.0
        } else {
          mat.envMapIntensity = qCfg.envIntensity * 0.72
        }
      }
    })

    fanRotorsRef.current = rotors
    bakedMeshesRef.current = { horiz, walls }

    // Synchronously bind cached AO + active preset KTX2 lightmaps & exterior maps
    const cached = presetMapsRef.current
    const bindAtlas = (meshes: THREE.Mesh[], lm: THREE.Texture | null, ao: THREE.Texture | null) => {
      for (const m of meshes) {
        if (!m.geometry.getAttribute('uv1')) continue
        const mats = Array.isArray(m.material) ? m.material : [m.material]
        for (const mat of mats) {
          if (!(mat instanceof THREE.MeshStandardMaterial)) continue
          mat.aoMap = lightingMode === 'basic' ? null : ao
          mat.aoMapIntensity = lightingMode === 'basic' ? 0 : pCfg.aoMapIntensity
          mat.lightMap = lightingMode === 'lightmap_hybrid' ? lm : null
          mat.lightMapIntensity = lightingMode === 'lightmap_hybrid' ? pCfg.lightMapIntensity : 0
          mat.needsUpdate = true
        }
      }
    }
    bindAtlas(horiz, cached.hLM, aoMapsRef.current.horiz)
    bindAtlas(walls, cached.wLM, aoMapsRef.current.walls)

    const extSky = exteriorMatsRef.current.sky
    if (extSky && cached.skyT) {
      if (extSky.map && extSky.map !== cached.skyT && !activePresetMapsRef.current.includes(extSky.map)) {
        extSky.map.dispose()
      }
      extSky.map = cached.skyT
      extSky.emissiveMap = cached.skyT
      extSky.emissive = new THREE.Color('#ffffff')
      extSky.emissiveIntensity = extCfg.skyEmissiveIntensity
      extSky.needsUpdate = true
    }
    const extTwr = exteriorMatsRef.current.tower
    if (extTwr && cached.twrT) {
      if (extTwr.map && extTwr.map !== cached.twrT && !activePresetMapsRef.current.includes(extTwr.map)) {
        extTwr.map.dispose()
      }
      extTwr.map = cached.twrT
      extTwr.emissiveMap = cached.twrT
      extTwr.emissive = new THREE.Color('#ffffff')
      extTwr.emissiveIntensity = extCfg.towerEmissiveIntensity
      extTwr.needsUpdate = true
    }

    if (archLedMatsRef.current.strong) {
      archLedMatsRef.current.strong.emissiveIntensity = pCfg.architecturalEmissive.Mat_Arch_WarmLED
    }
    if (archLedMatsRef.current.soft) {
      archLedMatsRef.current.soft.emissiveIntensity = pCfg.architecturalEmissive.Mat_Arch_WarmLEDSoft
    }

    // Pre-compile WebGL shaders once on hardware GPUs after all modules & initial preset maps bind
    // (skip eager whole-scene compile on CPU software rasterizers to avoid multi-second boot stalls).
    const gpuStr = useLabStore.getState().perf.gpuRenderer
    const isSoftwareGpu = /(swiftshader|llvmpipe|software|basic render driver|mesa offscreen)/i.test(gpuStr)
    if (!shadersCompiledRef.current && !isSoftwareGpu && useLabStore.getState().allModulesLoaded && cached.hLM && cached.wLM) {
      shadersCompiledRef.current = true
      try {
        gl.compile(scene, camera)
      } catch {
        // Ignore non-fatal compile prewarm errors
      }
    }

    invalidate()
  }, [sceneRevision, presetRevision, quality, lightingMode, lightingPreset, gl, scene, camera, invalidate])

  // 4. Sync all 8 embedded GLB NLA clips to Zustand state
  useEffect(() => {
    triggerClip(actionsRef.current.EntranceDoor_Open, doorOpen, reducedMotion)
    invalidate()
  }, [doorOpen, reducedMotion, sceneRevision, invalidate])

  useEffect(() => {
    triggerClip(actionsRef.current.MacBookLid_Close, !macbookOpen, reducedMotion)
    invalidate()
  }, [macbookOpen, reducedMotion, sceneRevision, invalidate])

  useEffect(() => {
    triggerClip(actionsRef.current.ServerRackDoor_Open, rackDoorOpen, reducedMotion)
    invalidate()
  }, [rackDoorOpen, reducedMotion, sceneRevision, invalidate])

  useEffect(() => {
    for (let i = 1; i <= 5; i++) {
      triggerClip(actionsRef.current[`BookFeatured_0${i}_Pull`], activeBook === i, reducedMotion)
    }
    invalidate()
  }, [activeBook, reducedMotion, sceneRevision, invalidate])

  // 5. Sync neutral PhotoFrame placeholder slide
  useEffect(() => {
    const pMat = photoMatRef.current
    const tex = photoTexturesRef.current[photoSlideIndex]
    if (pMat && tex) {
      pMat.map = tex
      pMat.emissiveMap = tex
      pMat.emissive = new THREE.Color('#ffffff')
      pMat.emissiveIntensity = 0.55
      pMat.needsUpdate = true
      invalidate()
    }
  }, [photoSlideIndex, sceneRevision, invalidate])

  useEffect(() => {
    invalidate()
  }, [serverLedState, fansRunning, screenAwake, chairSwivelTarget, steamEnabled, cameraView, invalidate])

  // 6. Unified demand-friendly runtime animation & procedural loop (0 idle GPU wakeups!)
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05)
    elapsedRef.current += dt
    let needsNextFrame = false

    for (const mx of mixersRef.current.values()) {
      mx.update(dt)
    }
    for (const act of Object.values(actionsRef.current)) {
      if (!act.paused && act.isRunning()) {
        const dur = act.getClip().duration
        if ((act.timeScale > 0 && act.time < dur - 1e-4) || (act.timeScale < 0 && act.time > 1e-4)) {
          needsNextFrame = true
        } else {
          act.paused = true
        }
      }
    }

    // Server LEDs (pulse only while visible/active & not reducedMotion)
    const st = useLabStore.getState()
    const pal = LED_PALETTES[st.serverLedState]
    const rackFocused = st.cameraView === 'infrastructure' || st.cameraView === 'serverRackDetail'
    const ledActiveMotion = !st.reducedMotion && (st.fansRunning || rackFocused)
    const pulse = ledActiveMotion ? 0.65 + 0.35 * Math.sin(elapsedRef.current * Math.PI * 2 * pal.pulseHz) : 1.0
    if (ledMatsRef.current.green) {
      ledMatsRef.current.green.emissive.set(pal.greenColor)
      ledMatsRef.current.green.emissiveIntensity = pal.greenIntensity * pulse
    }
    if (ledMatsRef.current.amber) {
      const pulse2 = ledActiveMotion ? 0.55 + 0.45 * Math.cos(elapsedRef.current * Math.PI * 2 * pal.pulseHz * 1.3) : 1.0
      ledMatsRef.current.amber.emissive.set(pal.amberColor)
      ledMatsRef.current.amber.emissiveIntensity = pal.amberIntensity * pulse2
    }
    if (ledActiveMotion) needsNextFrame = true

    // Individual Fan Rotors (Three.js Y = Blender Z)
    const fanSpeed = st.fansRunning && !st.reducedMotion ? FAN_RAD_PER_SEC[st.serverLedState] : 0
    if (fanSpeed > 0 && fanRotorsRef.current.length > 0) {
      for (const r of fanRotorsRef.current) r.rotation.y += fanSpeed * dt
      needsNextFrame = true
    }

    // Chair Spring Swivel
    if (chairSeatRef.current) {
      const targetRad = THREE.MathUtils.degToRad(st.chairSwivelTarget)
      const diff = targetRad - chairSeatRef.current.rotation.y
      if (Math.abs(diff) > 0.002) {
        chairSeatRef.current.rotation.y = st.reducedMotion
          ? targetRad
          : chairSeatRef.current.rotation.y + diff * Math.min(1, dt * 8.0)
        needsNextFrame = true
      } else if (chairSeatRef.current.rotation.y !== targetRad) {
        chairSeatRef.current.rotation.y = targetRad
      }
    }

    // Screen Sleep / Wake Emissive Fade
    const targetMbEm = st.macbookOpen && st.screenAwake ? 0.94 : 0.04
    const targetSdEm = st.screenAwake ? 0.94 : 0.06
    const stepEm = (mat: THREE.MeshStandardMaterial | null, tgt: number) => {
      if (!mat) return
      const d = tgt - mat.emissiveIntensity
      if (Math.abs(d) > 0.01) {
        mat.emissiveIntensity = st.reducedMotion ? tgt : mat.emissiveIntensity + d * Math.min(1, dt * 7.5)
        needsNextFrame = true
      } else {
        mat.emissiveIntensity = tgt
      }
    }
    stepEm(screenMatsRef.current.macbook, targetMbEm)
    stepEm(screenMatsRef.current.studio, targetSdEm)

    // Organic Monstera Sway (paused when offscreen, Low quality, idle, or reducedMotion)
    const allowSway =
      QUALITY_CONFIGS[st.quality].ambientSwayAllowed &&
      !st.reducedMotion &&
      st.fansRunning &&
      PLANT_VISIBLE_VIEWS.has(st.cameraView)
    if (plantLeavesRef.current) {
      if (allowSway) {
        plantLeavesRef.current.rotation.z = Math.sin(elapsedRef.current * 1.35) * THREE.MathUtils.degToRad(0.75)
        needsNextFrame = true
      } else if (Math.abs(plantLeavesRef.current.rotation.z) > 0.0005) {
        plantLeavesRef.current.rotation.z = 0
      }
    }

    if (needsNextFrame) invalidate()
  })

  return (
    <group ref={rootRef} name="ObsidianLab_PersistentScene">
      {LAB_MODULES.map((mod) => {
        const gltf = loadedModules[mod.id]
        if (!gltf) return null
        return <primitive key={mod.id} object={gltf.scene} />
      })}
      <CoffeeSteamShader />
      <InteractionBounds />
    </group>
  )
}

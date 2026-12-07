import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useThree } from '@react-three/fiber'
import { Environment } from '@react-three/drei'
import { useLabStore } from '../../stores/useLabStore'
import { LAB_LIGHTING, QUALITY_CONFIGS } from '../assets/AssetManifest'
import { resolveAssetUrl } from '../../utils/assetUrl'

/**
 * Production Mode 3 Hybrid Lighting Rig (Twilight & Daylight Presets)
 * -------------------------------------------------------------------
 * Pairs Cycles GPU-baked KTX2 UV1 indirect lightmaps and short-range static AO
 * with a 1K studio PMREM HDRI and at most ONE dynamic shadow-casting directional
 * key light (2048px High, 1024px Medium, disabled Low).
 */
export function LightingSystem() {
  const quality = useLabStore((s) => s.quality)
  const lightingMode = useLabStore((s) => s.lightingMode)
  const lightingPreset = useLabStore((s) => s.lightingPreset)
  const { gl, invalidate } = useThree()
  const keyLightRef = useRef<THREE.DirectionalLight>(null)

  const qCfg = QUALITY_CONFIGS[quality]
  const pCfg = LAB_LIGHTING.presets[lightingPreset]
  const castKeyShadow = qCfg.shadows && lightingMode === 'lightmap_hybrid'
  const isHybrid = lightingMode === 'lightmap_hybrid'
  const rt = pCfg.realtimeLights
  const envRotY = (pCfg.hdri.rotationYDeg * Math.PI) / 180

  useEffect(() => {
    const light = keyLightRef.current
    if (light) {
      light.shadow.mapSize.set(qCfg.shadowMapSize, qCfg.shadowMapSize)
      if (light.shadow.map) {
        light.shadow.map.dispose()
        light.shadow.map = null
      }
      light.shadow.needsUpdate = true
    }
    gl.toneMappingExposure = pCfg.toneMappingExposure
    invalidate()
  }, [quality, lightingMode, lightingPreset, pCfg.toneMappingExposure, qCfg.shadowMapSize, gl, invalidate])

  return (
    <>
      <color attach="background" args={[pCfg.backgroundHex]} />
      <Environment
        files={resolveAssetUrl(pCfg.hdri.file)}
        environmentIntensity={qCfg.envIntensity * pCfg.hdri.intensityMultiplier}
        environmentRotation={[0, envRotY, 0]}
      />
      <hemisphereLight
        args={[
          rt.hemisphere.sky,
          rt.hemisphere.ground,
          isHybrid ? rt.hemisphere.intensity : rt.hemisphere.intensity * 1.65,
        ]}
      />
      <directionalLight
        ref={keyLightRef}
        position={rt.keyDirectional.position as [number, number, number]}
        intensity={isHybrid ? rt.keyDirectional.intensity : rt.keyDirectional.intensity * 0.9}
        color={rt.keyDirectional.color}
        castShadow={castKeyShadow}
        shadow-mapSize-width={qCfg.shadowMapSize}
        shadow-mapSize-height={qCfg.shadowMapSize}
        shadow-camera-near={0.35}
        shadow-camera-far={9.5}
        shadow-camera-left={-3.2}
        shadow-camera-right={3.4}
        shadow-camera-top={3.2}
        shadow-camera-bottom={-2.8}
        shadow-bias={-0.0004}
        shadow-normalBias={0.018}
      />
      <directionalLight
        position={rt.windowDirectional.position as [number, number, number]}
        intensity={rt.windowDirectional.intensity}
        color={rt.windowDirectional.color}
      />
      <pointLight
        position={rt.warmFeaturePoint.position as [number, number, number]}
        intensity={isHybrid ? rt.warmFeaturePoint.intensity : rt.warmFeaturePoint.intensity * 2.1}
        distance={rt.warmFeaturePoint.distance}
        decay={2}
        color={rt.warmFeaturePoint.color}
      />
      <pointLight
        position={rt.rackAccentPoint.position as [number, number, number]}
        intensity={rt.rackAccentPoint.intensity}
        distance={rt.rackAccentPoint.distance}
        decay={2}
        color={rt.rackAccentPoint.color}
      />
    </>
  )
}

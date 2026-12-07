import * as THREE from 'three'

/**
 * Reference-Counted Production Material & Texture Registry (Phase 5)
 * ------------------------------------------------------------------
 * - Deduplicates identical immutable textures and safe static materials across
 *   all 8 independently loaded modular GLBs.
 * - Promotes the highest-resolution canonical texture for shared semantic keys
 *   (`walnut_albedo`, `walnut_normal`, `walnut_rough`, `plaster_normal`,
 *   `plaster_matte_rough`, `micro_stipple_normal`) so secondary modules carrying
 *   compact 64px KTX2 stand-ins automatically bind to P0 `workstation.glb`'s
 *   full-resolution GPU textures regardless of module load order!
 * - Tracks explicit per-owner reference counts (`acquire(ownerId, root)` /
 *   `release(ownerId)`) so disposing one module NEVER destroys a material or
 *   texture still referenced by another loaded module.
 * - Strictly isolates mutable interactive & independently lightmapped materials.
 */

export const SHAREABLE_STATIC_MATERIALS = new Set([
  'Mat_Arch_Walnut',
  'Mat_Arch_MatteBlackMetal',
  'Mat_Arch_BrushedSteel',
  'Mat_Books_Pages',
  'Mat_Props_ObsidianCeramic',
])

export const PROTECTED_INDEPENDENT_MATERIALS = new Set([
  'Mat_Screen_MacBook',
  'Mat_Screen_StudioDisplay',
  'Mat_Infra_StatusLED_Green',
  'Mat_Infra_StatusLED_Amber',
  'Mat_Infra_ServerFrontAtlas',
  'Mat_Personal_PhotoFrameScreen',
  'Mat_Research_BoardDisplay',
  'Mat_Research_TabletDisplay',
  'Mat_Exterior_TwilightSky',
  'Mat_Exterior_TowerFacade',
  'Mat_Arch_DarkWoodFloor',
  'Mat_Arch_Ceiling',
  'Mat_Arch_CharcoalPlaster',
  'Mat_Arch_AreaRug',
  'Mat_Arch_AcousticFelt',
  'Mat_Arch_WarmLED',
  'Mat_Arch_WarmLEDSoft',
])

const SHARED_SEMANTIC_KEYS = [
  'walnut_albedo',
  'walnut_normal',
  'walnut_rough',
  'micro_stipple_normal',
  'plaster_normal',
  'plaster_matte_rough',
] as const

type TextureSlot = 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap'

export interface DedupStats {
  activeOwners: number
  canonicalMaterials: number
  canonicalTextures: number
  materialsReplaced: number
  texturesDisposed: number
  savedEstMB: number
  sharedMaterialNames: string[]
  sharedTextureKeys: string[]
}

function texturePixelArea(tex: THREE.Texture | null | undefined): number {
  if (!tex) return 0
  const img = tex.image as { width?: number; height?: number } | undefined
  if (img && img.width && img.height) return img.width * img.height
  const mips = (tex as THREE.CompressedTexture).mipmaps
  if (mips && mips.length > 0 && mips[0].width && mips[0].height) {
    return mips[0].width * mips[0].height
  }
  return 0
}

export function estimateSingleTextureBytes(tex: THREE.Texture | null | undefined): number {
  if (!tex) return 0
  const comp = tex as THREE.CompressedTexture
  if (comp.isCompressedTexture && Array.isArray(comp.mipmaps) && comp.mipmaps.length > 0) {
    return comp.mipmaps.reduce((acc, m) => acc + (m.data?.byteLength ?? 0), 0)
  }
  const img = tex.image as { width?: number; height?: number } | undefined
  if (img && img.width && img.height) {
    return Math.round(img.width * img.height * 4 * 1.3333)
  }
  return 0
}

function getSemanticKey(tex: THREE.Texture): string | null {
  const lower = (tex.name || '').trim().toLowerCase()
  if (!lower) return null
  const match = SHARED_SEMANTIC_KEYS.find((k) => lower.includes(k))
  return match ?? null
}

function materialResolutionScore(mat: THREE.MeshStandardMaterial): number {
  return (
    texturePixelArea(mat.map) +
    texturePixelArea(mat.normalMap) +
    texturePixelArea(mat.roughnessMap)
  )
}

interface TextureEntry {
  key: string
  texture: THREE.Texture
  owners: Set<string>
  boundTargets: Array<{ mat: THREE.MeshStandardMaterial; slot: TextureSlot }>
}

interface MaterialEntry {
  name: string
  material: THREE.MeshStandardMaterial
  owners: Set<string>
}

export class MaterialRegistry {
  private canonicalMaterials = new Map<string, MaterialEntry>()
  private canonicalTextures = new Map<string, TextureEntry>()
  private ownerRecords = new Map<string, { matNames: Set<string>; texKeys: Set<string> }>()
  private materialsReplaced = 0
  private texturesDisposed = 0
  private savedBytes = 0

  public acquire(ownerId: string, root: THREE.Object3D): DedupStats {
    let ownerRec = this.ownerRecords.get(ownerId)
    if (!ownerRec) {
      ownerRec = { matNames: new Set(), texKeys: new Set() }
      this.ownerRecords.set(ownerId, ownerRec)
    }

    const disposableTextures = new Set<THREE.Texture>()
    const activeTextures = new Set<THREE.Texture>()

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      const isArr = Array.isArray(obj.material)
      const mats = isArr ? obj.material : [obj.material]
      let changed = false

      const nextMats = mats.map((rawMat: THREE.Material) => {
        if (!(rawMat instanceof THREE.MeshStandardMaterial)) return rawMat
        const mName = rawMat.name || ''

        // 1. Deduplicate shareable immutable static materials (never touch mutable/lightmapped mats!)
        if (
          SHAREABLE_STATIC_MATERIALS.has(mName) &&
          !PROTECTED_INDEPENDENT_MATERIALS.has(mName) &&
          !mName.startsWith('Mat_Achievement_Art_')
        ) {
          ownerRec!.matNames.add(mName)
          const entry = this.canonicalMaterials.get(mName)
          if (entry && entry.material !== rawMat) {
            // If incoming module carries higher-resolution maps (e.g., P0 arrived later), upgrade canonical slots!
            if (materialResolutionScore(rawMat) > materialResolutionScore(entry.material)) {
              const slots: TextureSlot[] = ['map', 'normalMap', 'roughnessMap', 'metalnessMap']
              for (const s of slots) {
                if (texturePixelArea(rawMat[s]) > texturePixelArea(entry.material[s])) {
                  if (entry.material[s]) disposableTextures.add(entry.material[s]!)
                  entry.material[s] = rawMat[s]
                }
              }
              entry.material.needsUpdate = true
            } else {
              for (const t of [rawMat.map, rawMat.normalMap, rawMat.roughnessMap, rawMat.metalnessMap]) {
                if (t) disposableTextures.add(t)
              }
            }
            entry.owners.add(ownerId)
            this.materialsReplaced += 1
            changed = true
            return entry.material
          } else if (!entry) {
            this.canonicalMaterials.set(mName, {
              name: mName,
              material: rawMat,
              owners: new Set([ownerId]),
            })
          }
        }

        // 2. Deduplicate & upgrade shared read-only PBR sub-textures across ALL materials (even independent ones!)
        const slots: TextureSlot[] = ['map', 'normalMap', 'roughnessMap', 'metalnessMap']
        for (const slot of slots) {
          const tex = rawMat[slot]
          if (!tex) continue
          const semKey = getSemanticKey(tex)
          if (!semKey) {
            activeTextures.add(tex)
            continue
          }
          ownerRec!.texKeys.add(semKey)
          const existing = this.canonicalTextures.get(semKey)
          if (!existing) {
            this.canonicalTextures.set(semKey, {
              key: semKey,
              texture: tex,
              owners: new Set([ownerId]),
              boundTargets: [{ mat: rawMat, slot }],
            })
            activeTextures.add(tex)
          } else {
            existing.owners.add(ownerId)
            const inArea = texturePixelArea(tex)
            const curArea = texturePixelArea(existing.texture)
            if (inArea > curArea && existing.texture !== tex) {
              // Promote higher-res canonical texture (e.g. P0 workstation 1024px replacing 64px stand-in!)
              disposableTextures.add(existing.texture)
              existing.texture = tex
              for (const target of existing.boundTargets) {
                target.mat[target.slot] = tex
                target.mat.needsUpdate = true
              }
              existing.boundTargets.push({ mat: rawMat, slot })
              activeTextures.add(tex)
            } else if (existing.texture !== tex) {
              // Bind to canonical high-res texture & schedule duplicate/stand-in for disposal
              rawMat[slot] = existing.texture
              rawMat.needsUpdate = true
              disposableTextures.add(tex)
              existing.boundTargets.push({ mat: rawMat, slot })
              activeTextures.add(existing.texture)
            } else {
              activeTextures.add(existing.texture)
            }
          }
        }
        return rawMat
      })

      if (changed) {
        obj.material = isArr ? nextMats : nextMats[0]
      }
    })

    // Also keep every canonical texture marked active so we never dispose a promoted/live map
    for (const te of this.canonicalTextures.values()) activeTextures.add(te.texture)

    const disposedUuids = new Set<string>()
    for (const tex of disposableTextures) {
      if (activeTextures.has(tex)) continue
      const uid = tex.source?.uuid ?? tex.uuid
      if (disposedUuids.has(uid)) continue
      disposedUuids.add(uid)
      this.savedBytes += estimateSingleTextureBytes(tex)
      this.texturesDisposed += 1
      tex.dispose()
    }

    return this.getStats()
  }

  /**
   * Release one module's reference counts safely. Only disposes canonical materials
   * or textures once ZERO loaded modules still reference them.
   */
  public release(ownerId: string): DedupStats {
    const rec = this.ownerRecords.get(ownerId)
    if (!rec) return this.getStats()

    for (const mName of rec.matNames) {
      const me = this.canonicalMaterials.get(mName)
      if (!me) continue
      me.owners.delete(ownerId)
      if (me.owners.size === 0) {
        me.material.dispose()
        this.canonicalMaterials.delete(mName)
      }
    }

    for (const tKey of rec.texKeys) {
      const te = this.canonicalTextures.get(tKey)
      if (!te) continue
      te.owners.delete(ownerId)
      if (te.owners.size === 0) {
        te.texture.dispose()
        this.canonicalTextures.delete(tKey)
      }
    }

    this.ownerRecords.delete(ownerId)
    return this.getStats()
  }

  public getStats(): DedupStats {
    return {
      activeOwners: this.ownerRecords.size,
      canonicalMaterials: this.canonicalMaterials.size,
      canonicalTextures: this.canonicalTextures.size,
      materialsReplaced: this.materialsReplaced,
      texturesDisposed: this.texturesDisposed,
      savedEstMB: Number((this.savedBytes / (1024 * 1024)).toFixed(2)),
      sharedMaterialNames: [...this.canonicalMaterials.keys()],
      sharedTextureKeys: [...this.canonicalTextures.keys()],
    }
  }
}

export const sharedMaterialRegistry = new MaterialRegistry()

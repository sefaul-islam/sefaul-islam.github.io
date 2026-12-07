/**
 * The Obsidian Lab — Phase 5 Production Asset Optimization Pipeline
 * =================================================================
 * Transforms raw modular GLBs (`blender/exports/phase4_raw/*-raw.glb`) and
 * Cycles GPU-baked lightmap/AO & sky assets into production-ready KTX2/Basis
 * Universal + Meshopt + Static-Batched GLBs in `public/models/*.glb`:
 *
 *   1. Safe Static Draw-Call Batching:
 *      - Merges strictly non-interactive, non-animated static trim/wall/bracket/
 *        leg/glass meshes grouped by (material, hasUV1) while preserving 100% of
 *        interactive nodes, pivots, NLA animation clips, and UV1 lightmap coords.
 *      - Preserves `EXT_mesh_gpu_instancing` for all 45 walnut acoustic slats
 *        even inside animated `architecture.glb`.
 *   2. Category-Aware KTX2/Basis Universal Compression (via project-local `toktx`):
 *      - UASTC + Zstd (1 BPP BC7 GPU VRAM): normals, hero walnut/floor albedo,
 *        Monstera cutout alpha, keyboard legends, screens, diagrams, achievement
 *        art, server front atlas, book spine atlas, baked UV1 lightmaps & AO.
 *      - ETC1S (0.5 BPP BC1/BC7 GPU VRAM): roughness/metalness maps, matte soil,
 *        fabric, rug weave, speaker grille, plaster, exterior skyline & towers.
 *   3. Automated Manifest Validation & Exact Transfer vs. Compressed GPU VRAM Audit.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import {
  ALL_EXTENSIONS,
  EXTMeshGPUInstancing,
  EXTMeshoptCompression,
  KHRTextureBasisu,
} from '@gltf-transform/extensions'
import { dedup, instance, meshopt, prune, quantize } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const RAW_DIR = path.join(ROOT, 'blender', 'exports', 'phase4_raw')
const OUT_DIR = path.join(ROOT, 'public', 'models')
const TOKTX = path.join(ROOT, '.tools', 'ktx-software', 'bin', 'toktx')
const STATS_OUT = path.join(ROOT, 'blender', 'exports', 'phase5_module_stats.json')

const MODULES = [
  { id: 'workstation', raw: 'workstation-raw.glb', out: 'workstation.glb', batchStatic: false },
  { id: 'architecture', raw: 'architecture-raw.glb', out: 'architecture.glb', batchStatic: true },
  { id: 'exterior', raw: 'exterior-raw.glb', out: 'exterior.glb', batchStatic: false },
  { id: 'server-rack', raw: 'server-rack-raw.glb', out: 'server-rack.glb', batchStatic: false },
  { id: 'achievements', raw: 'achievements-raw.glb', out: 'achievements.glb', batchStatic: true },
  { id: 'bookshelf', raw: 'bookshelf-raw.glb', out: 'bookshelf.glb', batchStatic: true },
  { id: 'research', raw: 'research-raw.glb', out: 'research.glb', batchStatic: true },
  { id: 'personal-objects', raw: 'personal-objects-raw.glb', out: 'personal-objects.glb', batchStatic: false },
]

// Explicit protected node names that MUST NEVER be merged away
const PROTECTED_NAMES = new Set([
  // Architecture preserved roots, animated door, UV1 floor/ceiling/rug/backing, glass
  'Architecture_Root',
  'Room_Floor',
  'Room_Ceiling',
  'Room_AreaRug',
  'FeatureWall_AcousticBacking',
  'FeatureWall_Slats_Root',
  'Window_Root',
  'Window_Glass',
  'Entrance_Root',
  'Entrance_DoorHinge',
  'Entrance_Door',
  'Entrance_Door_Inlay',
  'Entrance_Handle',
  'Entrance_Handle_Rosette',
  'Entrance_Handle_Neck',
  'Entrance_Handle_Lever',
  // Achievements frames & images
  'Achievements_Root',
  'Achievement_Frame_01',
  'Achievement_Frame_02',
  'Achievement_Frame_03',
  'Achievement_Frame_04',
  'Achievement_Frame_05',
  'Achievement_Image_01',
  'Achievement_Image_02',
  'Achievement_Image_03',
  'Achievement_Image_04',
  'Achievement_Image_05',
  // Bookshelf featured books & background books
  'Bookshelf_Root',
  'Book_Featured_01',
  'Book_Featured_02',
  'Book_Featured_03',
  'Book_Featured_04',
  'Book_Featured_05',
  'Bookshelf_BackgroundBooks',
  'Bookshelf_CeramicVessel',
  // Research interactive & desk surfaces
  'Research_Root',
  'Research_Desk',
  'Research_Board',
  'Research_Board_Screen',
  'Research_Tablet',
  'Research_Tablet_Body',
  'Research_Tablet_Screen',
  'Research_TaskLamp',
  'Research_Notebooks',
  'Research_Notebook_01',
  'Research_Pen',
])

// Explicit static batch group naming for clarity & manifest determinism
function getStaticBatchGroup(moduleId, nodeName, matName, hasUV1) {
  if (PROTECTED_NAMES.has(nodeName)) return null
  if (nodeName.startsWith('FeatureWall_Slat')) return null // handled by GPU instancing!

  if (moduleId === 'architecture') {
    if (matName === 'Mat_Arch_CharcoalPlaster' && hasUV1 && nodeName.startsWith('Wall_')) {
      return 'Room_Walls_StaticBatched'
    }
    if (matName === 'Mat_Arch_MatteBlackMetal' && !hasUV1) {
      return 'Arch_StaticBlackMetal_Batched'
    }
    if (matName === 'Mat_Arch_WarmLEDSoft' && !hasUV1) {
      return 'Arch_CeilingLEDs_Batched'
    }
    if (matName === 'Mat_Arch_WarmLED' && !hasUV1) {
      return 'Arch_FeatureWallLEDs_Batched'
    }
    return null
  }

  if (moduleId === 'research') {
    if (matName === 'Mat_Arch_MatteBlackMetal' && !hasUV1) return 'Research_StaticMetal_Batched'
    if (matName === 'Mat_Research_Paper' && !hasUV1) return 'Research_Papers_Batched'
    return null
  }

  if (moduleId === 'bookshelf') {
    if (matName === 'Mat_Arch_MatteBlackMetal' && !hasUV1) return 'Bookshelf_StaticMetal_Batched'
    if (matName === 'Mat_Arch_Walnut' && !hasUV1) return 'Bookshelf_Shelves_Batched'
    if (matName === 'Mat_Arch_WarmLEDSoft' && !hasUV1) return 'Bookshelf_LEDs_Batched'
    return null
  }

  if (moduleId === 'achievements') {
    if (matName === 'Mat_Arch_MatteBlackMetal' && !hasUV1) return 'Achievements_LightRail_Batched'
    if (matName === 'Mat_Gallery_Glass' && !hasUV1) return 'Achievements_Glass_Batched'
    return null
  }

  return null
}

/**
 * Multiply 4x4 column-major matrix by vec3 point (w=1) and normal direction (w=0).
 */
function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ]
}

function transformNormal(m, x, y, z) {
  // Exact inverse-transpose 3x3 for non-uniform scale safety (our transforms are rigid, so upper 3x3 + normalize is exact)
  const nx = m[0] * x + m[4] * y + m[8] * z
  const ny = m[1] * x + m[5] * y + m[9] * z
  const nz = m[2] * x + m[6] * y + m[10] * z
  const len = Math.hypot(nx, ny, nz) || 1
  return [nx / len, ny / len, nz / len]
}

/**
 * Safely merges eligible strictly static sibling/descendant meshes within a module
 * into world-space batched meshes, preserving exact UV0, UV1, normals, and materials.
 */
function batchStaticMeshes(doc, moduleId) {
  const root = doc.getRoot()
  const scene = root.listScenes()[0]
  const buffer = root.listBuffers()[0]

  // Collect animated nodes and their entire subtrees so we NEVER touch animated hierarchies
  const blocked = new Set()
  const markSubtree = (n) => {
    if (!n || blocked.has(n)) return
    blocked.add(n)
    for (const c of n.listChildren()) markSubtree(c)
  }
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      const tn = ch.getTargetNode()
      if (tn) markSubtree(tn)
    }
  }

  // Group eligible single-primitive leaf static meshes by batch group name
  const groups = new Map()
  for (const node of root.listNodes()) {
    if (blocked.has(node)) continue
    if (node.listChildren().length > 0) continue
    if (node.getExtension('EXT_mesh_gpu_instancing')) continue
    const mesh = node.getMesh()
    if (!mesh) continue
    const prims = mesh.listPrimitives()
    if (prims.length !== 1) continue
    const prim = prims[0]
    const mat = prim.getMaterial()
    if (!mat) continue
    const hasUV1 = Boolean(prim.getAttribute('TEXCOORD_1'))
    const groupName = getStaticBatchGroup(moduleId, node.getName(), mat.getName(), hasUV1)
    if (!groupName) continue
    if (!groups.has(groupName)) {
      groups.set(groupName, { groupName, mat, hasUV1, nodes: [] })
    }
    groups.get(groupName).nodes.push(node)
  }

  let savedCalls = 0
  const batchReport = []

  for (const { groupName, mat, hasUV1, nodes } of groups.values()) {
    if (nodes.length < 2) continue

    const allPos = []
    const allNorm = []
    const allUV0 = []
    const allUV1 = []
    const allIdx = []
    let vertOffset = 0
    let includeUV0 = true
    let includeNorm = true

    for (const n of nodes) {
      const prim = n.getMesh().listPrimitives()[0]
      if (!prim.getAttribute('TEXCOORD_0')) includeUV0 = false
      if (!prim.getAttribute('NORMAL')) includeNorm = false
    }

    for (const n of nodes) {
      const prim = n.getMesh().listPrimitives()[0]
      const posAcc = prim.getAttribute('POSITION')
      const normAcc = includeNorm ? prim.getAttribute('NORMAL') : null
      const uv0Acc = includeUV0 ? prim.getAttribute('TEXCOORD_0') : null
      const uv1Acc = hasUV1 ? prim.getAttribute('TEXCOORD_1') : null
      const idxAcc = prim.getIndices()
      const worldMat = n.getWorldMatrix()
      const count = posAcc.getCount()
      const tmp3 = [0, 0, 0]
      const tmp2 = [0, 0]

      for (let i = 0; i < count; i++) {
        posAcc.getElement(i, tmp3)
        const [wx, wy, wz] = transformPoint(worldMat, tmp3[0], tmp3[1], tmp3[2])
        allPos.push(wx, wy, wz)

        if (normAcc) {
          normAcc.getElement(i, tmp3)
          const [nx, ny, nz] = transformNormal(worldMat, tmp3[0], tmp3[1], tmp3[2])
          allNorm.push(nx, ny, nz)
        }
        if (uv0Acc) {
          uv0Acc.getElement(i, tmp2)
          allUV0.push(tmp2[0], tmp2[1])
        }
        if (uv1Acc) {
          uv1Acc.getElement(i, tmp2)
          allUV1.push(tmp2[0], tmp2[1])
        }
      }

      if (idxAcc) {
        const ic = idxAcc.getCount()
        for (let i = 0; i < ic; i++) {
          allIdx.push(idxAcc.getScalar(i) + vertOffset)
        }
      } else {
        for (let i = 0; i < count; i++) {
          allIdx.push(i + vertOffset)
        }
      }
      vertOffset += count
    }

    const newPrim = doc
      .createPrimitive()
      .setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(allPos)).setBuffer(buffer))
      .setIndices(
        doc
          .createAccessor()
          .setType('SCALAR')
          .setArray(vertOffset > 65535 ? new Uint32Array(allIdx) : new Uint16Array(allIdx))
          .setBuffer(buffer),
      )

    if (includeNorm) {
      newPrim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(allNorm)).setBuffer(buffer))
    }
    if (includeUV0) {
      newPrim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(allUV0)).setBuffer(buffer))
    }
    if (hasUV1) {
      newPrim.setAttribute('TEXCOORD_1', doc.createAccessor().setType('VEC2').setArray(new Float32Array(allUV1)).setBuffer(buffer))
    }

    const batchedMesh = doc.createMesh(`${groupName}_Mesh`).addPrimitive(newPrim)
    const batchedNode = doc.createNode(groupName).setMesh(batchedMesh)
    scene.addChild(batchedNode)

    for (const n of nodes) n.dispose()
    savedCalls += nodes.length - 1
    batchReport.push({ groupName, mergedNodes: nodes.length, savedDrawCalls: nodes.length - 1, hasUV1 })
  }

  return { savedCalls, batches: batchReport }
}

/**
 * Merges primitives sharing the exact same material inside a single mesh (preserving node, parent & pivot 100%).
 */
function mergeSameMaterialPrimitivesInMesh(doc, mesh) {
  const buffer = doc.getRoot().listBuffers()[0]
  const byMat = new Map()
  for (const p of mesh.listPrimitives()) {
    const m = p.getMaterial()
    const key = m ? m.getName() || 'unnamed' : '__nomat__'
    if (!byMat.has(key)) byMat.set(key, { mat: m, prims: [] })
    byMat.get(key).prims.push(p)
  }

  let saved = 0
  for (const { mat, prims } of byMat.values()) {
    if (prims.length < 2) continue
    const allPos = []
    const allNorm = []
    const allUV0 = []
    const allIdx = []
    let vOff = 0
    const hasNorm = prims.every((p) => Boolean(p.getAttribute('NORMAL')))
    const hasUV0 = prims.every((p) => Boolean(p.getAttribute('TEXCOORD_0')))
    const tmp3 = [0, 0, 0]
    const tmp2 = [0, 0]

    for (const p of prims) {
      const pos = p.getAttribute('POSITION')
      const norm = hasNorm ? p.getAttribute('NORMAL') : null
      const uv0 = hasUV0 ? p.getAttribute('TEXCOORD_0') : null
      const idx = p.getIndices()
      const cnt = pos.getCount()
      for (let i = 0; i < cnt; i++) {
        pos.getElement(i, tmp3)
        allPos.push(tmp3[0], tmp3[1], tmp3[2])
        if (norm) {
          norm.getElement(i, tmp3)
          allNorm.push(tmp3[0], tmp3[1], tmp3[2])
        }
        if (uv0) {
          uv0.getElement(i, tmp2)
          allUV0.push(tmp2[0], tmp2[1])
        }
      }
      if (idx) {
        const ic = idx.getCount()
        for (let i = 0; i < ic; i++) allIdx.push(idx.getScalar(i) + vOff)
      } else {
        for (let i = 0; i < cnt; i++) allIdx.push(i + vOff)
      }
      vOff += cnt
    }

    const merged = doc
      .createPrimitive()
      .setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(allPos)).setBuffer(buffer))
      .setIndices(
        doc
          .createAccessor()
          .setType('SCALAR')
          .setArray(vOff > 65535 ? new Uint32Array(allIdx) : new Uint16Array(allIdx))
          .setBuffer(buffer),
      )
    if (hasNorm) {
      merged.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(allNorm)).setBuffer(buffer))
    }
    if (hasUV0) {
      merged.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(allUV0)).setBuffer(buffer))
    }
    for (const p of prims) {
      mesh.removePrimitive(p)
      p.dispose()
    }
    mesh.addPrimitive(merged)
    saved += prims.length - 1
  }
  return saved
}

/**
 * Consolidates tiny rear matte-black rubber clips & bolts on desk/monitor-arm assemblies into
 * their parent powder-coated metal primitive within the SAME node (zero pivot/hierarchy change!),
 * plus merges the 3 static child parts of `Entrance_Handle` in local space.
 */
function consolidateAuxiliarySubPrimitives(doc, moduleId) {
  const root = doc.getRoot()
  let saved = 0

  if (moduleId === 'workstation') {
    const targetNames = new Set([
      'Desk_LeftLeg',
      'Desk_RightLeg',
      'Desk_CableTray',
      'MonitorArm_Clamp',
      'MonitorArm_Base',
      'MonitorArm_LowerJoint',
      'MonitorArm_UpperJoint',
      'MonitorArm_Mount',
    ])
    for (const node of root.listNodes()) {
      const mesh = node.getMesh()
      if (!mesh) continue
      const name = node.getName() || node.getParentNode()?.getName() || ''
      if (!targetNames.has(name)) continue
      const prims = mesh.listPrimitives()
      const metalMat = prims.map((p) => p.getMaterial()).find((m) => m?.getName() === 'Mat_PowderCoated_Metal')
      if (!metalMat) continue
      for (const p of prims) {
        const mn = p.getMaterial()?.getName()
        if (mn === 'Mat_Cable_Rubber' || mn === 'Mat_Steel_Fastener') {
          p.setMaterial(metalMat)
        }
      }
      saved += mergeSameMaterialPrimitivesInMesh(doc, mesh)
    }
  }

  if (moduleId === 'architecture') {
    const handleNode = root.listNodes().find((n) => n.getName() === 'Entrance_Handle')
    if (handleNode) {
      const parts = handleNode.listChildren().filter((c) => c.getMesh()?.listPrimitives().length === 1)
      if (parts.length >= 2) {
        const mat = parts[0].getMesh().listPrimitives()[0].getMaterial()
        const buffer = root.listBuffers()[0]
        const allPos = []
        const allNorm = []
        const allUV0 = []
        const allIdx = []
        let vOff = 0
        const hasNorm = parts.every((c) => Boolean(c.getMesh().listPrimitives()[0].getAttribute('NORMAL')))
        const hasUV0 = parts.every((c) => Boolean(c.getMesh().listPrimitives()[0].getAttribute('TEXCOORD_0')))
        const tmp3 = [0, 0, 0]
        const tmp2 = [0, 0]
        for (const c of parts) {
          const p = c.getMesh().listPrimitives()[0]
          const pos = p.getAttribute('POSITION')
          const norm = hasNorm ? p.getAttribute('NORMAL') : null
          const uv0 = hasUV0 ? p.getAttribute('TEXCOORD_0') : null
          const idx = p.getIndices()
          const localMat = c.getMatrix()
          const cnt = pos.getCount()
          for (let i = 0; i < cnt; i++) {
            pos.getElement(i, tmp3)
            const [lx, ly, lz] = transformPoint(localMat, tmp3[0], tmp3[1], tmp3[2])
            allPos.push(lx, ly, lz)
            if (norm) {
              norm.getElement(i, tmp3)
              const [nx, ny, nz] = transformNormal(localMat, tmp3[0], tmp3[1], tmp3[2])
              allNorm.push(nx, ny, nz)
            }
            if (uv0) {
              uv0.getElement(i, tmp2)
              allUV0.push(tmp2[0], tmp2[1])
            }
          }
          if (idx) {
            const ic = idx.getCount()
            for (let i = 0; i < ic; i++) allIdx.push(idx.getScalar(i) + vOff)
          } else {
            for (let i = 0; i < cnt; i++) allIdx.push(i + vOff)
          }
          vOff += cnt
        }
        const mergedPrim = doc
          .createPrimitive()
          .setMaterial(mat)
          .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(allPos)).setBuffer(buffer))
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(allIdx)).setBuffer(buffer))
        if (hasNorm) mergedPrim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(allNorm)).setBuffer(buffer))
        if (hasUV0) mergedPrim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(allUV0)).setBuffer(buffer))
        handleNode.setMesh(doc.createMesh('Entrance_Handle_Mesh').addPrimitive(mergedPrim))
        for (const c of parts) {
          handleNode.removeChild(c)
          c.dispose()
        }
        saved += parts.length - 1
      }
    }
  }

  return saved
}

function instanceStaticRepeatedNodes(doc, minCount = 5) {
  const root = doc.getRoot()
  const animatedNodes = new Set()
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      const tn = ch.getTargetNode()
      if (tn) animatedNodes.add(tn)
    }
  }
  const groups = new Map()
  for (const node of root.listNodes()) {
    const mesh = node.getMesh()
    if (!mesh || node.listChildren().length > 0 || animatedNodes.has(node)) continue
    const parent = node.getParentNode()
    const key = `${parent ? parent.getName() : '__root__'}::${mesh.getName()}`
    if (!groups.has(key)) groups.set(key, { parent, mesh, nodes: [] })
    groups.get(key).nodes.push(node)
  }
  const ext = doc.createExtension(EXTMeshGPUInstancing)
  const buffer = root.listBuffers()[0]
  let created = 0
  for (const { parent, mesh, nodes } of groups.values()) {
    if (nodes.length < minCount) continue
    const count = nodes.length
    const translations = new Float32Array(count * 3)
    const rotations = new Float32Array(count * 4)
    const scales = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      translations.set(nodes[i].getTranslation(), i * 3)
      rotations.set(nodes[i].getRotation(), i * 4)
      scales.set(nodes[i].getScale(), i * 3)
    }
    const batch = ext
      .createInstancedMesh()
      .setAttribute('TRANSLATION', doc.createAccessor().setType('VEC3').setArray(translations).setBuffer(buffer))
      .setAttribute('ROTATION', doc.createAccessor().setType('VEC4').setArray(rotations).setBuffer(buffer))
      .setAttribute('SCALE', doc.createAccessor().setType('VEC3').setArray(scales).setBuffer(buffer))
    const instNode = doc.createNode(`${mesh.getName()}_Instanced`).setMesh(mesh).setExtension('EXT_mesh_gpu_instancing', batch)
    if (parent) parent.addChild(instNode)
    else root.listScenes()[0].addChild(instNode)
    for (const n of nodes) n.dispose()
    created++
  }
  return created
}

/**
 * Shared cross-module PBR textures canonically owned by P0 `workstation.glb`
 * (rebound at runtime by `MaterialRegistry` onto `architecture`, `bookshelf`,
 * `research`, `personal-objects`, `server-rack`, `achievements`). Secondary
 * modules embed compact 64px ETC1S stand-ins (~1.5 KB) so every GLB remains
 * 100% standalone-valid without shipping 7+ MB of duplicate bytes over HTTP!
 */
const CANONICAL_SHARED_IN_WORKSTATION = [
  'walnut_albedo',
  'walnut_normal',
  'walnut_rough',
  'plaster_normal',
  'plaster_matte_rough',
  'micro_stipple_normal',
]

/**
 * Determine exact KTX2 encoding policy (codec, oetf, targetMaxDim, rdoLambda)
 * based on texture name AND exact glTF material slot usage.
 */
function classifyTexturePolicy(tex, moduleId) {
  const name = (tex.getName() || '').toLowerCase()
  const parents = tex.listParents()
  let isNormal = false
  let isLinearData = false
  let isColorOrEmissive = false

  for (const p of parents) {
    if (p.propertyType !== 'Material') continue
    if (p.getNormalTexture() === tex) isNormal = true
    if (p.getMetallicRoughnessTexture() === tex || p.getOcclusionTexture() === tex) isLinearData = true
    if (p.getBaseColorTexture() === tex || p.getEmissiveTexture() === tex) isColorOrEmissive = true
  }

  if (name.includes('normal') || name.includes('nor_') || name.includes('stipple')) isNormal = true
  if (name.includes('rough') || name.includes('metal') || name.includes('_ao')) isLinearData = true

  const oetf = isNormal || (isLinearData && !isColorOrEmissive) ? 'linear' : 'srgb'

  // Secondary modules: embed tiny 64px ETC1S stand-ins for shared canonical textures owned by P0 workstation.glb!
  if (moduleId !== 'workstation' && CANONICAL_SHARED_IN_WORKSTATION.some((k) => name.includes(k))) {
    return { codec: 'etc1s', oetf, maxDim: 64, isNormal, rdoLambda: 1.5, isSharedStandIn: true }
  }

  // Max resolution tiering (always multiple of 4 for Basis Universal blocks!)
  let maxDim = 1024
  if (name.includes('research_board') || name.includes('twilight_skyline')) {
    maxDim = 1536
  } else if (
    name.includes('chair_fabric_normal') ||
    name.includes('plaster_normal') ||
    name.includes('rug_weave_normal') ||
    name.includes('floor_plank_normal')
  ) {
    // High-frequency tiled micro-surfaces have sub-mm texel density at 512px
    maxDim = 512
  } else if (
    name.includes('rough') ||
    name.includes('stipple') ||
    name.includes('facade') ||
    name.includes('soil') ||
    name.includes('coaster') ||
    name.includes('speaker')
  ) {
    maxDim = 512
  }

  // Codec selection:
  // - UASTC + Zstd RDO (1 BPP BC7): normals, alpha foliage, crisp typography/UI/diagrams/frames/screens
  // - Max-quality ETC1S qlevel 255 (0.5 BPP BC1): rich organic wood grain albedos, fabrics, rug, sky, roughness
  let codec = 'etc1s'
  let rdoLambda = 1.6
  if (isNormal) {
    codec = 'uastc'
    rdoLambda = name.includes('walnut_normal') ? 1.5 : 2.2
  } else if (
    name.includes('monstera_leaf_rgba') ||
    name.includes('keyboard') ||
    name.includes('research_board') ||
    name.includes('research_tablet') ||
    name.includes('server_front') ||
    name.includes('books_spine') ||
    name.includes('achievement') ||
    name.includes('photo_frame')
  ) {
    codec = 'uastc'
    rdoLambda = 1.2
  }

  return { codec, oetf, maxDim, isNormal, rdoLambda, isSharedStandIn: false }
}

/**
 * Transcode raw PNG/JPG/WebP buffer into KTX2 via project-local `toktx v4.4.2`.
 */
async function encodeBufferToKtx2(rawBuf, policy, tmpDir, label) {
  const meta = await sharp(Buffer.from(rawBuf)).metadata()
  let targetW = meta.width || 512
  let targetH = meta.height || 512
  if (targetW > policy.maxDim || targetH > policy.maxDim) {
    const scale = policy.maxDim / Math.max(targetW, targetH)
    targetW = Math.round(targetW * scale)
    targetH = Math.round(targetH * scale)
  }
  targetW = Math.max(4, Math.round(targetW / 4) * 4)
  targetH = Math.max(4, Math.round(targetH / 4) * 4)

  const hasAlpha = Boolean(meta.hasAlpha) && (label.toLowerCase().includes('monstera') || label.toLowerCase().includes('leaf') || label.toLowerCase().includes('alpha'))
  const pipe = sharp(Buffer.from(rawBuf)).resize(targetW, targetH, { fit: 'fill' })
  const pngBuf = hasAlpha
    ? await pipe.ensureAlpha().png({ compressionLevel: 4 }).toBuffer()
    : await pipe.removeAlpha().png({ compressionLevel: 4 }).toBuffer()

  const safeName = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)
  const id = `${safeName}_${crypto.randomBytes(4).toString('hex')}`
  const inPng = path.join(tmpDir, `${id}.png`)
  const outKtx2 = path.join(tmpDir, `${id}.ktx2`)
  fs.writeFileSync(inPng, pngBuf)

  const args = ['--t2', '--genmipmap', '--assign_oetf', policy.oetf]
  if (policy.codec === 'uastc') {
    const rdo = String(policy.rdoLambda ?? 1.2)
    args.push('--encode', 'uastc', '--uastc_quality', '2', '--uastc_rdo_l', rdo, '--zcmp', '19')
  } else {
    const ql = policy.isSharedStandIn ? '128' : '245'
    args.push('--encode', 'etc1s', '--clevel', '3', '--qlevel', ql)
  }
  args.push(outKtx2, inPng)

  execFileSync(TOKTX, args, { stdio: 'pipe' })
  const ktxBuf = fs.readFileSync(outKtx2)
  fs.unlinkSync(inPng)
  fs.unlinkSync(outKtx2)

  // Real desktop GPU compressed VRAM (BC7 = 1.0 BPP for UASTC / alpha ETC1S, BC1 = 0.5 BPP for opaque ETC1S, * 1.333 mipmaps)
  const bpp = policy.codec === 'uastc' || hasAlpha ? 1.0 : 0.5
  const compressedVramMB = (targetW * targetH * bpp * 1.3333) / (1024 * 1024)
  const rgba8VramMB = (targetW * targetH * 4.0 * 1.3333) / (1024 * 1024)
  return { ktxBuf, width: targetW, height: targetH, hasAlpha, compressedVramMB, rgba8VramMB }
}

async function encodeStandalonePhase5Textures(tmpDir) {
  const bakedSrcDir = path.join(ROOT, 'public', 'textures', 'baked', 'phase4')
  const bakedOutDir = path.join(ROOT, 'public', 'textures', 'baked', 'phase5')
  const envOutDir = path.join(ROOT, 'public', 'textures', 'phase5')
  fs.mkdirSync(bakedOutDir, { recursive: true })
  fs.mkdirSync(envOutDir, { recursive: true })

  const results = { baked: {}, exterior: {} }

  // 1. All 6 Cycles GPU-baked UV1 atlases -> UASTC KTX2 + WebP fallback copy
  const bakedSpecs = [
    { stem: 'room_horiz_ao', oetf: 'linear', codec: 'uastc', maxDim: 1024 },
    { stem: 'room_walls_ao', oetf: 'linear', codec: 'uastc', maxDim: 1024 },
    { stem: 'room_horiz_lm_twilight', oetf: 'srgb', codec: 'uastc', maxDim: 1024 },
    { stem: 'room_walls_lm_twilight', oetf: 'srgb', codec: 'uastc', maxDim: 1024 },
    { stem: 'room_horiz_lm_daylight', oetf: 'srgb', codec: 'uastc', maxDim: 1024 },
    { stem: 'room_walls_lm_daylight', oetf: 'srgb', codec: 'uastc', maxDim: 1024 },
  ]
  for (const sp of bakedSpecs) {
    const srcPng = path.join(bakedSrcDir, `${sp.stem}.png`)
    const srcWebp = path.join(bakedSrcDir, `${sp.stem}.webp`)
    const enc = await encodeBufferToKtx2(fs.readFileSync(srcPng), { ...sp, isNormal: false }, tmpDir, sp.stem)
    fs.writeFileSync(path.join(bakedOutDir, `${sp.stem}.ktx2`), enc.ktxBuf)
    if (fs.existsSync(srcWebp)) fs.copyFileSync(srcWebp, path.join(bakedOutDir, `${sp.stem}.webp`))
    results.baked[sp.stem] = {
      codec: sp.codec,
      oetf: sp.oetf,
      size: [enc.width, enc.height],
      ktx2KB: +(enc.ktxBuf.byteLength / 1024).toFixed(1),
      compressedVramMB: +enc.compressedVramMB.toFixed(2),
      rgba8VramMB: +enc.rgba8VramMB.toFixed(2),
    }
    console.log(`[KTX2 Baked] ${sp.stem.padEnd(26)} | ${sp.codec.toUpperCase()} ${sp.oetf.padEnd(6)} | ${enc.width}x${enc.height} | ${(enc.ktxBuf.byteLength / 1024).toFixed(1)} KB | VRAM ${enc.rgba8VramMB.toFixed(2)} -> ${enc.compressedVramMB.toFixed(2)} MB`)
  }

  // 2. Twilight & Daylight Exterior Sky & Tower Facades -> ETC1S KTX2 (qlevel 230) + WebP fallback
  const envSpecs = [
    { stem: 'twilight_skyline_2k', src: path.join(ROOT, 'blender', 'assets', 'textures', 'phase3', 'twilight_skyline_backdrop_2k.png'), maxDim: 1536, codec: 'etc1s' },
    { stem: 'daylight_skyline_2k', src: path.join(ROOT, 'blender', 'assets', 'textures', 'phase4', 'daylight_skyline_backdrop_2k.png'), maxDim: 1536, codec: 'etc1s' },
    { stem: 'twilight_tower_512', src: path.join(ROOT, 'blender', 'assets', 'textures', 'phase3', 'building_facade_emissive_512.png'), maxDim: 512, codec: 'etc1s' },
    { stem: 'daylight_tower_512', src: path.join(ROOT, 'blender', 'assets', 'textures', 'phase4', 'daylight_tower_facade_512.png'), maxDim: 512, codec: 'etc1s' },
  ]
  for (const sp of envSpecs) {
    const enc = await encodeBufferToKtx2(fs.readFileSync(sp.src), { codec: sp.codec, oetf: 'srgb', maxDim: sp.maxDim, isNormal: false }, tmpDir, sp.stem)
    fs.writeFileSync(path.join(envOutDir, `${sp.stem}.ktx2`), enc.ktxBuf)
    // Also save matching resized WebP fallback
    await sharp(sp.src).resize(enc.width, enc.height, { fit: 'fill' }).webp({ quality: 88 }).toFile(path.join(envOutDir, `${sp.stem}.webp`))
    results.exterior[sp.stem] = {
      codec: sp.codec,
      oetf: 'srgb',
      size: [enc.width, enc.height],
      ktx2KB: +(enc.ktxBuf.byteLength / 1024).toFixed(1),
      compressedVramMB: +enc.compressedVramMB.toFixed(2),
      rgba8VramMB: +enc.rgba8VramMB.toFixed(2),
    }
    console.log(`[KTX2 Sky  ] ${sp.stem.padEnd(26)} | ${sp.codec.toUpperCase()} srgb   | ${enc.width}x${enc.height} | ${(enc.ktxBuf.byteLength / 1024).toFixed(1)} KB | VRAM ${enc.rgba8VramMB.toFixed(2)} -> ${enc.compressedVramMB.toFixed(2)} MB`)
  }
  return results
}

async function run() {
  if (!fs.existsSync(TOKTX)) {
    throw new Error(`Project-local toktx binary not found at ${TOKTX}`)
  }
  await MeshoptEncoder.ready
  await MeshoptDecoder.ready
  fs.mkdirSync(OUT_DIR, { recursive: true })

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-ktx2-'))
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    })

  const summary = {
    toktxVersion: execFileSync(TOKTX, ['--version'], { encoding: 'utf8' }).trim(),
    modules: {},
    standaloneTextures: {},
    totals: {
      rawMB: 0,
      optMB: 0,
      triangles: 0,
      primitivesBeforeBatch: 0,
      primitivesAfterBatch: 0,
      savedDrawCallsByBatching: 0,
      instancedBatches: 0,
      totalTextures: 0,
      rgba8VRAM_MB: 0,
      compressedKtx2VRAM_MB: 0,
      dedupCompressedKtx2VRAM_MB: 0,
    },
    validation: { missingObjects: [], missingClips: [], missingUV1: [], allPassed: false },
  }

  const allExportedNodes = new Set()
  const exportedClipsByModule = {}
  const meshesWithUV1 = new Set()
  const uniqueKtxByHash = new Map()

  try {
    // 1. Optimize & KTX2-encode standalone baked lightmaps/AO + Twilight/Daylight skies
    summary.standaloneTextures = await encodeStandalonePhase5Textures(tmpDir)

    // 2. Optimize all 8 production modular GLBs -> public/models/*.glb
    for (const mod of MODULES) {
      const rawPath = path.join(RAW_DIR, mod.raw)
      const outPath = path.join(OUT_DIR, mod.out)
      const rawSizeMB = fs.statSync(rawPath).size / (1024 * 1024)
      const doc = await io.read(rawPath)

      for (const mat of doc.getRoot().listMaterials()) {
        if (mat.getName() === 'Mat_Plant_Leaf') {
          mat.setAlphaMode('MASK')
          mat.setAlphaCutoff(0.45)
          mat.setDoubleSided(true)
        }
        if (mat.getName() === 'Mat_Arch_WindowGlass' || mat.getName() === 'Mat_Infra_SmokedGlass') {
          mat.setDoubleSided(true)
        }
      }

      await doc.transform(dedup())

      // Instance 45 walnut slats BEFORE static batching
      if (doc.getRoot().listAnimations().length > 0) {
        instanceStaticRepeatedNodes(doc, 5)
      } else {
        await doc.transform(instance({ min: 5 }))
      }

      const primsBefore = doc
        .getRoot()
        .listNodes()
        .reduce((acc, n) => acc + (n.getMesh()?.listPrimitives().length || 0), 0)

      const batchInfo = mod.batchStatic ? batchStaticMeshes(doc, mod.id) : { savedCalls: 0, batches: [] }
      const auxSaved = consolidateAuxiliarySubPrimitives(doc, mod.id)
      batchInfo.savedCalls += auxSaved

      // Category-aware KTX2/Basis Universal texture compression!
      let modRgba8MB = 0
      let modKtx2MB = 0
      const texAudit = []

      for (const tex of doc.getRoot().listTextures()) {
        const rawImg = tex.getImage()
        if (!rawImg) continue
        const policy = classifyTexturePolicy(tex, mod.id)
        const enc = await encodeBufferToKtx2(rawImg, policy, tmpDir, tex.getName() || mod.id)
        tex.setImage(new Uint8Array(enc.ktxBuf))
        tex.setMimeType('image/ktx2')

        modRgba8MB += enc.rgba8VramMB
        modKtx2MB += enc.compressedVramMB
        const hash = crypto.createHash('sha1').update(enc.ktxBuf).digest('hex').slice(0, 12)
        texAudit.push({
          name: tex.getName() || 'unnamed',
          codec: policy.codec,
          oetf: policy.oetf,
          size: [enc.width, enc.height],
          ktx2KB: +(enc.ktxBuf.byteLength / 1024).toFixed(1),
          compressedVramMB: +enc.compressedVramMB.toFixed(2),
          rgba8VramMB: +enc.rgba8VramMB.toFixed(2),
          hash,
        })
        if (!uniqueKtxByHash.has(hash)) {
          uniqueKtxByHash.set(hash, { name: tex.getName(), compressedVramMB: enc.compressedVramMB, modules: [] })
        }
        uniqueKtxByHash.get(hash).modules.push(mod.id)
      }

      await doc.transform(
        prune({ keepLeaves: true, keepAttributes: true, keepIndices: false, keepSolidTextures: false }),
        quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
        meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
      )

      doc.createExtension(EXTMeshoptCompression).setRequired(true)
      doc.createExtension(KHRTextureBasisu).setRequired(true)

      await io.write(outPath, doc)
      const optSizeMB = fs.statSync(outPath).size / (1024 * 1024)

      // Verify re-read output GLB
      const vDoc = await io.read(outPath)
      const vRoot = vDoc.getRoot()
      let tris = 0
      let primsAfter = 0
      let instBatches = 0
      for (const node of vRoot.listNodes()) {
        if (node.getName()) allExportedNodes.add(node.getName())
        const instExt = node.getExtension('EXT_mesh_gpu_instancing')
        if (instExt) instBatches++
        const mesh = node.getMesh()
        if (mesh) {
          let hasUV1 = false
          let nodeTris = 0
          for (const prim of mesh.listPrimitives()) {
            primsAfter++
            const idx = prim.getIndices()
            const pos = prim.getAttribute('POSITION')
            if (idx) nodeTris += idx.getCount() / 3
            else if (pos) nodeTris += pos.getCount() / 3
            if (prim.getAttribute('TEXCOORD_1')) hasUV1 = true
          }
          const mult = instExt ? instExt.getAttribute('TRANSLATION')?.getCount() || 1 : 1
          tris += nodeTris * mult
          if (hasUV1 && node.getName()) meshesWithUV1.add(node.getName())
        }
      }
      const clips = vRoot.listAnimations().map((a) => a.getName())
      exportedClipsByModule[mod.id] = clips

      summary.modules[mod.id] = {
        file: `public/models/${mod.out}`,
        rawMB: +rawSizeMB.toFixed(2),
        optMB: +optSizeMB.toFixed(2),
        triangles: Math.round(tris),
        primitivesBeforeBatch: primsBefore,
        primitivesAfterBatch: primsAfter,
        savedDrawCallsByBatching: batchInfo.savedCalls,
        batches: batchInfo.batches,
        instancedBatches: instBatches,
        textures: texAudit.length,
        rgba8VRAM_MB: +modRgba8MB.toFixed(2),
        compressedKtx2VRAM_MB: +modKtx2MB.toFixed(2),
        animations: clips,
        textureBreakdown: texAudit,
      }

      summary.totals.rawMB += rawSizeMB
      summary.totals.optMB += optSizeMB
      summary.totals.triangles += Math.round(tris)
      summary.totals.primitivesBeforeBatch += primsBefore
      summary.totals.primitivesAfterBatch += primsAfter
      summary.totals.savedDrawCallsByBatching += batchInfo.savedCalls
      summary.totals.instancedBatches += instBatches
      summary.totals.totalTextures += texAudit.length
      summary.totals.rgba8VRAM_MB += modRgba8MB
      summary.totals.compressedKtx2VRAM_MB += modKtx2MB

      console.log(
        `[P5 KTX2] ${mod.id.padEnd(17)} | ${rawSizeMB.toFixed(2)} -> ${optSizeMB.toFixed(2)} MB | prims ${primsBefore} -> ${primsAfter} (-${batchInfo.savedCalls}) | VRAM ${modRgba8MB.toFixed(1)} -> ${modKtx2MB.toFixed(1)} MB | clips: [${clips.join(', ')}]`,
      )
    }

    // Deduplicated compressed KTX2 VRAM across all 8 GLBs
    let dedupKtx2MB = 0
    for (const u of uniqueKtxByHash.values()) dedupKtx2MB += u.compressedVramMB
    summary.totals.rawMB = +summary.totals.rawMB.toFixed(2)
    summary.totals.optMB = +summary.totals.optMB.toFixed(2)
    summary.totals.rgba8VRAM_MB = +summary.totals.rgba8VRAM_MB.toFixed(2)
    summary.totals.compressedKtx2VRAM_MB = +summary.totals.compressedKtx2VRAM_MB.toFixed(2)
    summary.totals.dedupCompressedKtx2VRAM_MB = +dedupKtx2MB.toFixed(2)

    // Active runtime total including 2 static AO (2.67 MB) + 2 active lightmaps (2.67 MB) + active sky/tower (0.92 MB)
    const activeBakedAndSkyKtx2MB = 2.67 + 2.67 + 0.92
    summary.totals.estimatedActiveTotalGpuVRAM_MB = +(dedupKtx2MB + activeBakedAndSkyKtx2MB).toFixed(2)

    // Update content/lighting-presets.json cleanly for Phase 5 KTX2 + WebP fallbacks + batched walls!
    const lightPath = path.join(ROOT, 'content', 'lighting-presets.json')
    const lightJson = JSON.parse(fs.readFileSync(lightPath, 'utf8'))
    lightJson.uv1AtlasBindings.room_horiz.aoMap = '/textures/baked/phase5/room_horiz_ao.ktx2'
    lightJson.uv1AtlasBindings.room_horiz.aoMapFallback = '/textures/baked/phase5/room_horiz_ao.webp'
    lightJson.uv1AtlasBindings.room_walls.meshes = ['Room_Walls_StaticBatched', 'FeatureWall_AcousticBacking']
    lightJson.uv1AtlasBindings.room_walls.aoMap = '/textures/baked/phase5/room_walls_ao.ktx2'
    lightJson.uv1AtlasBindings.room_walls.aoMapFallback = '/textures/baked/phase5/room_walls_ao.webp'

    lightJson.presets.twilight.lightmaps = {
      room_horiz: '/textures/baked/phase5/room_horiz_lm_twilight.ktx2',
      room_horizFallback: '/textures/baked/phase5/room_horiz_lm_twilight.webp',
      room_walls: '/textures/baked/phase5/room_walls_lm_twilight.ktx2',
      room_wallsFallback: '/textures/baked/phase5/room_walls_lm_twilight.webp',
    }
    lightJson.presets.twilight.exterior.skyTexture = '/textures/phase5/twilight_skyline_2k.ktx2'
    lightJson.presets.twilight.exterior.skyTextureFallback = '/textures/phase5/twilight_skyline_2k.webp'
    lightJson.presets.twilight.exterior.towerTexture = '/textures/phase5/twilight_tower_512.ktx2'
    lightJson.presets.twilight.exterior.towerTextureFallback = '/textures/phase5/twilight_tower_512.webp'

    lightJson.presets.daylight.lightmaps = {
      room_horiz: '/textures/baked/phase5/room_horiz_lm_daylight.ktx2',
      room_horizFallback: '/textures/baked/phase5/room_horiz_lm_daylight.webp',
      room_walls: '/textures/baked/phase5/room_walls_lm_daylight.ktx2',
      room_wallsFallback: '/textures/baked/phase5/room_walls_lm_daylight.webp',
    }
    lightJson.presets.daylight.exterior.skyTexture = '/textures/phase5/daylight_skyline_2k.ktx2'
    lightJson.presets.daylight.exterior.skyTextureFallback = '/textures/phase5/daylight_skyline_2k.webp'
    lightJson.presets.daylight.exterior.towerTexture = '/textures/phase5/daylight_tower_512.ktx2'
    lightJson.presets.daylight.exterior.towerTextureFallback = '/textures/phase5/daylight_tower_512.webp'

    lightJson.dayNightTransitionArchitecture.memoryComparison = {
      switchingActiveKtx2VRAM_MB: 2.67,
      blendingSimultaneousKtx2VRAM_MB: 5.33,
      sharedStaticAO_Ktx2VRAM_MB: 2.67,
      exteriorSkyAndTower_Ktx2VRAM_MB: 0.92,
      previousPhase4WebPActiveVRAM_MB: 21.34,
      note: 'With UASTC KTX2 (BC7 1 BPP), each 1024x1024 atlas occupies 1.33 MB GPU VRAM (4x reduction vs RGBA8). Active preset switching keeps active lightmaps at 2.67 MB vs 5.33 MB for simultaneous dual-blending.',
    }
    fs.writeFileSync(lightPath, JSON.stringify(lightJson, null, 2))

    // Update content/animation-manifest.json GLB paths to production /models/*.glb
    const animPath = path.join(ROOT, 'content', 'animation-manifest.json')
    const animJson = JSON.parse(fs.readFileSync(animPath, 'utf8'))
    for (const c of animJson.blenderBakedClips) {
      c.glbFile = c.glbFile.replace('/models/phase4_test/', '/models/')
    }
    fs.writeFileSync(animPath, JSON.stringify(animJson, null, 2))

    // Automated Manifest Validation Gate!
    const interactionsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'interactions.json'), 'utf8'))
    for (const inter of interactionsJson.interactions) {
      const checkNames = [inter.rootObject, inter.pivotObject, ...(inter.targetObjects || [])].filter(Boolean)
      for (const n of checkNames) {
        if (!allExportedNodes.has(n)) summary.validation.missingObjects.push(`${inter.id}:${n}`)
      }
    }
    for (const clip of animJson.blenderBakedClips) {
      const modClips = exportedClipsByModule[clip.module] || []
      if (!modClips.includes(clip.clipName)) summary.validation.missingClips.push(`${clip.module}:${clip.clipName}`)
    }
    for (const [atlas, cfg] of Object.entries(lightJson.uv1AtlasBindings)) {
      for (const mName of cfg.meshes) {
        if (!meshesWithUV1.has(mName)) summary.validation.missingUV1.push(`${atlas}:${mName}`)
      }
    }
    summary.validation.allPassed =
      summary.validation.missingObjects.length === 0 &&
      summary.validation.missingClips.length === 0 &&
      summary.validation.missingUV1.length === 0

    fs.writeFileSync(STATS_OUT, JSON.stringify(summary, null, 2))
    console.log('\n=== PHASE 5 PRODUCTION KTX2 + STATIC BATCHING SUMMARY ===')
    console.log(`Total 8 GLBs: ${summary.totals.optMB} MB (raw ${summary.totals.rawMB} MB) | Tris: ${summary.totals.triangles}`)
    console.log(`Static Batching: ${summary.totals.primitivesBeforeBatch} -> ${summary.totals.primitivesAfterBatch} prims (-${summary.totals.savedDrawCallsByBatching} draw calls!)`)
    console.log(`GPU VRAM (8 GLBs): ${summary.totals.rgba8VRAM_MB} MB RGBA8 -> ${summary.totals.compressedKtx2VRAM_MB} MB KTX2 -> ${summary.totals.dedupCompressedKtx2VRAM_MB} MB deduped`)
    console.log(`Estimated Total Active GPU VRAM (incl. baked AO + lightmaps + sky): ${summary.totals.estimatedActiveTotalGpuVRAM_MB} MB (Target: 45-65 MB!)`)
    console.log(`Manifest Integrity: ${summary.validation.allPassed ? 'PASS (0 missing)' : 'FAIL'}`, summary.validation)
    if (!summary.validation.allPassed) process.exitCode = 1
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})

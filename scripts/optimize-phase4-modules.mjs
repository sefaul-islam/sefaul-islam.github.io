/**
 * Phase 4 Modular GLB Optimizer, Animation/UV1 Validator & Texture Duplication Auditor
 * ------------------------------------------------------------------------------------
 * Optimizes all 8 raw GLBs (`blender/exports/phase4_raw/*-raw.glb`) into
 * `public/models/phase4_test/*.glb`, strictly preserving:
 *   - ALL embedded glTF mechanical animation clips
 *   - ALL empty pivot nodes (`keepLeaves: true`)
 *   - ALL secondary `TEXCOORD_1` lightmap UVs (`keepAttributes: true`)
 *   - GPU Instancing (`EXT_mesh_gpu_instancing`) for repeated static meshes (e.g., 45
 *     walnut acoustic slats) EVEN inside animated modules like `architecture.glb`!
 *   - `Mat_Plant_Leaf` cutout alphaMode='MASK', alphaCutoff=0.45, doubleSided=true
 *
 * Also validates every object name, animation clip, and UV1 mesh referenced by
 * `content/*.json` and computes an exact byte-hash cross-module texture duplication audit!
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshGPUInstancing, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, instance, meshopt, prune, quantize, textureCompress } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const RAW_DIR = path.join(ROOT, 'blender', 'exports', 'phase4_raw')
const OUT_DIR = path.join(ROOT, 'public', 'models', 'phase4_test')
const STATS_OUT = path.join(ROOT, 'blender', 'exports', 'phase4_module_stats.json')

const MODULES = [
  { id: 'workstation', raw: 'workstation-raw.glb', out: 'workstation.glb' },
  { id: 'architecture', raw: 'architecture-raw.glb', out: 'architecture.glb' },
  { id: 'exterior', raw: 'exterior-raw.glb', out: 'exterior.glb' },
  { id: 'server-rack', raw: 'server-rack-raw.glb', out: 'server-rack.glb' },
  { id: 'achievements', raw: 'achievements-raw.glb', out: 'achievements.glb' },
  { id: 'bookshelf', raw: 'bookshelf-raw.glb', out: 'bookshelf.glb' },
  { id: 'research', raw: 'research-raw.glb', out: 'research.glb' },
  { id: 'personal-objects', raw: 'personal-objects-raw.glb', out: 'personal-objects.glb' },
]

function estVramMB(w, h) {
  return (w * h * 4 * 1.3333) / (1024 * 1024)
}

/**
 * Safely convert repeated static sibling mesh nodes (>= minCount, sharing one Mesh,
 * not targeted by any animation channel) into `EXT_mesh_gpu_instancing` even when
 * OTHER nodes in the same GLB carry animations (e.g. EntranceDoor + 45 walnut slats).
 */
function instanceStaticRepeatedNodes(doc, minCount = 5) {
  const root = doc.getRoot()
  const animatedNodes = new Set()
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      const tn = ch.getTargetNode()
      if (tn) animatedNodes.add(tn)
    }
  }

  // Group leaf static mesh nodes by (parent, mesh)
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
      const t = nodes[i].getTranslation()
      const r = nodes[i].getRotation()
      const s = nodes[i].getScale()
      translations.set(t, i * 3)
      rotations.set(r, i * 4)
      scales.set(s, i * 3)
    }

    const batch = ext
      .createInstancedMesh()
      .setAttribute('TRANSLATION', doc.createAccessor().setType('VEC3').setArray(translations).setBuffer(buffer))
      .setAttribute('ROTATION', doc.createAccessor().setType('VEC4').setArray(rotations).setBuffer(buffer))
      .setAttribute('SCALE', doc.createAccessor().setType('VEC3').setArray(scales).setBuffer(buffer))

    const instNode = doc.createNode(`${mesh.getName()}_Instanced`).setMesh(mesh).setExtension('EXT_mesh_gpu_instancing', batch)
    if (parent) {
      parent.addChild(instNode)
    } else {
      root.listScenes()[0].addChild(instNode)
    }
    for (const n of nodes) n.dispose()
    created++
  }
  return created
}

async function run() {
  await MeshoptEncoder.ready
  await MeshoptDecoder.ready
  fs.mkdirSync(OUT_DIR, { recursive: true })

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    })

  const summary = {
    modules: {},
    totals: { rawMB: 0, optMB: 0, triangles: 0, nodes: 0, meshes: 0, instancedBatches: 0, totalTextures: 0, decodedVRAM_MB: 0 },
    validation: { missingObjects: [], missingClips: [], missingUV1: [], allPassed: false },
    textureDuplicationAudit: {},
  }

  const allExportedNodes = new Set()
  const exportedClipsByModule = {}
  const meshesWithUV1 = new Set()
  const texturesByHash = new Map()

  for (const mod of MODULES) {
    const rawPath = path.join(RAW_DIR, mod.raw)
    const outPath = path.join(OUT_DIR, mod.out)
    if (!fs.existsSync(rawPath)) {
      throw new Error(`Missing raw GLB: ${rawPath}`)
    }
    const rawSizeMB = fs.statSync(rawPath).size / (1024 * 1024)
    const doc = await io.read(rawPath)

    // Preserve cutout foliage & glass settings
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

    // Instance static repeated meshes even if other nodes in the GLB have animations!
    if (doc.getRoot().listAnimations().length > 0) {
      instanceStaticRepeatedNodes(doc, 5)
    } else {
      await doc.transform(instance({ min: 5 }))
    }

    // Compress textures to WebP with tiered resolution budgeting (matching Phase 2.5 / Phase 3)
    await doc.transform(
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        quality: 84,
        resize: [2048, 2048],
      }),
    )

    for (const tex of doc.getRoot().listTextures()) {
      const name = (tex.getName() || '').toLowerCase()
      const sz = tex.getSize()
      if (!sz) continue
      let maxDim = 1024
      if (mod.id === 'workstation' && (name.includes('walnut_albedo') || name.includes('walnut_normal'))) {
        maxDim = 1536
      } else if (name.includes('floor_plank_albedo') || name.includes('twilight_skyline') || name.includes('research_board')) {
        maxDim = 1536
      } else if (name.includes('rough') || name.includes('stipple') || name.includes('facade')) {
        maxDim = 512
      }
      if (sz[0] > maxDim || sz[1] > maxDim) {
        const buf = tex.getImage()
        if (buf) {
          const resized = await sharp(Buffer.from(buf))
            .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 84 })
            .toBuffer()
          tex.setImage(new Uint8Array(resized))
          tex.setMimeType('image/webp')
        }
      }
    }

    await doc.transform(
      prune({
        keepLeaves: true,
        keepAttributes: true,
        keepIndices: false,
        keepSolidTextures: false,
      }),
      quantize({
        quantizePosition: 14,
        quantizeNormal: 10,
        quantizeTexcoord: 12,
      }),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    )

    doc.createExtension(EXTMeshoptCompression).setRequired(true)
    doc.createExtension(EXTTextureWebP).setRequired(false)

    await io.write(outPath, doc)
    const optSizeMB = fs.statSync(outPath).size / (1024 * 1024)

    // Re-read written GLB to verify exact final state!
    const vDoc = await io.read(outPath)
    const root = vDoc.getRoot()
    let tris = 0
    let instBatches = 0
    for (const node of root.listNodes()) {
      if (node.getName()) allExportedNodes.add(node.getName())
      const instExt = node.getExtension('EXT_mesh_gpu_instancing')
      if (instExt) instBatches++
      const mesh = node.getMesh()
      if (mesh) {
        let hasUV1 = false
        let nodeTris = 0
        for (const prim of mesh.listPrimitives()) {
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

    const clips = root.listAnimations().map((a) => a.getName())
    exportedClipsByModule[mod.id] = clips

    let modTexVram = 0
    const modTexList = []
    for (const tex of root.listTextures()) {
      const img = tex.getImage()
      const size = tex.getSize() || [0, 0]
      const vram = estVramMB(size[0], size[1])
      modTexVram += vram
      const hash = img ? crypto.createHash('sha1').update(img).digest('hex').slice(0, 12) : 'empty'
      modTexList.push({ name: tex.getName(), size, kb: img ? +(img.byteLength / 1024).toFixed(1) : 0, vramMB: +vram.toFixed(2), hash })

      if (!texturesByHash.has(hash)) {
        texturesByHash.set(hash, {
          hash,
          sampleName: tex.getName() || 'unnamed',
          size,
          vramMB: +vram.toFixed(2),
          kb: img ? +(img.byteLength / 1024).toFixed(1) : 0,
          modules: [],
        })
      }
      texturesByHash.get(hash).modules.push(mod.id)
    }

    summary.modules[mod.id] = {
      file: `public/models/phase4_test/${mod.out}`,
      rawMB: +rawSizeMB.toFixed(2),
      optMB: +optSizeMB.toFixed(2),
      triangles: Math.round(tris),
      nodes: root.listNodes().length,
      meshes: root.listMeshes().length,
      instancedBatches: instBatches,
      materials: root.listMaterials().length,
      textures: modTexList.length,
      decodedVRAM_MB: +modTexVram.toFixed(2),
      animations: clips,
    }
    summary.totals.rawMB += rawSizeMB
    summary.totals.optMB += optSizeMB
    summary.totals.triangles += Math.round(tris)
    summary.totals.nodes += root.listNodes().length
    summary.totals.meshes += root.listMeshes().length
    summary.totals.instancedBatches += instBatches
    summary.totals.totalTextures += modTexList.length
    summary.totals.decodedVRAM_MB += modTexVram

    console.log(
      `[Opt P4] ${mod.id.padEnd(17)} | ${rawSizeMB.toFixed(2)} MB -> ${optSizeMB.toFixed(2)} MB | ${String(Math.round(tris)).padStart(6)} tris | inst=${instBatches} | VRAM ${modTexVram.toFixed(1)} MB | clips: [${clips.join(', ')}]`,
    )
  }

  summary.totals.rawMB = +summary.totals.rawMB.toFixed(2)
  summary.totals.optMB = +summary.totals.optMB.toFixed(2)
  summary.totals.decodedVRAM_MB = +summary.totals.decodedVRAM_MB.toFixed(2)

  // Cross-module texture duplication audit
  let duplicateCopies = 0
  let duplicatedVRAM_MB = 0
  let duplicatedKB = 0
  const duplicates = []
  for (const entry of texturesByHash.values()) {
    if (entry.modules.length > 1) {
      const extraCopies = entry.modules.length - 1
      duplicateCopies += extraCopies
      duplicatedVRAM_MB += entry.vramMB * extraCopies
      duplicatedKB += entry.kb * extraCopies
      duplicates.push({
        name: entry.sampleName,
        hash: entry.hash,
        size: entry.size,
        perCopyVRAM_MB: entry.vramMB,
        occurrences: entry.modules.length,
        extraVRAM_MB: +(entry.vramMB * extraCopies).toFixed(2),
        modules: entry.modules,
      })
    }
  }
  duplicates.sort((a, b) => b.extraVRAM_MB - a.extraVRAM_MB)
  summary.textureDuplicationAudit = {
    uniqueTextureHashes: texturesByHash.size,
    totalEmbeddedTextureInstances: summary.totals.totalTextures,
    duplicateTextureInstances: duplicateCopies,
    duplicatedTransferKB: +duplicatedKB.toFixed(1),
    duplicatedDecodedVRAM_MB: +duplicatedVRAM_MB.toFixed(2),
    deduplicatedDecodedVRAM_MB: +(summary.totals.decodedVRAM_MB - duplicatedVRAM_MB).toFixed(2),
    topDuplicates: duplicates,
  }

  // Automated Manifest Integrity Gate against content/*.json!
  const interactionsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'interactions.json'), 'utf8'))
  const animJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'animation-manifest.json'), 'utf8'))
  const lightJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'lighting-presets.json'), 'utf8'))

  for (const inter of interactionsJson.interactions) {
    const checkNames = [inter.rootObject, inter.pivotObject, ...(inter.targetObjects || [])].filter(Boolean)
    for (const n of checkNames) {
      if (!allExportedNodes.has(n)) summary.validation.missingObjects.push(`${inter.id}:${n}`)
    }
  }
  for (const clip of animJson.blenderBakedClips) {
    const modClips = exportedClipsByModule[clip.module] || []
    if (!modClips.includes(clip.clipName)) {
      summary.validation.missingClips.push(`${clip.module}:${clip.clipName}`)
    }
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
  console.log('\n=== PHASE 4 GLB & MANIFEST VALIDATION ===')
  console.log(`Total GLBs: ${summary.totals.optMB} MB | Tris: ${summary.totals.triangles} | Instanced Batches: ${summary.totals.instancedBatches} | Embedded VRAM: ${summary.totals.decodedVRAM_MB} MB`)
  console.log(`Duplicate Textures: ${duplicateCopies} extra copies = ${duplicatedVRAM_MB.toFixed(2)} MB reclaimable VRAM (down to ${summary.textureDuplicationAudit.deduplicatedDecodedVRAM_MB} MB)`)
  console.log(`Manifest Integrity: ${summary.validation.allPassed ? 'PASS (0 missing)' : 'FAIL'}`, summary.validation)
  if (!summary.validation.allPassed) {
    process.exitCode = 1
  }
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})

import { fileURLToPath } from 'node:url'
/**
 * The Obsidian Lab — Phase 3 Modular GLB Optimizer (Incremental Browser Validation)
 * =================================================================================
 * Optimizes one or all modular raw GLBs under `blender/exports/phase3_raw/`
 * into `public/models/phase3_test/<module>.glb` using glTF Transform:
 *   - dedup()
 *   - instance({ min: 5 }) -> converts 45 linked walnut slats into 1 GPU InstancedMesh!
 *   - Tiered WebP texture sizing & compression via sharp
 *   - Safe prune({ keepLeaves: true, keepAttributes: true }) preserving pivots & UV1
 *   - quantize() + meshopt()
 *
 * Records both compressed file size AND decoded GPU RGBA8+mipmap VRAM per module.
 */

import fs from 'node:fs'
import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, instance, prune, quantize, meshopt, textureCompress } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RAW_DIR = path.join(ROOT, 'blender', 'exports', 'phase3_raw')
const OUT_DIR = path.join(ROOT, 'public', 'models', 'phase3_test')
const STATS_PATH = path.join(ROOT, 'blender', 'exports', 'phase3_module_stats.json')

function analyzeDoc(doc, filePath) {
  const root = doc.getRoot()
  let prims = 0
  let tris = 0
  let verts = 0
  let instancedNodes = 0
  for (const n of root.listNodes()) {
    if (n.getExtension('EXT_mesh_gpu_instancing')) instancedNodes++
    const m = n.getMesh()
    if (!m) continue
    for (const p of m.listPrimitives()) {
      prims++
      const pos = p.getAttribute('POSITION')
      const idx = p.getIndices()
      if (pos) verts += pos.getCount()
      if (idx) tris += Math.floor(idx.getCount() / 3)
      else if (pos) tris += Math.floor(pos.getCount() / 3)
    }
  }
  let decodedGpuBytes = 0
  const textures = []
  for (const t of root.listTextures()) {
    const [w, h] = t.getSize() || [0, 0]
    const gpuB = Math.round(w * h * 4 * 1.3333)
    decodedGpuBytes += gpuB
    textures.push({
      name: t.getName() || 'unnamed',
      width: w,
      height: h,
      encodedKB: Number(((t.getImage()?.byteLength || 0) / 1024).toFixed(1)),
      decodedGpuMB: Number((gpuB / (1024 * 1024)).toFixed(2)),
    })
  }
  const fileBytes = fs.statSync(filePath).size
  return {
    fileMB: Number((fileBytes / (1024 * 1024)).toFixed(3)),
    fileKB: Number((fileBytes / 1024).toFixed(1)),
    nodes: root.listNodes().length,
    instancedNodes,
    primitives: prims,
    triangles: tris,
    materials: root.listMaterials().length,
    textureCount: textures.length,
    decodedGpuTextureMB: Number((decodedGpuBytes / (1024 * 1024)).toFixed(2)),
    textures,
  }
}

async function optimizeOne(io, modName) {
  const inPath = path.join(RAW_DIR, `${modName}-raw.glb`)
  const outPath = path.join(OUT_DIR, `${modName}.glb`)
  if (!fs.existsSync(inPath)) {
    throw new Error(`Missing raw module GLB: ${inPath}`)
  }

  const doc = await io.read(inPath)
  const before = analyzeDoc(doc, inPath)

  await doc.transform(dedup())
  // Convert large repeated linked meshes (>=5 instances, e.g. 45 walnut slats) into GPU InstancedMesh
  await doc.transform(instance({ min: 5 }))

  // Compress textures to WebP with tiered resolution budgeting
  await doc.transform(
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      quality: 84,
      resize: [2048, 2048],
    })
  )

  for (const tex of doc.getRoot().listTextures()) {
    const name = (tex.getName() || '').toLowerCase()
    const sz = tex.getSize()
    if (!sz) continue
    let maxDim = 1024
    if (name.includes('floor_plank_albedo') || name.includes('twilight_skyline') || name.includes('research_board')) {
      maxDim = 1536
    } else if (name.includes('walnut_albedo') || name.includes('walnut_normal')) {
      maxDim = 1024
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
    })
  )

  await doc.transform(
    quantize({
      quantizePosition: 14,
      quantizeNormal: 10,
      quantizeTexcoord: 12,
    }),
    meshopt({
      encoder: MeshoptEncoder,
      level: 'medium',
    })
  )

  doc.createExtension(EXTMeshoptCompression).setRequired(true)
  doc.createExtension(EXTTextureWebP).setRequired(false)

  fs.mkdirSync(OUT_DIR, { recursive: true })
  await io.write(outPath, doc)

  const verifyDoc = await io.read(outPath)
  const after = analyzeDoc(verifyDoc, outPath)
  const pct = before.fileKB > 0 ? Number(((1 - after.fileKB / before.fileKB) * 100).toFixed(1)) : 0
  console.log(
    `[Mod ${modName.padEnd(16)}] ${before.fileMB}MB -> ${after.fileMB}MB (-${pct}%) | ${after.triangles} tris | ${after.primitives} prims (${after.instancedNodes} inst) | ${after.textureCount} tex (${after.decodedGpuTextureMB}MB VRAM)`
  )
  return { module: modName, before, after, reductionPct: pct }
}

async function main() {
  await MeshoptEncoder.ready
  await MeshoptDecoder.ready
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    })

  const requested = process.argv.slice(2)
  const mods =
    requested.length > 0
      ? requested
      : fs
          .readdirSync(RAW_DIR)
          .filter((f) => f.endsWith('-raw.glb'))
          .map((f) => f.replace(/-raw\.glb$/, ''))
          .sort()

  const existing = fs.existsSync(STATS_PATH) ? JSON.parse(fs.readFileSync(STATS_PATH, 'utf8')) : {}
  for (const m of mods) {
    existing[m] = await optimizeOne(io, m)
  }
  fs.writeFileSync(STATS_PATH, JSON.stringify(existing, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

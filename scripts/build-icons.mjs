#!/usr/bin/env node
/**
 * Renders the PVS favicon and app icon set from the three drawings in icons/:
 *   icons/pvs-icon.svg           the full icon (sun, snowflake, rays, ground line) on a rounded navy tile
 *   icons/pvs-icon-16.svg        the browser tab drawing: only the sun and the snowflake
 *   icons/pvs-icon-maskable.svg  navy to every edge, drawing inside the centre 80 percent circle
 *
 *   node scripts/build-icons.mjs           write every file
 *   node scripts/build-icons.mjs --check   write nothing; fail if a file on disk is not what the drawings give
 *
 * This script and the icons/ folder are the same, byte for byte, in the app (pvs-dispatch) and the website
 * (prestigeviewservices.ca). It works out which repository it is in and writes that one's file names.
 * It needs `sharp`. The website has it. The app does not and must not gain it, so run it there with the website's copy:
 *   PVS_SHARP_FROM=../prestigeviewservices.ca node scripts/build-icons.mjs
 * Never edit the PNG files by hand: change a drawing, run this in both repositories, commit both.
 */
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const check = process.argv.includes('--check')
const NAVY = '#070B14'

function loadSharp() {
  for (const from of [root, process.env.PVS_SHARP_FROM, join(root, '..', 'prestigeviewservices.ca')]) {
    if (!from) continue
    try {
      return createRequire(join(resolve(from), 'package.json'))('sharp')
    } catch {
      // not installed there, try the next place
    }
  }
  console.error('build-icons: cannot find `sharp`. Set PVS_SHARP_FROM to the website repository folder (it has sharp installed).')
  process.exit(1)
}
const sharp = loadSharp()

const drawing = name => readFileSync(join(root, 'icons', name))
const full = drawing('pvs-icon.svg')
const tab = drawing('pvs-icon-16.svg')
const maskable = drawing('pvs-icon-maskable.svg')

/** Draws the SVG straight at the size asked for (no scaling of a bigger picture), so small sizes stay sharp. */
async function png(svg, size, { opaque = false } = {}) {
  const box = Number(/viewBox="0 0 (\d+) /.exec(svg.toString())[1])
  let img = sharp(svg, { density: (72 * size) / box }).resize(size, size)
  if (opaque) img = img.flatten({ background: NAVY })
  return img.png({ compressionLevel: 9 }).toBuffer()
}

/** A .ico file holding PNG pictures, which every current browser and Windows reads. */
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pictures.length, 4)
  let at = head.length
  pictures.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i
    head.writeUInt8(size, o)
    head.writeUInt8(size, o + 1)
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(data.length, o + 8)
    head.writeUInt32LE(at, o + 12)
    at += data.length
  })
  return Buffer.concat([head, ...pictures.map(p => p.data)])
}

const tab16 = await png(tab, 16)
const tab32 = await png(tab, 32)
const full48 = await png(full, 48)
const set = {
  tabSvg: tab,
  favicon16: tab16,
  favicon32: tab32,
  favicon48: full48,
  faviconIco: ico([{ size: 16, data: tab16 }, { size: 32, data: tab32 }, { size: 48, data: full48 }]),
  apple180: await png(full, 180, { opaque: true }), // iPhones paint see-through corners black, so no transparency
  any192: await png(full, 192),
  any512: await png(full, 512),
  maskable192: await png(maskable, 192),
  maskable512: await png(maskable, 512),
}

const website = existsSync(join(root, 'next.config.js'))
const files = website
  ? {
      // Next.js links the files in app/ by their names. It takes one file per name, so the tab SVG is icon1, next to icon.png.
      'app/favicon.ico': set.faviconIco,
      'app/icon.png': set.any192,
      'app/icon1.svg': set.tabSvg,
      'app/apple-icon.png': set.apple180,
      'public/icons/icon-192.png': set.any192,
      'public/icons/icon-512.png': set.any512,
      'public/icons/icon-maskable-192.png': set.maskable192,
      'public/icons/icon-maskable-512.png': set.maskable512,
    }
  : {
      'public/icon.svg': set.tabSvg,
      'public/favicon.ico': set.faviconIco,
      'public/favicon-16.png': set.favicon16,
      'public/favicon-32.png': set.favicon32,
      'public/favicon-48.png': set.favicon48,
      'public/apple-touch-icon.png': set.apple180,
      'public/icon-192.png': set.any192,
      'public/icon-512.png': set.any512,
      'public/icon-maskable-192.png': set.maskable192,
      'public/icon-maskable-512.png': set.maskable512,
    }

let stale = 0
for (const [path, data] of Object.entries(files)) {
  const to = join(root, path)
  if (check) {
    const same = existsSync(to) && readFileSync(to).equals(data)
    if (!same) stale++
    console.log(`${same ? 'ok   ' : 'STALE'} ${path}`)
  } else {
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, data)
    console.log(`wrote ${path} (${data.length} bytes)`)
  }
}
if (stale) {
  console.error(`build-icons: ${stale} file(s) do not match the drawings. Run: node scripts/build-icons.mjs`)
  process.exit(1)
}

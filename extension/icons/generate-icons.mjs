/**
 * Draws the QuestionFlow Companion icons (no dependencies, no design tool).
 * Run with: node extension/icons/generate-icons.mjs
 */
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([length, body, crc])
}

function encodePng(size, pixel) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1)
    raw[row] = 0
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y)
      const at = row + 1 + x * 4
      raw[at] = r
      raw[at + 1] = g
      raw[at + 2] = b
      raw[at + 3] = a
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const BG = [27, 21, 29]
const PINK = [219, 39, 119]
const PINK_DARK = [157, 23, 77]
const WHITE = [255, 240, 246]

function roundedRect(x, y, left, top, right, bottom, radius) {
  const nearX = Math.min(Math.max(x, left + radius), right - radius)
  const nearY = Math.min(Math.max(y, top + radius), bottom - radius)
  return (x - nearX) ** 2 + (y - nearY) ** 2 <= radius ** 2
}

function design(size) {
  const scale = 4
  const big = size * scale
  const pad = big * 0.06
  const radius = big * 0.24
  const inset = big * 0.02
  const lineW = big * 0.085
  const gap = big * 0.145
  const startX = big * 0.26
  const endX = big * 0.62
  const startY = big * 0.34

  return (px, py) => {
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    for (let sy = 0; sy < scale; sy++) {
      for (let sx = 0; sx < scale; sx++) {
        const x = px * scale + sx + 0.5
        const y = py * scale + sy + 0.5

        let cr = 0
        let cg = 0
        let cb = 0
        let ca = 0

        if (roundedRect(x, y, pad, pad, big - pad, big - pad, radius)) {
          cr = PINK_DARK[0]
          cg = PINK_DARK[1]
          cb = PINK_DARK[2]
          ca = 255
        }
        if (roundedRect(x, y, pad + inset, pad + inset, big - pad - inset, big - pad - inset, radius * 0.92)) {
          cr = PINK[0]
          cg = PINK[1]
          cb = PINK[2]
        }

        // three list lines
        const lines = [startY, startY + gap, startY + gap * 2]
        for (const ly of lines) {
          if (x >= startX && x <= endX && Math.abs(y - ly) <= lineW / 2) {
            cr = WHITE[0]
            cg = WHITE[1]
            cb = WHITE[2]
          }
        }
        // check mark
        const ax = startX + (endX - startX) * 0.62
        const ay = lines[2]
        if (x >= ax && x <= ax + lineW * 0.9 && Math.abs(y - (ay + (x - ax))) <= lineW / 2) {
          cr = WHITE[0]
          cg = WHITE[1]
          cb = WHITE[2]
        }
        if (
          x >= ax + lineW * 0.9 &&
          x <= endX + lineW * 0.6 &&
          Math.abs(y - (ay + lineW * 0.9 - (x - (ax + lineW * 0.9)))) <= lineW / 2
        ) {
          cr = WHITE[0]
          cg = WHITE[1]
          cb = WHITE[2]
        }

        r += cr
        g += cg
        b += cb
        a += ca || 255
      }
    }
    const samples = scale * scale
    // Composite over the app background so the PNG is opaque.
    const alpha = a / samples / 255
    return [
      Math.round((r / samples) * alpha + BG[0] * (1 - alpha)),
      Math.round((g / samples) * alpha + BG[1] * (1 - alpha)),
      Math.round((b / samples) * alpha + BG[2] * (1 - alpha)),
      255,
    ]
  }
}

for (const size of [16, 32, 48, 128]) {
  const png = encodePng(size, design(size))
  writeFileSync(join(here, `icon${size}.png`), png)
  console.log(`icon${size}.png ${png.length} bytes`)
}

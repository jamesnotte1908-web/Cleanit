// Renders the app icons from one SVG. Run with: npm run make:icons
// Uses the Playwright that is already on the machine; it is not a project dependency.
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
let chromium
try {
  ;({ chromium } = require('playwright'))
} catch {
  ;({ chromium } = createRequire('/')('playwright'))
}

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')
mkdirSync(out, { recursive: true })

const art = (inset) => `
  <g transform="translate(${inset} ${inset}) scale(${(512 - inset * 2) / 512})">
    <path d="M-80 335 C 20 280, 120 285, 200 328 S 340 382, 410 332 S 520 285, 600 320 V600 H-80Z" fill="#f4eddf"/>
    <path d="M70 238 C 118 198, 166 198, 214 234 S 312 274, 360 238 S 428 204, 450 216" fill="none" stroke="#ffffff" stroke-width="30" stroke-linecap="round"/>
    <path d="M118 152 C 156 123, 194 123, 232 150 S 310 180, 348 152 S 398 128, 412 137" fill="none" stroke="#a3d2d7" stroke-width="24" stroke-linecap="round"/>
  </g>`

const svg = (rounded, inset = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><clipPath id="c"><rect width="512" height="512" rx="${rounded ? 112 : 0}"/></clipPath></defs>
  <g clip-path="url(#c)"><rect width="512" height="512" fill="#0b5c6b"/>${art(inset)}</g>
</svg>`

writeFileSync(join(out, 'favicon.svg'), svg(true))

const browser = await chromium.launch()
const page = await browser.newPage()
const render = async (file, size, markup, transparent) => {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`)
  await page.screenshot({ path: join(out, file), omitBackground: transparent })
}
await render('icon-192.png', 192, svg(true), true)
await render('icon-512.png', 512, svg(true), true)
// Maskable: full bleed, artwork kept inside the safe zone.
await render('maskable-512.png', 512, svg(false, 52), false)
await render('apple-touch-icon.png', 180, svg(false), false)
await browser.close()
console.log('Icons written to', out)

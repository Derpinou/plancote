// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Sheet export: the sheet SVG is already in paper mm, so PDF is a 1:1 vector copy
// and PNG is a raster at the requested DPI.

/** Detached copy of the sheet without editor-only elements (selection boxes, hints). */
function cleanClone(svg: SVGSVGElement, w: number, h: number): SVGSVGElement {
  const c = svg.cloneNode(true) as SVGSVGElement
  c.querySelectorAll('[data-ui]').forEach(n => n.remove())
  c.removeAttribute('style')
  c.removeAttribute('class')
  c.setAttribute('width', `${w}mm`)
  c.setAttribute('height', `${h}mm`)
  return c
}

function download(href: string, name: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.click()
}

export async function exportPdf(svg: SVGSVGElement, w: number, h: number, name: string) {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')])
  const doc = new jsPDF({ orientation: w > h ? 'landscape' : 'portrait', unit: 'mm', format: [w, h] })
  const clone = cleanClone(svg, w, h)
  // svg2pdf resolves styles on attached nodes: mount the clone off-screen while converting.
  clone.style.position = 'fixed'
  clone.style.left = '-10000px'
  document.body.appendChild(clone)
  try {
    await svg2pdf(clone, doc, { x: 0, y: 0, width: w, height: h })
  } finally {
    clone.remove()
  }
  doc.setProperties({ title: name, creator: 'Plancote' })
  doc.save(`${name}.pdf`)
}

export async function exportPng(svg: SVGSVGElement, w: number, h: number, name: string, dpi = 300) {
  const xml = new XMLSerializer().serializeToString(cleanClone(svg, w, h))
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`
  await img.decode()
  // Safari refuses canvases above ~16.7 Mpx: lower the DPI for big sheets.
  dpi = Math.min(dpi, Math.sqrt(16e6 / ((w / 25.4) * (h / 25.4))))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round((w / 25.4) * dpi)
  canvas.height = Math.round((h / 25.4) * dpi)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'))
  if (!blob) throw new Error('PNG export failed (image too large?)')
  const url = URL.createObjectURL(blob)
  download(url, `${name}.png`)
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

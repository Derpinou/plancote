// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Prerendered to /sitemap.xml: one entry per language, each listing its alternates (hreflang).
import { DEFAULT_LOCALE, LOCALES } from '../../i18n/locales'

export default defineEventHandler((event) => {
  const site = useRuntimeConfig(event).public.siteUrl as string
  const url = (path: string) => `${site}${path}`
  const alternates = [
    ...LOCALES.map(l => `    <xhtml:link rel="alternate" hreflang="${l.language}" href="${url(l.path)}"/>`),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${url(LOCALES.find(l => l.code === DEFAULT_LOCALE)!.path)}"/>`,
  ].join('\n')
  const entries = LOCALES.map(l => `  <url>\n    <loc>${url(l.path)}</loc>\n${alternates}\n  </url>`).join('\n')
  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries}\n</urlset>\n`
})

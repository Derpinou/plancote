// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Prerendered to /robots.txt at build time.
export default defineEventHandler((event) => {
  const site = useRuntimeConfig(event).public.siteUrl as string
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return `User-agent: *\nAllow: /\n${site ? `\nSitemap: ${site}/sitemap.xml\n` : ''}`
})

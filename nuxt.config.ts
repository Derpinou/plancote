// SPDX-License-Identifier: AGPL-3.0-or-later, see ADDITIONAL-TERMS
import tailwindcss from '@tailwindcss/vite'
import { DEFAULT_LOCALE, LOCALES } from './i18n/locales'

// Public address of this deployment (build time). Empty = no "generated on" mention.
const siteUrl = (process.env.NUXT_PUBLIC_SITE_URL ?? 'https://plancote.dromaderp.fr').replace(/\/$/, '')

// Static site: every language page is prerendered to real HTML (SEO), then the app runs in the browser.
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@nuxtjs/i18n'],
  css: ['~/assets/css/main.css'],
  // NUXT_PUBLIC_SOURCE_URL: public repository, linked in the app footer (AGPL §13: offer the source to users).
  runtimeConfig: { public: { siteUrl, sourceUrl: 'https://github.com/Derpinou/plancote' } },
  vite: { plugins: [tailwindcss()] },
  i18n: {
    // French at "/", other languages under their prefix: one indexable URL per language
    strategy: 'prefix_except_default',
    defaultLocale: DEFAULT_LOCALE,
    baseUrl: siteUrl,
    locales: LOCALES.map(({ path: _, ...l }) => l),
    // Google advises against redirecting visitors by browser language; hreflang does the routing
    detectBrowserLanguage: false,
  },
  nitro: {
    prerender: { routes: [...LOCALES.map(l => l.path), '/sitemap.xml', '/robots.txt'] },
  },
  app: {
    head: {
      htmlAttrs: { class: 'h-full bg-gray-100' },
      bodyAttrs: { class: 'h-full' },
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      meta: [{ name: 'theme-color', content: '#4f46e5' }],
    },
  },
})

// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
import tailwindcss from '@tailwindcss/vite'

// Static SPA: everything runs in the browser (three.js, export), no server needed.
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: false,
  devtools: { enabled: true },
  modules: ['@nuxtjs/i18n'],
  css: ['~/assets/css/main.css'],
  // Override at build time with NUXT_PUBLIC_SITE_URL (static build: the value is baked in).
  // NUXT_PUBLIC_SOURCE_URL: public repository, linked in the app footer (AGPL §13: offer the source to users).
  runtimeConfig: { public: { siteUrl: 'https://plancote.dromaderp.fr', sourceUrl: '' } },
  vite: { plugins: [tailwindcss()] },
  i18n: {
    // one URL for every language: the choice is remembered in a cookie
    strategy: 'no_prefix',
    defaultLocale: 'en',
    locales: [
      { code: 'fr', language: 'fr-FR', name: 'Français', file: 'fr.json' },
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' },
      { code: 'de', language: 'de-DE', name: 'Deutsch', file: 'de.json' },
      { code: 'es', language: 'es-ES', name: 'Español', file: 'es.json' },
    ],
    detectBrowserLanguage: { useCookie: true, cookieKey: 'plancote_lang', redirectOn: 'root', fallbackLocale: 'en' },
  },
  app: {
    head: {
      title: 'Plancote',
      htmlAttrs: { class: 'h-full bg-gray-100' },
      bodyAttrs: { class: 'h-full' },
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
})

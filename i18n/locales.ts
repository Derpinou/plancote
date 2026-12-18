// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
// Shared by nuxt.config (i18n, prerender) and the sitemap route.
export const LOCALES = [
  { code: 'fr', language: 'fr-FR', name: 'Français', file: 'fr.json', path: '/' },
  { code: 'en', language: 'en-US', name: 'English', file: 'en.json', path: '/en' },
  { code: 'de', language: 'de-DE', name: 'Deutsch', file: 'de.json', path: '/de' },
  { code: 'es', language: 'es-ES', name: 'Español', file: 'es.json', path: '/es' },
]
export const DEFAULT_LOCALE = 'fr'

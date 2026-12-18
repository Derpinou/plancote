import tailwindcss from '@tailwindcss/vite'

// Static SPA: everything runs in the browser (three.js, export), no server needed.
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: false,
  devtools: { enabled: true },
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  app: {
    head: {
      title: 'Plancote — du STL au plan coté',
      htmlAttrs: { lang: 'fr', class: 'h-full bg-gray-100' },
      bodyAttrs: { class: 'h-full' },
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
      meta: [{ name: 'description', content: 'Importez un fichier STL, choisissez vos vues, ajoutez les cotes et exportez le plan en PNG ou PDF.' }],
    },
  },
})

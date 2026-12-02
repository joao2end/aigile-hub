// The Aigile hub: a service of its own, outside every product repository. Interface (Vue, Nuxt UI)
// and server (Nitro) in one app; data in Postgres. The framework's rules come from kit/hub/lib.
export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  // A build that must not disturb a running dev server uses another folder: AIGILE_BUILD_DIR=.nuxt-build pnpm build
  buildDir: process.env.AIGILE_BUILD_DIR || '.nuxt',
  devtools: { enabled: false },
  modules: ['@nuxt/ui'],
  css: ['~/assets/css/main.css'],
  ssr: false,
  app: {
    head: {
      title: 'Hub Aigile',
      htmlAttrs: { lang: 'pt-BR' },
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  ui: { fonts: false },
  icon: { serverBundle: { collections: ['lucide'] }, clientBundle: { scan: true } },
  typescript: { tsConfig: { compilerOptions: { allowImportingTsExtensions: true, allowJs: true } } },
  nitro: { esbuild: { options: { target: 'es2022' } } },
})

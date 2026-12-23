export default defineNuxtConfig({
  modules: [
    '../src/module',
  ],
  devtools: { enabled: false },
  compatibilityDate: '2026-12-23',
  twitchExt: {
    ebs: {
      baseURL: 'https://example.com',
    },
  },
})

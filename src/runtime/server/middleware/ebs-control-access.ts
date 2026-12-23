import { createError, defineEventHandler, useRuntimeConfig } from 'nuxt/server'

export default defineEventHandler((event) => {
  const { twitchExt } = useRuntimeConfig()

  if (!event.url.pathname.startsWith(`/api/${twitchExt.ebs.dirname}/`)) return

  if (!twitchExt.clientId) {
    throw createError({
      status: 500,
      message: 'Missing `NUXT_TWITCH_EXT_CLIENT_ID` environment variable.',
    })
  }

  event.res.headers.set('Access-Control-Allow-Origin', `https://${twitchExt.clientId}.ext-twitch.tv`)

  if (event.req.method === 'OPTIONS') {
    event.res.headers.set('Access-Control-Allow-Methods', twitchExt.ebs.preflight.allowMethods.join(', '))
    event.res.headers.set('Access-Control-Allow-Headers', twitchExt.ebs.preflight.allowHeaders.join(', '))

    event.res.status = 204
    return null
  }
})

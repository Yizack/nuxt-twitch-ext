import { createError, defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const payload = await verifyTwitchExtension(event)

  if (!payload) {
    throw createError({
      status: 401,
      message: 'Invalid authorization',
    })
  }

  return { test: 'value' }
})

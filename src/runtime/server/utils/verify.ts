import { Buffer } from 'node:buffer'
import { type JWTVerifyOptions, jwtVerify } from 'jose'
import { type RequestEvent, useRuntimeConfig } from 'nuxt/server'
import type {} from '../../types/twitch-jwt'

export const verifyTwitchExtension = async (event: RequestEvent, options?: JWTVerifyOptions) => {
  const token = event.req.headers.get('Authorization')?.replace('Bearer ', '')

  if (!token) return null

  const { twitchExt } = useRuntimeConfig()
  const key = Buffer.from(twitchExt.secretKey, 'base64')

  try {
    const { payload } = await jwtVerify<Twitch.jwt.ExtensionPayload>(token, key, {
      algorithms: ['HS256'],
      ...options,
    })

    return payload
  }
  catch {
    return null
  }
}

export const verifyTwitchTransaction = async (
  receipt: Twitch.ext.BitsTransaction['transactionReceipt'],
  options?: JWTVerifyOptions,
) => {
  const { twitchExt } = useRuntimeConfig()
  const key = Buffer.from(twitchExt.secretKey, 'base64')

  try {
    const { payload } = await jwtVerify<Twitch.jwt.TransactionPayload>(receipt, key, {
      algorithms: ['HS256'],
      ...options,
    })

    if (payload.topic === 'bits_transaction_receipt'
      && payload.data.product.domainId === `twitch.ext.${twitchExt.clientId}`
      && payload.data.product.cost.type === 'bits'
    ) {
      return payload
    }
    return null
  }
  catch {
    return null
  }
}

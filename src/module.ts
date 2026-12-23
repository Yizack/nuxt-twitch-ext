import { createWriteStream } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defu } from 'defu'
import { addImportsDir, addPlugin, addServerHandler, addServerImportsDir, addTypeTemplate, createResolver, defineNuxtModule, useNitro } from '@nuxt/kit'
import { ZipArchive } from 'archiver'
import type { ModuleOptions, NuxtTwitchExtOptions } from './types.ts'
import { disableModules } from './dependencies.ts'
import pkg from '../package.json' with { type: 'json' }

export type { ModuleOptions, NuxtTwitchExtOptions }

export default defineNuxtModule<NuxtTwitchExtOptions>({
  meta: {
    name: 'twitch-ext',
    configKey: 'twitchExt',
    version: pkg.version,
    compatibility: {
      nuxt: '>=4.6.0',
    },
  },
  defaults: {
    helperScript: 'https://extension-files.twitch.tv/helper/v1/twitch-ext.min.js',
    filename: 'twitch-ext.zip',
    pages: {
      dirname: 'extension',
      prerender: ['config', 'panel', 'mobile', 'video_overlay', 'video_component'],
    },
    ebs: {
      enabled: true,
      dirname: 'ebs',
      baseURL: '',
      preflight: {
        allowMethods: ['GET'],
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    },
  },
  moduleDependencies: disableModules,
  setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)

    addPlugin({
      src: resolver.resolve('./runtime/app/plugins/ext-fetch'),
      mode: 'all',
    })

    addTypeTemplate({
      filename: 'types/twitch-ext-fetch.d.ts',
      src: resolver.resolve('./runtime/types/twitch-ext-fetch.d.ts'),
    }, {
      nuxt: true,
    })

    addTypeTemplate({
      filename: 'types/twitch-ext.d.ts',
      src: resolver.resolve('./runtime/types/twitch-ext.d.ts'),
    }, {
      nuxt: true,
      nitro: true,
    })

    addTypeTemplate({
      filename: 'types/twitch-jwt.d.ts',
      src: resolver.resolve('./runtime/types/twitch-jwt.d.ts'),
    }, {
      nitro: true,
    })

    addImportsDir(resolver.resolve('./runtime/app/utils'))

    if (options.ebs && options.ebs.enabled) {
      addServerImportsDir(resolver.resolve('./runtime/server/utils'))

      if (nuxt.options.twitchExt) {
        if (nuxt.options.twitchExt.ebs) {
          options.ebs.preflight = nuxt.options.twitchExt.ebs.preflight ?? options.ebs.preflight
        }
        if (nuxt.options.twitchExt.pages?.prerender) {
          options.pages.prerender = nuxt.options.twitchExt.pages.prerender ?? options.pages.prerender
        }
      }

      const runtimeConfig = nuxt.options.runtimeConfig
      runtimeConfig.twitchExt = defu(runtimeConfig.twitchExt, {
        ebs: options.ebs,
        clientId: '',
        secretKey: '',
      })

      runtimeConfig.public.twitchExt = defu(runtimeConfig.public.twitchExt, {
        ebs: {
          baseURL: options.ebs.baseURL,
        },
      })
    }

    const extensionBuildPaths: string[] = []
    const extensionPages: string[] = []

    // Collect all extension build paths and pages
    nuxt.hooks.hookOnce('pages:extend', (pages) => {
      extensionBuildPaths.push(
        ...pages.filter(page => page.path.startsWith(`/${options.pages.dirname}`)).map(page => page.path),
      )
      extensionPages.push(
        ...extensionBuildPaths
          .map(path => path === `/${options.pages.dirname}` ? options.pages.dirname : path.split(`/${options.pages.dirname}/`)[1])
          .filter((page): page is string => page !== undefined && (options.pages.prerender?.includes(page) ?? false)),
      )
    })

    // Twitch ext options
    if (nuxt.options.envName === 'twitchExt') {
      if (options.ebs && options.ebs.enabled && !options.ebs.baseURL) {
        throw new Error(
          'Missing `twitchExt.ebs.baseURL` config. Set it to the production URL of your hosted Nuxt application so the Twitch Extension can send requests to its backend service.',
        )
      }

      nuxt.options.app.cdnURL = nuxt.options.runtimeConfig.app.cdnURL = './'
      nuxt.options.app.head.script ||= []
      nuxt.options.app.head.script.push({ src: options.helperScript })

      nuxt.options.features.inlineStyles = false
      nuxt.options.experimental.entryImportMap = false
      nuxt.options.experimental.payloadExtraction = false
      if ('renderJsonPayloads' in nuxt.options.experimental) {
        nuxt.options.experimental.renderJsonPayloads = false
      }

      nuxt.options.nitro ||= {}
      nuxt.options.nitro.prerender ||= {}
      nuxt.options.nitro.prerender.autoSubfolderIndex = false

      nuxt.options.prerender ||= {}
      nuxt.options.prerender.crawlLinks = false
      nuxt.options.prerender.ignore ||= []
      nuxt.options.prerender.ignore.push('/200.html', '/404.html')

      if (!nuxt.options.ssr) {
        nuxt.options.prerender.ignore.push('/index.html')
      }

      nuxt.options.vite.build ||= {}
      nuxt.options.vite.build.rolldownOptions ||= {}
      nuxt.options.vite.build.rolldownOptions.output = {
        codeSplitting: {
          groups: [{ name: 'vendor', test: /node_modules[\\/]/ }],
        },
      }

      // Add an empty error component to remove the default Nuxt error page
      nuxt.hook('app:resolve', (app) => {
        app.errorComponent = resolver.resolve('./runtime/app/components/empty-error.vue')
      })

      // Remove all non-extension pages from the Nuxt pages array
      nuxt.hook('pages:extend', (pages) => {
        const extensionBuildPages = pages.filter(page => extensionBuildPaths.includes(page.path))
        for (const page of extensionBuildPages) {
          page.path = page.path.replace(`/${options.pages.dirname}/`, '/')
        }

        pages.splice(0, pages.length,
          ...extensionBuildPages,
        )
      })

      // Prerender extension pages
      nuxt.hook('prerender:routes', ({ routes }) => {
        for (const page of extensionPages) {
          routes.add(`/${page}`)
        }
      })

      nuxt.hook('nitro:build:public-assets', async (nitro) => {
        const files = extensionPages.map(page => page + '.html')

        // Modify the built HTML files to extract the inline Nuxt state into separate files
        for (const file of files) {
          const htmlPath = resolve(nitro.options.output.publicDir, file)
          let html = await readFile(htmlPath, 'utf8')
          const match = html.match(/<script>window\.__NUXT__=.*?<\/script>/s)
          if (!match) continue

          const inlineScript = match[0]
          const scriptContent = inlineScript
            .replace(/^<script>/, '')
            .replace(/<\/script>$/, '')

          const stateFile = file.replace('.html', '-nuxt-state.js')
          const statePath = resolve(nitro.options.output.publicDir, stateFile)

          await writeFile(statePath, scriptContent, 'utf8')

          html = html.replace(
            inlineScript,
            `<script src="./${stateFile}"></script>`,
          )

          await writeFile(htmlPath, html, 'utf8')
        }

        // Create a ZIP archive of the built public assets for the Twitch extension
        const archive = new ZipArchive()
        const archivePath = resolve(nitro.options.output.dir, options.filename)
        const archiveOutput = createWriteStream(archivePath)

        await new Promise<void>((finish, fail) => {
          archiveOutput.once('close', finish)
          archiveOutput.once('error', fail)
          archive.once('error', fail)
          archive.pipe(archiveOutput)
          archive.directory(nitro.options.output.publicDir, false)
          void archive.finalize()
        })
      })
    }

    // Development options
    if (nuxt.options.envName === 'development') {
      nuxt.options.app.head.script ||= []
      nuxt.options.app.head.script.push({ src: options.helperScript })

      // Set up .html route rules for the Twitch extension local testing
      nuxt.hooks.hookOnce('pages:extend', () => {
        const routeRules = useNitro().options.routeRules
        for (const page of extensionPages) {
          routeRules[`/${page}.html`] = { proxy: { to: `/${options.pages.dirname}/${page}` } }
        }
      })
    }

    // Production options
    if (nuxt.options.envName === 'production' && !nuxt.options._prepare) {
      addServerHandler({
        middleware: true,
        handler: resolver.resolve('./runtime/server/middleware/ebs-control-access'),
      })

      // In production, extend the pages to exclude the ones that are part of the Twitch extension.
      nuxt.hook('pages:extend', (pages) => {
        pages.splice(0, pages.length,
          ...pages.filter(page => !extensionPages.map(page => `/${options.pages.dirname}/${page}`).includes(page.path)),
        )
      })
    }
  },
})

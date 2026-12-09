/// <reference types="vite/client" />

// Lingui catalogs imported via @lingui/vite-plugin (see lib/i18n.ts).
declare module '*.po' {
  import type { Messages } from '@lingui/core'
  export const messages: Messages
}

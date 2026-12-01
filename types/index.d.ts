/** Whether the office staff are busy: true while Claude is working. */
export type Working = boolean

declare module 'claude-code' {
  interface PluginState {
    'mayan-office': { working: Shaped<Working> }
  }
}

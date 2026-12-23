/** A place sound can be sent. Songs only name it; the engine owns the real thing. */
export type BackendNode = {
  readonly connect: (dest: BackendNode) => void
  readonly disconnect: (dest?: BackendNode) => void
}

/** The shape every playable part shares, so parts, tracks and layers can nest. */
export type AudioComponent = {
  readonly id: string
  readonly type: string
  readonly connect: (destination: BackendNode) => AudioComponent
  readonly disconnect: () => AudioComponent
  readonly dispose: () => void
}

/** An effect as plain data: its type and its settings. */
export type EffectDescriptor = {
  readonly _type: 'EffectDescriptor'
  readonly effectType: string
  readonly props: Record<string, unknown>
}

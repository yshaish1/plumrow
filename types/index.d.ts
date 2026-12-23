export type Timing = { s: number; e?: number }
export type TurnSummary = {
  ms: number
  files: number
  searches: number
  commands: number
  edits: number
  other: number
  failed: number
  isUntested?: boolean
}

export type Step = {
  id: string
  subject: string
  active: string
  status: 'pending' | 'in_progress' | 'completed'
}

export type Attached = {
  key: string
  images: number
  docs: number
  audio: number
  bytes: number
  names: string[]
}

export type Draft = { images: number; docs: number; files: number }

export type AgentLine = {
  id: string
  type: string
  task: string
  state: 'running' | 'done' | 'failed' | 'stopped'
  start: number
  end?: number
  tokens: number
}

declare module 'claude-code' {
  interface PluginState {
    'plumrow': {
      times: Record<string, Timing>
      now: number
      turns: TurnSummary[]
      steps: Step[]
      attached: Attached[]
      draft: Draft
      tagNames: Record<string, string>
      status: string
      effort: string
      agents: { now: number; rows: AgentLine[] }
    }
  }
}

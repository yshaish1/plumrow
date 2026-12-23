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

export type BuildLine = {
  id: string
  name: string
  what: string
  state: 'running' | 'done' | 'failed' | 'stopped'
  start: number
  end?: number
  percent?: number // from the build's own output
  last?: number // how long the same build took last time, in ms
  code?: string // the exit code of a failed build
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
      builds: { now: number; rows: BuildLine[] }
      agents: { now: number; rows: AgentLine[] }
    }
  }
}

import type { Register } from 'claude-code'

import { agentsBand } from './agents'
import { buildsBand } from './builds'
import { smart } from './smart'
import { status } from './status'
import { tasks } from './tasks'

export const register: Register = (on, options) => {
  buildsBand(on, options) // first: the builds go above the agents
  agentsBand(on, options) // before tasks: it wraps the attachments row in the same band
  tasks(on, options)
  status(on, options)
  smart(on, options)
}

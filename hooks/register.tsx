import type { Register } from 'claude-code'

import { agentsBand } from './agents'
import { smart } from './smart'
import { status } from './status'
import { tasks } from './tasks'

export const register: Register = (on, options) => {
  agentsBand(on, options) // before tasks: it wraps the attachments row in the same band
  tasks(on, options)
  status(on, options)
  smart(on, options)
}

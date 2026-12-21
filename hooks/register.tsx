import type { Register } from 'claude-code'

import { smart } from './smart'
import { status } from './status'
import { tasks } from './tasks'

export const register: Register = (on, options) => {
  tasks(on, options)
  status(on, options)
  smart(on, options)
}

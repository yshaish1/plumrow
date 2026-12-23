// What counts as code, as a check, and as the same failure again. No engine calls here.

const CODE = /\.(tsx?|jsx?|[mc][jt]s|py|rb|go|rs|java|kts?|swift|m|mm|c|h|cc|cpp|hpp|cs|php|scala|dart|lua|exs?|zig|sh|bash|zsh|sql|vue|svelte|s?css|gradle|ipynb)$/i

export const isCode = (path: string, root: string): boolean =>
  CODE.test(path) && (!path.startsWith('/') || path.startsWith(root + '/'))

const WORD = '(?:test|spec|check|build|lint|typecheck|type-check|tsc|verify|e2e)'
export const PREFIX = '^(?:\\w+=\\S* |time |(?:npx|bunx)(?: -\\S+)* |(?:pnpm exec|uv run|poetry run|bundle exec) )*'
const CHECKS = [
  `(?:npm|pnpm|yarn|bun)(?: run)? (?:t\\b|\\S*${WORD})`,
  '(?:pytest|py\\.test|jest|vitest|mocha|ava|tsc|vue-tsc|eslint|biome|ruff|mypy|pyright|rspec|phpunit|tox|nox|playwright test|cypress run|xcodebuild|shellcheck|bats|ctest)\\b',
  'python[\\d.]* -m (?:pytest|unittest|mypy|py_compile|compileall)\\b',
  '(?:python[\\d.]*|node|bun|deno run|bash|sh|ruby) (?:-\\S+ )*\\S*(?:test|spec|check)\\S*\\.\\w+',
  'node --test\\b', '(?:ba|z)?sh -n ', 'node --check\\b',
  '(?:cargo|go|swift|dotnet|flutter|dart|mix|deno|zig) (?:test|build|check|vet|clippy|analyze)\\b',
  `(?:make|just|task|rake|bazel) \\S*${WORD}`,
  '(?:\\./)?(?:gradlew?|mvnw?)\\b', 'cmake --build\\b', 'claude plugin (?:validate|test)\\b',
].map(one => new RegExp(`${PREFIX}(?:${one})`))

// The simple commands of a shell line, without here-documents and redirections.
export const parts = (command: string): string[] =>
  command.replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\s*\1\b/g, ' ').split(/&&|\|\||[;|\n]/)
    .map(part => part.replace(/^[\s({]+/, '').replace(/\s*\d?>.*$/, '').trim())

/** The check a shell command runs ("npm test"), or ''. */
export function checkIn(command: string): string {
  const one = parts(command).find(part => CHECKS.some(check => check.test(part)))
  return one?.slice(0, 80) ?? ''
}

/** "42 passed, 1 failed" counts in a test run's output. */
export function counts(out: string): { passed: string; failed: string } {
  const passed = out.match(/(\d+)\s+(?:passed|passing|tests? passed)/i)?.[1] ?? ''
  const failed = out.match(/(\d+)\s+(?:failed|failing)/i)?.[1] ?? ''
  return { passed, failed: failed === '0' ? '' : failed }
}

const steady = (text: string): string =>
  text.replace(/\x1b\[[\d;]*m/g, '').replace(/\/(?:private\/)?(?:tmp|var)\/\S+/g, '~').replace(/0x[\da-f]+/gi, '#')
    .replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()

/** The command without what doesn't change its outcome, such as "| tail -20". */
export const sameCommand = (command: string): string =>
  steady(command.replace(/\s*(?:2>&1)?\s*\|\s*(?:tail|head)\b[^|&;]*$/, '').replace(/\s*2>&1\s*$/, ''))

/** Equal for two errors that differ only in numbers, times and temporary paths. */
export const sameError = (text: string): string => steady(text).slice(-1500)

/** The check a project offers, from its files; '' when it has none. */
export function projectCheck(names: ReadonlySet<string>, files: Record<string, string>): string {
  if (files['package.json']) {
    try {
      const scripts: Record<string, string> = JSON.parse(files['package.json']).scripts ?? {}
      const run = names.has('pnpm-lock.yaml') ? 'pnpm' : names.has('yarn.lock') ? 'yarn' : /^bun\.lockb?$/m.test([...names].join('\n')) ? 'bun' : 'npm'
      for (const one of ['test', 'typecheck', 'type-check', 'check', 'lint', 'build']) {
        if (scripts[one] && !/no test specified/.test(scripts[one])) return `${run} run ${one}`
      }
    } catch { /* not JSON: no scripts */ }
  }
  if (names.has('Cargo.toml')) return 'cargo test'
  if (names.has('go.mod')) return 'go test ./...'
  if (/^test:/m.test(files['Makefile'] ?? '')) return 'make test'
  if (names.has('pytest.ini') || /\[tool\.pytest/.test(files['pyproject.toml'] ?? '')) return 'pytest'
  if (names.has('tests/*.py')) return 'python3 -m unittest discover tests'
  return ''
}

// What counts as a build, what to call it, and how far along its output says it is. No engine calls here.

import { PREFIX, parts, sameCommand } from './checks'

const BUILDS = [
  '(?:npm|pnpm|yarn|bun)(?: -\\S+(?: [^-\\s]\\S*)?)*?(?: run)? (?:\\S*:)?build\\b',
  '(?:next|vite|astro|nuxt|nuxi|ng|remix|webpack|parcel|turbo|turbo run|nx|expo|eas|vercel|poetry|uv|hatch|bazel|zig|cargo|go|swift|flutter|dotnet|docker|docker buildx|docker compose|podman) build\\b',
  '(?:webpack|rollup|electron-builder|ninja)(?: -|$)', 'dotnet publish\\b', 'python[\\d.]* -m build\\b', 'cmake --build\\b',
  'xcodebuild\\b(?!.* (?:test|test-without-building|clean$|-list|-version|-showsdks|-showdestinations|-showBuildSettings)\\b)',
  'gradlew?\\b.*?[ :](?:assemble|bundle|build|install)\\w*', 'mvnw?\\b.* (?:compile|package|install|verify)\\b',
  '(?:make|just|task|rake)(?: -\\S+)*(?: (?:all|\\S*build\\S*)|$)',
  '\\S+ .*-batchmode\\b.*(?:-buildTarget|-executeMethod \\S*[Bb]uild|-build\\w+Player)', // Unity, often as "$UNITY"
  '(?:(?:ba|z)?sh |python[\\d.]* |node |bun )?\\S*build[\\w-]*\\.(?:sh|py|m?js|ts)\\b',
].map(one => new RegExp(`${PREFIX}(?:\\S*/)?(?:${one})`))

export type Build = {
  name: string // "webapp"
  what: string // "npm run build"
  key: string // the same for the same build of the same project
}

const base = (path: string): string => path.replace(/\/+$/, '').split('/').pop() ?? ''

/** The build a shell command runs, or undefined. */
export function buildIn(command: string, cwd: string): Build | undefined {
  // a separator inside quotes doesn't end a command
  const flat = command.replace(/(["'])((?:(?!\1)[^\\\n]|\\.)*)\1/g, (_, q: string, text: string) => q + text.replace(/[;|&]/g, ' ') + q)
  let folder = cwd
  for (const part of parts(flat)) {
    const to = part.match(/^cd (?:"([^"]+)"|'([^']+)'|(\S+))$/)
    const dir = to?.[1] ?? to?.[2] ?? to?.[3] ?? ''
    if (dir && !/^[-$.]/.test(dir)) folder = /^[/~]/.test(dir) ? dir : `${folder}/${dir}`
    if (!BUILDS.some(build => build.test(part))) continue

    const flag = (names: string): string => {
      const m = part.match(new RegExp(` (?:${names})[ =](?:"([^"]+)"|'([^']+)'|([^\\s"']+))`))
      const value = base(m?.[1] ?? m?.[2] ?? m?.[3] ?? '')
      return /^\.*$|\$/.test(value) ? '' : value
    }
    const isUnity = / -batchmode\b/.test(part)
    const tool = part.replace(new RegExp(PREFIX), '')
    const words = tool.split(' ')
    const end = words.findIndex(word => /^[-"'$]/.test(word))
    const named =
      isUnity ? flag('-projectPath')
      : /^\S*xcodebuild/.test(tool) ? flag('-scheme')
      : /^(?:docker|podman)/.test(tool) ? flag('-t|--tag').replace(/:.*/, '')
      : /^(?:cargo|pnpm|npm|turbo|swift)/.test(tool) ? flag('-p|--package|--filter|-F|-w|--workspace|--bin|--product')
      : ''
    return {
      name: named || base(folder) || 'build',
      what: isUnity ? `Unity ${flag('-buildTarget')}`.trim()
        : [base(words[0]!), ...words.slice(1, end < 0 ? 3 : Math.max(1, Math.min(end, 3)))].join(' '),
      key: `${folder} ${sameCommand(part)}`.slice(0, 300),
    }
  }
  return undefined
}

const lines = (out: string): string[] => out.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '').split(/[\r\n]+/)

/** The percent the newest progress in a build's output says, or undefined. */
export function percentIn(out: string): number | undefined {
  for (const line of lines(out).reverse()) {
    const step = line.match(/^\s*(?:#\d+ )?\[\s*(\d+)\/(\d+)\]/) // ninja, swift, docker: "[34/120]"
      ?? line.match(/^\s*Building \[[=> ]*\] (\d+)\/(\d+)/) // cargo
    const pct = line.match(/^\s*(?:\[\s*|<[-=]+> ?)?(\d{1,3})%(?:\]| )/) // cmake "[ 58%]", gradle "<==--> 58%", webpack "58% "
    const n = step ? (100 * Number(step[1])) / Number(step[2]) : pct ? Number(pct[1]) : NaN
    if (n >= 0 && n <= 100) return Math.min(99, Math.floor(n)) // still running, so not done
  }
  return undefined
}

/** The output says the build failed, even when the exit code doesn't: "xcodebuild | tail" exits 0. */
export const saysFailed = (out: string): boolean =>
  lines(out).some(line => /^\s*(?:\*\* \w+ FAILED \*\*|BUILD FAILED\b|FAILURE: Build failed|error: could not compile|Failed to compile|npm (?:ERR!|error) code|ELIFECYCLE\b)/.test(line))

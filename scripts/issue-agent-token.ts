// Issue a one-year MCP token for an existing contributor. The token is saved only
// in the owner's file. The database holds its hash.
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { executeD1, importD1 } from './d1'

const PERSON_ID = /^[a-zA-Z0-9_-]{1,64}$/
const TOKEN_LIFE = 365 * 24 * 60 * 60 * 1000

export const USAGE = 'usage: bun scripts/issue-agent-token.ts --local|--remote --person <id> --out <file> [--moderator]'

export type ParsedArgs = {
  where: '--local' | '--remote'
  person: string
  out: string
  moderator: boolean
}

export function parseIssueTokenArgs(args: readonly string[]): ParsedArgs {
  let where: '--local' | '--remote' | null = null
  let person: string | null = null
  let out: string | null = null
  let moderator = false

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--local' || arg === '--remote') {
      if (where) throw new Error(USAGE)
      where = arg
    } else if (arg === '--moderator') {
      if (moderator) throw new Error(USAGE)
      moderator = true
    } else if (arg === '--person') {
      if (person !== null || i + 1 >= args.length || args[i + 1].startsWith('--')) throw new Error(USAGE)
      person = args[++i].trim()
    } else if (arg === '--out') {
      if (out !== null || i + 1 >= args.length || args[i + 1].startsWith('--')) throw new Error(USAGE)
      out = args[++i]
    } else {
      throw new Error(USAGE)
    }
  }

  if (!where || !out || !person || !PERSON_ID.test(person)) throw new Error(USAGE)
  return { where, person, out, moderator }
}

const sqlLiteral = (text: string) => `CAST(X'${Buffer.from(text).toString('hex')}' AS TEXT)`
const hex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('')

export type ExistingPersonRow = {
  id: string
  name: string
  role: string
  banned_at: string | null
  merged_into: string | null
  atlas_sub: string | null
  agent: number
}

export function validateExistingPerson(id: string, row: ExistingPersonRow | undefined) {
  if (!row || row.id !== id) throw new Error(`Person ${id} does not exist.`)
  if (row.merged_into !== null) throw new Error(`Person ${id} was merged into ${row.merged_into}. Use --person ${row.merged_into}.`)
  if (row.banned_at !== null) throw new Error(`Person ${id} is banned and cannot be issued a token.`)
  if (row.agent !== 0) throw new Error(`Person ${id} is an agent. Use the human owner's id.`)
  if (!row.atlas_sub?.trim()) throw new Error(`Person ${id} is an anonymous browser account and cannot be issued an agent token.`)
  return { ...row, atlas_sub: row.atlas_sub }
}

export function buildIssueTokenSql(options: {
  owner: ReturnType<typeof validateExistingPerson>
  client: string
  token: string
  at: string
  moderator: boolean
}): string {
  const { owner, client, token, at, moderator } = options
  const tokenHash = createHash('sha256').update(token).digest('hex')
  // Recheck the same sign-in at write time. If the owner is no longer eligible,
  // no client is created and the token's required person column fails closed.
  const eligible = `id = ${sqlLiteral(owner.id)} AND atlas_sub = ${sqlLiteral(owner.atlas_sub)} AND trim(atlas_sub) <> '' AND agent = 0 AND merged_into IS NULL AND banned_at IS NULL`
  const statements = [
    `INSERT INTO agent_clients(id, name, redirect_uris, created_at, used_at)
     SELECT ${sqlLiteral(client)}, name, '[]', ${sqlLiteral(at)}, ${sqlLiteral(at)} FROM people WHERE ${eligible};`,
    `INSERT INTO agent_tokens(token_hash, client, person, created_at)
     VALUES(${sqlLiteral(tokenHash)}, ${sqlLiteral(client)}, (SELECT id FROM people WHERE ${eligible}), ${sqlLiteral(at)});`,
  ]
  if (moderator) statements.push(`UPDATE people SET role = 'moderator' WHERE ${eligible};`)
  return statements.join('\n')
}

function lookupExistingPerson(where: '--local' | '--remote', id: string) {
  const stdout = executeD1(where, '--json', '--command', `SELECT id, name, role, banned_at, merged_into, atlas_sub, agent FROM people WHERE id = ${sqlLiteral(id)}`)
  const parsed = JSON.parse(stdout) as { results?: ExistingPersonRow[] }[]
  return validateExistingPerson(id, parsed[0]?.results?.[0])
}

if (import.meta.main) {
  const parsed = parseIssueTokenArgs(process.argv.slice(2))
  if (existsSync(parsed.out)) throw new Error(`${parsed.out} exists already. Choose a new token file.`)

  const owner = lookupExistingPerson(parsed.where, parsed.person)
  const role = parsed.moderator ? 'moderator' : owner.role
  const token = hex(32)
  const client = crypto.randomUUID()
  const at = new Date().toISOString()

  // Create the file first so every valid token has an owner-readable copy.
  writeFileSync(parsed.out, `${token}\n`, { mode: 0o600, flag: 'wx' })
  importD1(parsed.where, buildIssueTokenSql({ owner, client, token, at, moderator: parsed.moderator }))

  console.log(JSON.stringify({ person: owner.id, name: owner.name, role, client, token_file: parsed.out, expires_at: new Date(Date.parse(at) + TOKEN_LIFE).toISOString() }, null, 2))
}

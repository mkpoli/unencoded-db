import { expect, test } from 'bun:test'
import { tokenPerson } from '$lib/server/agents'
import { openTestDb } from '$lib/server/testdb'
import { buildIssueTokenSql, parseIssueTokenArgs, validateExistingPerson } from '../../scripts/issue-agent-token'

test('the CLI requires exactly one existing owner and rejects --name', () => {
  expect(parseIssueTokenArgs(['--local', '--person', 'abc123', '--out', '/tmp/tok'])).toEqual({
    where: '--local', person: 'abc123', out: '/tmp/tok', moderator: false,
  })
  expect(parseIssueTokenArgs(['--remote', '--person', 'abc123', '--out', '/tmp/tok', '--moderator'])).toEqual({
    where: '--remote', person: 'abc123', out: '/tmp/tok', moderator: true,
  })

  for (const bad of [
    [],
    ['--local', '--remote', '--person', 'p1', '--out', '/tmp/x'],
    ['--local', '--name', 'Bot', '--out', '/tmp/x'],
    ['--local', '--name', 'Bot', '--person', 'p1', '--out', '/tmp/x'],
    ['--local', '--person', 'p1', '--person', 'p2', '--out', '/tmp/x'],
    ['--local', '--out', '/tmp/x'],
    ['--local', '--person', 'bad id!', '--out', '/tmp/x'],
    ['--local', '--person', 'p1', '--out', '/tmp/x', '--unknown'],
    ['--local', '--person', 'p1', '--out', '/tmp/x', '--moderator', '--moderator'],
    ['--local', '--person', '--out', '/tmp/x'],
  ]) {
    expect(() => parseIssueTokenArgs(bad)).toThrow()
  }
})

const person = {
  id: 'p1', name: "O'Neil", role: 'member', banned_at: null, merged_into: null, atlas_sub: 'sub1', agent: 0,
}

test('only active signed-in humans can own agent tokens', () => {
  expect(() => validateExistingPerson('p1', undefined)).toThrow('does not exist')
  expect(() => validateExistingPerson('p1', { ...person, merged_into: 'p2' })).toThrow('merged into p2')
  expect(() => validateExistingPerson('p1', { ...person, banned_at: '2026-11-01' })).toThrow('banned')
  expect(() => validateExistingPerson('p1', { ...person, atlas_sub: null })).toThrow('anonymous browser')
  expect(() => validateExistingPerson('p1', { ...person, atlas_sub: ' ' })).toThrow('anonymous browser')
  expect(() => validateExistingPerson('p1', { ...person, agent: 1 })).toThrow('is an agent')
  expect(() => validateExistingPerson('p1', { ...person, agent: 1, atlas_sub: null })).toThrow('is an agent')
  expect(validateExistingPerson('p1', person)).toEqual(person)
})

function setup() {
  const { db, raw } = openTestDb()
  const at = new Date().toISOString()
  raw.query('INSERT INTO people(id, name, atlas_sub, created_at) VALUES(?,?,?,?)').run(person.id, person.name, person.atlas_sub, at)
  const owner = validateExistingPerson(person.id, person)
  const issue = (token: string, moderator: boolean) => buildIssueTokenSql({ owner, client: crypto.randomUUID(), token, at, moderator })
  return { db, raw, issue }
}

test('token issuance and promotion preserve the human owner', async () => {
  const { db, raw, issue } = setup()
  raw.exec(issue('tok-member', false))
  expect(await tokenPerson(db, 'tok-member')).toMatchObject({ id: person.id, name: person.name, moderator: false, banned: false })
  raw.exec(issue('tok-promoted', true))
  expect(await tokenPerson(db, 'tok-promoted')).toMatchObject({ id: person.id, name: person.name, moderator: true, banned: false })
  expect(raw.query('SELECT COUNT(*) AS n FROM people').get()).toEqual({ n: 1 })
})

test('an owner change after lookup prevents token issuance and promotion', () => {
  for (const change of [
    "UPDATE people SET atlas_sub = 'different' WHERE id = 'p1'",
    "UPDATE people SET atlas_sub = NULL WHERE id = 'p1'",
    "UPDATE people SET banned_at = '2026-12-01' WHERE id = 'p1'",
    "UPDATE people SET agent = 1 WHERE id = 'p1'",
    "UPDATE people SET merged_into = 'p2' WHERE id = 'p1'",
    "DELETE FROM people WHERE id = 'p1'",
  ]) {
    const { raw, issue } = setup()
    const sql = issue('stale', true)
    raw.exec("INSERT INTO people(id, name, created_at) VALUES ('p2', 'Other', '2026-12-01')")
    raw.exec(change)
    expect(() => {
      for (const statement of sql.split(';')) if (statement.trim()) raw.query(statement).run()
    }).toThrow('NOT NULL')
    expect(raw.query('SELECT 1 FROM agent_tokens').get()).toBeNull()
    expect(raw.query('SELECT 1 FROM agent_clients').get()).toBeNull()
    expect(raw.query("SELECT 1 FROM people WHERE role = 'moderator'").get()).toBeNull()
  }
})

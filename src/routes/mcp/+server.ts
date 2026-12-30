// The Model Context Protocol endpoint: an agent connects here to search the records, add characters and
// sightings, and edit them. It speaks the Streamable HTTP transport without a stream, so each POST is one
// JSON-RPC message answered with one JSON body (https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
//
// Read-only tools work without sign-in. Write tools require an OAuth bearer token (`$lib/server/agents`)
// so every agent edit is attributed to the person who authorized it; unauthenticated write calls receive
// HTTP 401 with `WWW-Authenticate: Bearer resource_metadata="..."` to trigger client OAuth sign-in.
import { json } from '@sveltejs/kit'
import { LOCALE_COOKIE, negotiate } from '$lib/i18n'
import { resourceMetadata } from '$lib/server/agents'
import { BUSY_SECONDS, busyReply, isBusy, retryBusy } from '$lib/server/busy'
import { tagList } from '$lib/server/tags'
import { env } from '$lib/server/guard'
import { AGENT_SESSION, newSessionToken } from '$lib/server/people'
import { MCP_PROTOCOL_VERSIONS, MCP_SERVER } from './_meta.server'
import { callTool, INSTRUCTIONS, isModerator, isWriteTool, toolList } from './_tools.server'
import type { RequestHandler } from './$types'

// Newest first. A client that asks for another revision is answered with the newest.
const VERSIONS: readonly string[] = MCP_PROTOCOL_VERSIONS
const SERVER = MCP_SERVER

const PARSE_ERROR = -32700, INVALID_REQUEST = -32600, METHOD_NOT_FOUND = -32601, INVALID_PARAMS = -32602, INTERNAL_ERROR = -32603
type Id = string | number | null
const failure = (id: Id, code: number, message: string, status = 200) => json({ jsonrpc: '2.0', id, error: { code, message } }, { status })
const reply = (id: Id, result: unknown, headers?: HeadersInit) => json({ jsonrpc: '2.0', id, result }, { headers })
const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// True when a browser asks for HTML and not an SSE stream.
const QVALUE = /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i
function wantsHtml(accept: string | null) {
  if (!accept) return false
  let html = false
  for (const part of accept.split(',')) {
    const [rawType, ...params] = part.split(';')
    const type = rawType.trim().toLowerCase()
    if (type !== 'text/html' && type !== 'text/event-stream') continue
    const qParam = params.map(param => param.trim()).find(param => /^q=/i.test(param))
    let q = 1
    if (qParam) {
      const match = QVALUE.exec(qParam)
      if (!match) continue
      q = Number(match[1])
    }
    if (q <= 0) continue
    if (type === 'text/event-stream') return false
    html = true
  }
  return html
}

export const GET: RequestHandler = ({ request, cookies }) => {
  if (wantsHtml(request.headers.get('accept'))) {
    const locale = negotiate(cookies.get(LOCALE_COOKIE), request.headers.get('accept-language'))
    return new Response(null, {
      status: 302,
      headers: {
        location: `/${locale}/mcp`,
        vary: 'Accept, Accept-Language, Cookie',
        'cache-control': 'private, no-store',
      },
    })
  }
  return new Response(null, { status: 405, headers: { allow: 'POST', vary: 'Accept' } })
}

export const POST: RequestHandler = async (event) => {
  const { headers } = event.request
  // A page of another site must not post here from a visitor's browser. A JSON body needs a preflight this
  // endpoint never grants, and a body sent as anything else is refused.
  const origin = headers.get('origin')
  if (origin && origin !== event.url.origin) return failure(null, INVALID_REQUEST, 'Forbidden origin', 403)
  if (!/^application\/json\s*(;|$)/i.test(headers.get('content-type') ?? '')) return failure(null, INVALID_REQUEST, 'Send application/json', 415)
  // A token that names no one is refused, with where to sign in again, and never read as an anonymous caller.
  if (headers.has('authorization') && !event.locals.person) {
    return json({ jsonrpc: '2.0', id: null, error: { code: INVALID_REQUEST, message: 'Invalid or expired token' } }, { status: 401, headers: { 'www-authenticate': `Bearer error="invalid_token", resource_metadata="${resourceMetadata(event)}"` } })
  }
  const version = headers.get('mcp-protocol-version')
  if (version && !VERSIONS.includes(version)) return failure(null, INVALID_REQUEST, `Unsupported protocol version: ${version}`, 400)

  let message: unknown
  try { message = await event.request.json() } catch { return failure(null, PARSE_ERROR, 'Parse error', 400) }
  // One message a request. Each write is charged to the rate limit as a request of its own.
  if (!plain(message) || message.jsonrpc !== '2.0') return failure(null, INVALID_REQUEST, 'Send one JSON-RPC 2.0 message', 400)
  const { method } = message
  const id = typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null
  // A notification, or an answer to a request this server never makes.
  if (typeof method !== 'string' || id === null) return new Response(null, { status: 202 })
  const params = plain(message.params) ? message.params : {}

  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion
      return reply(id, {
        protocolVersion: typeof asked === 'string' && VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      }, { [AGENT_SESSION]: newSessionToken() })
    }
    case 'ping': return reply(id, {})
    case 'tools/list': {
      try {
        const tags = await retryBusy(() => tagList(env(event).DB))
        return reply(id, { tools: toolList(tags.map(tag => tag.name), isModerator(event)) })
      } catch (cause) {
        if (!isBusy(cause)) throw cause
        console.warn('mcp busy: tools/list')
        return busyReply(id)
      }
    }
    case 'tools/call': {
      if (isWriteTool(params.name) && (!headers.has('authorization') || !event.locals.person)) {
        return json({ jsonrpc: '2.0', id, error: { code: INVALID_REQUEST, message: 'Authentication required for write tools' } }, {
          status: 401,
          headers: { 'www-authenticate': `Bearer resource_metadata="${resourceMetadata(event)}"` },
        })
      }
      try {
        const call = () => callTool(event, params.name, params.arguments)
        const result = isWriteTool(params.name) ? await call() : await retryBusy(call)
        return result ? reply(id, result) : failure(id, INVALID_PARAMS, `Unknown tool: ${String(params.name)}`)
      } catch (cause) {
        if (isBusy(cause)) {
          console.warn('mcp busy:', params.name)
          const next = isWriteTool(params.name) ? `The change may already be saved: in ${BUSY_SECONDS} seconds, look for it before sending it again.` : `Try again in ${BUSY_SECONDS} seconds.`
          return reply(id, { content: [{ type: 'text', text: `The database is busy. ${next}` }], isError: true })
        }
        console.error('mcp tool failed', params.name, cause)
        return failure(id, INTERNAL_ERROR, 'Internal error')
      }
    }
    default: return failure(id, METHOD_NOT_FOUND, `Method not found: ${method}`)
  }
}

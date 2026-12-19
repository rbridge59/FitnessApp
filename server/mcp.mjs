// A small Model Context Protocol server (Streamable HTTP, JSON replies, no sessions) so Claude can read
// and log your Pulse data. One POST per JSON-RPC message or batch. Tools come from extras.mjs and follow
// the person's feature switches: a switched-off feature's tools are not offered.

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = 'Pulse is the user\'s own fitness and health app (UK, metric units, British English). Use get_overview first for "how am I doing" questions. Logging tools change their real data: confirm amounts that you had to guess. Health data is personal; do not repeat it outside this conversation. The app is not a doctor: point to a GP, NHS 111 or 999 for anything worrying.';

const err = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const ok = (id, result) => ({ jsonrpc: '2.0', id, result });

/** Light check of tool arguments against the JSON schema: required keys and basic types. */
export function checkArgs(schema, args) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  for (const k of schema?.required ?? []) if (a[k] === undefined || a[k] === null || a[k] === '') return `Missing "${k}"`;
  for (const [k, v] of Object.entries(a)) {
    const p = schema?.properties?.[k];
    if (!p) continue;
    const t = Array.isArray(p.type) ? p.type : [p.type];
    const actual = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v;
    if (p.type && !t.includes(actual) && !(actual === 'integer' && t.includes('number'))) return `"${k}" should be ${t.join(' or ')}`;
    if (p.enum && !p.enum.includes(v)) return `"${k}" should be one of ${p.enum.join(', ')}`;
  }
  return null;
}

/**
 * tools: [{ name, title, description, inputSchema, feature?, readOnly?, run(args) }]
 * featureOn: (id) => boolean
 */
export async function handleRpc(msg, { tools, featureOn = () => true, serverInfo = { name: 'pulse-fitness', version: '1.0.0' } }) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return err(msg?.id, -32600, 'Invalid request');
  const isNote = msg.id === undefined;
  if (isNote) return null; // notifications/initialized and friends need no reply
  const visible = tools.filter((t) => !t.feature || featureOn(t.feature));
  switch (msg.method) {
    case 'initialize': {
      const want = msg.params?.protocolVersion;
      return ok(msg.id, { protocolVersion: PROTOCOL_VERSIONS.includes(want) ? want : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo, instructions: INSTRUCTIONS });
    }
    case 'ping': return ok(msg.id, {});
    case 'tools/list':
      return ok(msg.id, { tools: visible.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema ?? { type: 'object', properties: {} }, annotations: { readOnlyHint: !!t.readOnly, destructiveHint: false, openWorldHint: false } })) });
    case 'tools/call': {
      const t = visible.find((x) => x.name === msg.params?.name);
      if (!t) return err(msg.id, -32602, `Unknown tool: ${msg.params?.name}`);
      const bad = checkArgs(t.inputSchema, msg.params?.arguments);
      if (bad) return ok(msg.id, { content: [{ type: 'text', text: bad }], isError: true });
      try {
        const out = await t.run(msg.params?.arguments ?? {});
        const text = typeof out === 'string' ? out : JSON.stringify(out, null, 1);
        return ok(msg.id, { content: [{ type: 'text', text }], ...(out && typeof out === 'object' && !Array.isArray(out) ? { structuredContent: out } : {}) });
      } catch (e) {
        return ok(msg.id, { content: [{ type: 'text', text: e.message || 'Something went wrong' }], isError: true });
      }
    }
    case 'resources/list': return ok(msg.id, { resources: [] });
    case 'prompts/list': return ok(msg.id, { prompts: [] });
    default: return err(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

/** Handle one HTTP request body (a message or a batch). Returns [status, body|null]. */
export async function handleBody(body, opts) {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleRpc(m, opts)))).filter(Boolean);
    return out.length ? [200, out] : [202, null];
  }
  const r = await handleRpc(body, opts);
  return r ? [200, r] : [202, null];
}

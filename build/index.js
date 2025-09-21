import 'dotenv/config';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
// Constants derived from MCP_NAME or default
const CANONICAL_ID = (process.env.MCP_NAME ?? 'earch-mcp').trim();
// JSON Schemas for tool inputs
const webSearchSchema = {
    type: 'object',
    properties: {
        q: { type: 'string', minLength: 1 },
        count: { type: 'integer', minimum: 1, maximum: 50 },
        country: { type: 'string' },
        safesearch: { enum: ['off', 'moderate', 'strict'] },
        freshness: { enum: ['pd', 'pw', 'pm', 'py'] },
    },
    required: ['q'],
    additionalProperties: false,
};
const idsArraySchema = {
    type: 'object',
    properties: {
        ids: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            maxItems: 20,
        },
    },
    required: ['ids'],
    additionalProperties: false,
};
const richCallbackSchema = {
    type: 'object',
    properties: { q: { type: 'string', minLength: 1 } },
    required: ['q'],
    additionalProperties: false,
};
// Utility fetch wrapper
async function braveGet(url, params) {
    const apiKey = process.env.EARCH_MCP_API_KEY || process.env.BRAVE_API_KEY || process.env.BRAVE_SEARCH_API_KEY;
    if (!apiKey) {
        throw new Error('Missing API key. Set EARCH_MCP_API_KEY or BRAVE_API_KEY.');
    }
    const headers = {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': apiKey,
    };
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
        if (v === undefined)
            continue;
        usp.set(k, String(v));
    }
    const endpoint = `${url}?${usp.toString()}`;
    const res = await fetch(endpoint, { headers });
    if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Brave API error ${res.status}: ${body}`);
    }
    return res.json();
}
// Tools definitions
const tools = [
    {
        name: 'web.search',
        description: 'Brave Web Search: returns results for query q',
        inputSchema: webSearchSchema,
        async handler({ input }) {
            const p = input;
            const data = await braveGet('https://api.search.brave.com/res/v1/web/search', {
                q: p.q,
                count: p.count,
                country: p.country,
                safesearch: p.safesearch,
                freshness: p.freshness,
            });
            return { content: [{ type: 'json', json: data }] };
        },
    },
    {
        name: 'local.pois',
        description: 'Brave Local Search POIs: fetch extra info for up to 20 location ids',
        inputSchema: idsArraySchema,
        async handler({ input }) {
            const p = input;
            const usp = new URLSearchParams();
            for (const id of p.ids)
                usp.append('ids', id);
            const data = await braveGet('https://api.search.brave.com/res/v1/local/pois', Object.fromEntries(usp.entries()));
            return { content: [{ type: 'json', json: data }] };
        },
    },
    {
        name: 'local.descriptions',
        description: 'Brave Local Search AI descriptions: fetch descriptions for up to 20 location ids',
        inputSchema: idsArraySchema,
        async handler({ input }) {
            const p = input;
            const usp = new URLSearchParams();
            for (const id of p.ids)
                usp.append('ids', id);
            const data = await braveGet('https://api.search.brave.com/res/v1/local/descriptions', Object.fromEntries(usp.entries()));
            return { content: [{ type: 'json', json: data }] };
        },
    },
    {
        name: 'web.rich',
        description: 'Brave Rich Search via callback flow. First enables rich callback, then fetches rich data',
        inputSchema: richCallbackSchema,
        async handler({ input }) {
            const p = input;
            const first = await braveGet('https://api.search.brave.com/res/v1/web/search', {
                q: p.q,
                enable_rich_callback: 1,
            });
            const callbackKey = first?.rich?.hint?.callback_key;
            if (!callbackKey) {
                return { content: [{ type: 'text', text: 'No rich results available for this query.' }] };
            }
            const rich = await braveGet('https://api.search.brave.com/res/v1/web/rich', {
                callback_key: callbackKey,
            });
            return { content: [{ type: 'json', json: { hint: first?.rich?.hint, rich } }] };
        },
    },
];
async function main() {
    const server = new Server({ name: CANONICAL_ID, version: '0.1.0' });
    for (const t of tools)
        server.tool(t);
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`[${CANONICAL_ID}] MCP server started on STDIO`);
}
main().catch((err) => {
    console.error(err);
    process.exit(1);
});

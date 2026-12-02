#!/usr/bin/env node
/**
 * @buddygeo/mcp-server
 *
 * Zero-dependency Model Context Protocol (MCP) stdio server for BuddyGeo.
 * Exposes 11 verified spatial & AI tools (Cascade AI messy-address repair,
 * Natural Language Spatial Q&A, forward/reverse geocoding, Valhalla routing,
 * isochrones, travel-time matrices, PostGIS nearby places, batch jobs, and usage).
 *
 * Environment variables:
 *   BUDDYGEO_API_KEY  (required) Workspace API key from https://www.buddygeo.com/dashboard/keys
 *   BUDDYGEO_API_URL  (optional) Defaults to https://www.buddygeo.com
 */

import { randomUUID } from 'node:crypto';
import readline from 'node:readline';

const SERVER_INFO = {
  name: '@buddygeo/mcp-server',
  version: '1.3.3',
};

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];
const API_BASE = (
  process.env.BUDDYGEO_API_URL || 'https://www.buddygeo.com'
).replace(/\/+$/, '');

function getApiKey() {
  const key = (process.env.BUDDYGEO_API_KEY || '').trim();
  if (!key) {
    throw new Error(
      'BUDDYGEO_API_KEY is not set. Create a free API key (2,500 credits/month) at https://www.buddygeo.com/dashboard/keys',
    );
  }
  return key;
}

const TOOLS = [
  {
    name: 'buddygeo_clean_geocode',
    title: 'Clean & Geocode Messy Address',
    description:
      'Repair and deterministically geocode messy real-world addresses containing delivery notes, recipient names, buzzer codes, phone numbers, typos, or landmark cues. Returns verified WGS84 coordinates plus structured extracted delivery notes.',
    annotations: {
      title: 'Clean & Geocode Messy Address',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        q: {
          type: 'string',
          description:
            'Raw messy address string, e.g. "Attn: Sarah, Unit 4B behind blue gate, 290 bremnr blvd tornto ON M5V3L9, ring #12".',
        },
        country: {
          type: 'string',
          description: 'Optional ISO 3166-1 alpha-2 country hint (e.g. "ca", "us").',
        },
        language: {
          type: 'string',
          description: 'Optional BCP 47 language code (default "en").',
        },
        return_notes: {
          type: 'boolean',
          description:
            'Whether to include extracted delivery notes/unit/buzzer (default true).',
        },
      },
      required: ['q'],
    },
  },
  {
    name: 'buddygeo_ask',
    title: 'Ask Spatial Question',
    description:
      'Ask a plain-English spatial question across addresses, coordinates, drive-time zones, routes, nearby places, inline points, or a geocoded batch job. Returns a verified answer with citations, tool trace, and RFC 7946 GeoJSON.',
    annotations: {
      title: 'Ask Spatial Question',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description:
            'Natural-language spatial question, e.g. "Which of these warehouses are within a 15-minute drive of CN Tower?".',
        },
        points: {
          type: 'array',
          description:
            'Optional inline dataset points (max 200) to filter, rank, or test against travel-time polygons.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              lat: { type: 'number' },
              lon: { type: 'number' },
              address: { type: 'string' },
            },
          },
        },
        batch_job_id: {
          type: 'string',
          description: 'Optional completed BuddyGeo batch job ID (job_...) to query.',
        },
        country: {
          type: 'string',
          description: 'Optional ISO 3166-1 alpha-2 country hint.',
        },
        language: {
          type: 'string',
          description: 'Optional BCP 47 language code (default "en").',
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'buddygeo_geocode',
    title: 'Forward Geocode Address',
    description:
      'Forward geocode an address or place name into WGS84 latitude/longitude coordinates and structured address components using BuddyGeo.',
    annotations: {
      title: 'Forward Geocode Address',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        q: {
          type: 'string',
          description:
            'Address or place name to geocode, e.g. "290 Bremner Boulevard, Toronto, Canada".',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 10,
          description: 'Maximum number of candidate matches to return (1-10, default 5).',
        },
        country: {
          type: 'string',
          description: 'Optional ISO 3166-1 alpha-2 country code filter (e.g. "us", "ca", "gb").',
        },
        lang: {
          type: 'string',
          description: 'Optional BCP 47 language code for returned names (e.g. "en", "fr", "ja").',
        },
        ai_repair: {
          type: 'boolean',
          description: 'Enable Cascade AI messy-address repair automatically on misses.',
        },
      },
      required: ['q'],
    },
  },
  {
    name: 'buddygeo_reverse',
    title: 'Reverse Geocode Coordinates',
    description:
      'Reverse geocode a WGS84 latitude and longitude coordinate pair into the nearest structured street address or place using BuddyGeo.',
    annotations: {
      title: 'Reverse Geocode Coordinates',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        lat: {
          type: 'number',
          minimum: -90,
          maximum: 90,
          description: 'Latitude in decimal degrees (e.g. 43.6426).',
        },
        lon: {
          type: 'number',
          minimum: -180,
          maximum: 180,
          description: 'Longitude in decimal degrees (e.g. -79.3871).',
        },
        lang: {
          type: 'string',
          description: 'Optional BCP 47 language code (e.g. "en", "fr", "de").',
        },
        detail: {
          type: 'string',
          enum: ['full', 'street', 'locality'],
          description: 'Optional address granularity (default "full").',
        },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'buddygeo_route',
    title: 'Calculate Road Route',
    description:
      'Calculate a road, bike, or pedestrian route with distance, travel duration, turn-by-turn maneuvers, and GeoJSON LineString geometry via Valhalla.',
    annotations: {
      title: 'Calculate Road Route',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        origin: {
          type: 'object',
          properties: { lat: { type: 'number' }, lon: { type: 'number' } },
          required: ['lat', 'lon'],
        },
        destination: {
          type: 'object',
          properties: { lat: { type: 'number' }, lon: { type: 'number' } },
          required: ['lat', 'lon'],
        },
        profile: {
          type: 'string',
          enum: ['drive', 'cycle', 'walk'],
          description: 'Travel profile (default "drive").',
        },
      },
      required: ['origin', 'destination'],
    },
  },
  {
    name: 'buddygeo_isochrone',
    title: 'Compute Travel-Time Isochrone',
    description:
      'Compute drive, cycle, or walk travel-time polygons (GeoJSON isochrones) around a coordinate via Valhalla.',
    annotations: {
      title: 'Compute Travel-Time Isochrone',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        origin: {
          type: 'object',
          properties: { lat: { type: 'number' }, lon: { type: 'number' } },
          required: ['lat', 'lon'],
        },
        minutes: {
          type: 'array',
          items: { type: 'number', minimum: 1, maximum: 30 },
          description: '1 to 4 contour durations in minutes (e.g. [5, 10, 15]).',
        },
        profile: {
          type: 'string',
          enum: ['drive', 'cycle', 'walk'],
          description: 'Travel profile (default "drive").',
        },
      },
      required: ['origin'],
    },
  },
  {
    name: 'buddygeo_matrix',
    title: 'Compute Travel-Time Matrix',
    description:
      'Compute a travel-time and road-distance matrix between source coordinates and target coordinates (up to 25x25) via Valhalla.',
    annotations: {
      title: 'Compute Travel-Time Matrix',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        sources: {
          type: 'array',
          items: {
            type: 'object',
            properties: { lat: { type: 'number' }, lon: { type: 'number' } },
            required: ['lat', 'lon'],
          },
        },
        targets: {
          type: 'array',
          items: {
            type: 'object',
            properties: { lat: { type: 'number' }, lon: { type: 'number' } },
            required: ['lat', 'lon'],
          },
        },
        profile: {
          type: 'string',
          enum: ['drive', 'cycle', 'walk'],
          description: 'Travel profile (default "drive").',
        },
      },
      required: ['sources', 'targets'],
    },
  },
  {
    name: 'buddygeo_nearby_places',
    title: 'Find Nearby Places',
    description:
      'Find nearby OpenStreetMap places and POIs around a WGS84 coordinate within a meter radius using PostGIS.',
    annotations: {
      title: 'Find Nearby Places',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        lat: { type: 'number', minimum: -90, maximum: 90 },
        lon: { type: 'number', minimum: -180, maximum: 180 },
        radius_m: {
          type: 'number',
          minimum: 50,
          maximum: 5000,
          description: 'Search radius in meters (50-5000, default 500).',
        },
        category: {
          type: 'string',
          description: 'Optional OSM category filter (e.g. "food", "transit", "healthcare").',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum results (1-50, default 10).',
        },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'buddygeo_batch_submit',
    title: 'Submit Async Batch Geocode Job',
    description:
      'Submit an asynchronous batch geocoding job (forward addresses or reverse lat/lon rows) with optional Cascade AI messy-address repair. Unmatched or invalid rows cost 0 credits.',
    annotations: {
      title: 'Submit Async Batch Geocode Job',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Optional human-friendly job name.' },
        ai_repair_enabled: {
          type: 'boolean',
          description: 'Enable Cascade AI repair on messy address rows (default false).',
        },
        max_ai_actions: {
          type: 'integer',
          minimum: 0,
          maximum: 50000,
          description: 'Optional maximum AI actions budget cap for this batch.',
        },
        rows: {
          type: 'array',
          description:
            'Array of rows: each item needs an "id" plus either "address"/"q" (forward) or "lat" and "lon" (reverse).',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              address: { type: 'string' },
              q: { type: 'string' },
              lat: { type: 'number' },
              lon: { type: 'number' },
            },
            required: ['id'],
          },
        },
      },
      required: ['rows'],
    },
  },
  {
    name: 'buddygeo_batch_status',
    title: 'Check Batch Job Status',
    description:
      'Check status, counts, and credit usage of a previously submitted BuddyGeo batch job.',
    annotations: {
      title: 'Check Batch Job Status',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        job_id: {
          type: 'string',
          description: 'Batch job ID returned by buddygeo_batch_submit (starts with job_).',
        },
      },
      required: ['job_id'],
    },
  },
  {
    name: 'buddygeo_usage',
    title: 'Check Workspace Credit Usage',
    description:
      'Return the active BuddyGeo workspace plan, monthly credit allowance, AI actions allowance, credits used, available balance, and per-second rate limit.',
    annotations: {
      title: 'Check Workspace Credit Usage',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

async function buddygeoRequest(path, options = {}) {
  const apiKey = getApiKey();
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'X-API-Key': apiKey,
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(45_000),
  });

  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { status: res.status, raw: text };
  }

  return { ok: res.ok, status: res.status, data: parsed };
}

async function handleToolCall(name, args = {}) {
  if (name === 'buddygeo_clean_geocode') {
    return buddygeoRequest('/v1/ai/clean-geocode', {
      method: 'POST',
      body: {
        q: String(args.q ?? ''),
        ...(args.country ? { country: String(args.country) } : {}),
        ...(args.language ? { language: String(args.language) } : {}),
        ...(args.return_notes !== undefined
          ? { return_notes: Boolean(args.return_notes) }
          : {}),
      },
    });
  }

  if (name === 'buddygeo_ask') {
    return buddygeoRequest('/v1/ai/ask', {
      method: 'POST',
      body: {
        question: String(args.question ?? ''),
        ...(Array.isArray(args.points) ? { points: args.points } : {}),
        ...(args.batch_job_id
          ? { batch_job_id: String(args.batch_job_id) }
          : {}),
        ...(args.country ? { country: String(args.country) } : {}),
        ...(args.language ? { language: String(args.language) } : {}),
      },
    });
  }

  if (name === 'buddygeo_geocode') {
    const params = new URLSearchParams({ q: String(args.q ?? '') });
    if (args.limit !== undefined) params.set('limit', String(args.limit));
    if (args.country) params.set('country', String(args.country));
    if (args.lang) params.set('language', String(args.lang));
    if (args.ai_repair === true) params.set('ai_repair', 'true');
    return buddygeoRequest(`/v1/search?${params.toString()}`);
  }

  if (name === 'buddygeo_reverse') {
    const params = new URLSearchParams({
      lat: String(args.lat),
      lon: String(args.lon),
    });
    if (args.lang) params.set('language', String(args.lang));
    if (args.detail) params.set('detail', String(args.detail));
    return buddygeoRequest(`/v1/reverse?${params.toString()}`);
  }

  if (name === 'buddygeo_route') {
    return buddygeoRequest('/v1/route', {
      method: 'POST',
      body: {
        origin: args.origin,
        destination: args.destination,
        profile: args.profile || 'drive',
      },
    });
  }

  if (name === 'buddygeo_isochrone') {
    return buddygeoRequest('/v1/isochrone', {
      method: 'POST',
      body: {
        origin: args.origin,
        minutes: Array.isArray(args.minutes) ? args.minutes : [5, 10, 15],
        profile: args.profile || 'drive',
      },
    });
  }

  if (name === 'buddygeo_matrix') {
    return buddygeoRequest('/v1/matrix', {
      method: 'POST',
      body: {
        sources: args.sources,
        targets: args.targets,
        profile: args.profile || 'drive',
      },
    });
  }

  if (name === 'buddygeo_nearby_places') {
    const params = new URLSearchParams({
      lat: String(args.lat),
      lon: String(args.lon),
    });
    if (args.radius_m !== undefined) params.set('radius_m', String(args.radius_m));
    if (args.category) params.set('category', String(args.category));
    if (args.limit !== undefined) params.set('limit', String(args.limit));
    return buddygeoRequest(`/v1/places/nearby?${params.toString()}`);
  }

  if (name === 'buddygeo_batch_submit') {
    const rawRows = Array.isArray(args.rows) ? args.rows : [];
    const normalizedRows = rawRows.map((r) => ({
      id: r.id,
      ...(r.address !== undefined
        ? { address: r.address }
        : r.q !== undefined
          ? { address: r.q }
          : {}),
      ...(r.lat !== undefined ? { lat: r.lat } : {}),
      ...(r.lon !== undefined ? { lon: r.lon } : {}),
    }));
    const isAddress = normalizedRows.some((r) => typeof r.address === 'string');
    return buddygeoRequest('/v1/batch', {
      method: 'POST',
      headers: {
        'Idempotency-Key': `mcp-${randomUUID()}`,
      },
      body: {
        direction: isAddress ? 'address' : 'coordinates',
        ...(args.name ? { name: String(args.name) } : {}),
        ...(args.ai_repair_enabled !== undefined
          ? { ai_repair_enabled: Boolean(args.ai_repair_enabled) }
          : {}),
        ...(args.max_ai_actions !== undefined
          ? { max_ai_actions: Number(args.max_ai_actions) }
          : {}),
        rows: normalizedRows,
      },
    });
  }

  if (name === 'buddygeo_batch_status') {
    const id = encodeURIComponent(String(args.job_id ?? ''));
    return buddygeoRequest(`/v1/batch/${id}`);
  }

  if (name === 'buddygeo_usage') {
    return buddygeoRequest('/v1/usage');
  }

  throw new Error(`Unknown tool: ${name}`);
}

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

async function handleMessage(msg) {
  const { id, method, params } = msg;

  // Notifications carry no id and expect no response.
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      const requested =
        typeof params?.protocolVersion === 'string'
          ? params.protocolVersion
          : SUPPORTED_PROTOCOL_VERSIONS[0];
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
      return;
    }

    if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments ?? {};
      const result = await handleToolCall(toolName, toolArgs);
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
          isError: !result.ok,
        },
      });
      return;
    }

    send({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (method === 'tools/call') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: message }],
          isError: true,
        },
      });
      return;
    }
    send({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message },
    });
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return;
  }
  void handleMessage(parsed);
});

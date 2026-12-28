/**
 * Stands in for the services the backend calls out to, so the suite never
 * depends on the internet. Started by playwright.config.ts.
 *
 *   /adsbdb   the adsbdb flight route API
 *   /aeroapi  the FlightAware API, with the flights a test puts there
 *   /openai   an OpenAI compatible Responses API, for the assistant
 *   /rates    the exchange rate API
 *   /tiles    map tiles, every one the same blank square
 *   /gazetteer the files of the destination explorer
 *   /immich   puts an album on the Immich server below, for a test
 *   /api      an Immich server, which has to be at the root of its address
 *   /push     a browser maker's push service, which keeps what it is sent
 *
 * Responses are canned. Add a route rather than reaching for the real service.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';

const port = Number(process.env.MOCK_SERVICES_PORT || 8099);

// Flight routes, keyed by the flight number the UI looks up.
const flightRoutes = {
  AA100: {
    airline: { name: 'American Airlines', iata: 'AA' },
    origin: {
      iata_code: 'JFK',
      name: 'John F Kennedy International',
      country_iso_name: 'US',
      latitude: 40.639801,
      longitude: -73.7789,
    },
    destination: {
      iata_code: 'LAX',
      name: 'Los Angeles International',
      country_iso_name: 'US',
      latitude: 33.942501,
      longitude: -118.407997,
    },
  },
  AF007: {
    airline: { name: 'Air France', iata: 'AF' },
    origin: {
      iata_code: 'JFK',
      name: 'John F Kennedy International',
      country_iso_name: 'US',
      latitude: 40.639801,
      longitude: -73.7789,
    },
    destination: {
      iata_code: 'CDG',
      name: 'Charles de Gaulle',
      country_iso_name: 'FR',
      latitude: 49.012798,
      longitude: 2.55,
    },
  },
};

const json = (response, status, body) => {
  const payload = JSON.stringify(body);
  response.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
  response.end(payload);
};

// The Responses API shape the OpenAI SDK reads.
const responsesReply = (text) => ({
  id: 'resp_mock',
  object: 'response',
  created_at: Math.floor(Date.now() / 1000),
  model: 'mock-model',
  status: 'completed',
  output: [
    {
      id: 'msg_mock',
      type: 'message',
      role: 'assistant',
      status: 'completed',
      content: [{ type: 'output_text', text, annotations: [] }],
    },
  ],
});

// What the destination explorer finds in Paris: the file of one map square, and
// the index that names it by a fingerprint of its content. The fields of a place
// are in alphabetical order, as Gazetteer writes them. See gazetteer/squares.
const pois = [
  { address: 'Rue de Rivoli, Paris', fame: 7, id: 'relation/1001', lat: 48.8606, lon: 2.3376, name: 'Louvre Museum', tags: ['tourism=attraction', 'tourism=museum'] },
  { charge: '36 EUR', fame: 8, fee: 'yes', id: 'way/1002', lat: 48.8584, lon: 2.2945, name: 'Tour Eiffel', nameEn: 'Eiffel Tower', names: { de: 'Eiffelturm' }, tags: ['tourism=attraction'], wheelchair: 'limited' },
  { id: 'way/1003', lat: 48.8462, lon: 2.3372, name: 'Jardin du Luxembourg', tags: ['leisure=garden'] },
  { cuisine: ['french', 'coffee_shop'], id: 'node/1004', lat: 48.854, lon: 2.3325, name: 'Café de Flore', tags: ['amenity=cafe'], vegetarian: 'yes' },
  // Not in the explorer, only where an address is typed
  { id: 'node/1006', lat: 48.8443, lon: 2.3737, name: 'Gare de Lyon', tags: ['railway=station'] },
  { address: '2 Place des Pyramides, Paris', id: 'way/1005', lat: 48.864, lon: 2.3323, name: 'Hôtel Regina Louvre', tags: ['tourism=hotel'] },
];
const fingerprint = createHash('sha256').update(JSON.stringify(pois)).digest('hex').slice(0, 12);
const updated = '2026-12-20T00:00:00Z';
const gazetteer = {
  '/gazetteer/v1/index.json.gz': { version: 1, updated, areas: ['planet'], tags: [], squares: { '48.5_2.0': fingerprint } },
  [`/gazetteer/v1/squares/48.5_2.0.${fingerprint}.json.gz`]: { version: 1, square: '48.5_2.0', updated, pois },
};

// A 1x1 light grey PNG, served for every map tile.
const blankTile = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/v37fwAJ+wP9BUNFygAAAABJRU5ErkJggg==',
  'base64'
);

const readBody = (request) =>
  new Promise((resolve) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => resolve(body));
  });

// The albums on the Immich server by the custom name of their link, as a test left them
const albums = new Map();

const immich = async (request, response, url) => {
  if (url.pathname === '/api/server/version') return json(response, 200, { major: 4, minor: 0, patch: 1 });

  const album = albums.get(request.headers['x-immich-share-slug']);
  if (!album) return json(response, 401, { message: 'Invalid share slug' });
  // As when a reverse proxy finds Immich down
  if (album.down) return json(response, 502, {});

  if (url.pathname === '/api/shared-links/me') {
    if (album.password) return json(response, 401, { message: 'Password required' });
    const days = album.photos.map((photo) => photo.localDateTime);
    return json(response, 200, {
      type: 'ALBUM',
      album: { id: album.id, albumName: album.name, assetCount: days.length, startDate: days[0], endDate: days.at(-1) },
    });
  }
  if (url.pathname === '/api/search/metadata') {
    return json(response, 200, { assets: { items: album.photos, nextCursor: null } });
  }
  const picture = url.pathname.match(/^\/api\/assets\/([\w-]+)\/thumbnail$/);
  if (picture && album.photos.some((photo) => photo.id === picture[1])) {
    response.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': blankTile.length });
    return response.end(blankTile);
  }
  return json(response, 400, { message: 'Not found or no asset.view access' });
};

// What FlightAware says about each flight number, as a test left it
const flights = new Map();

// The messages sent to each device, for a test to fetch and decrypt as its browser would
const pushed = new Map();

const readBytes = async (request) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${port}`);

  // adsbdb: /adsbdb/v0/callsign/{flightNumber}
  const callsign = url.pathname.match(/^\/adsbdb\/v0\/callsign\/(.+)$/);
  if (callsign) {
    const route = flightRoutes[callsign[1].toUpperCase()];
    if (!route) {
      return json(response, 404, { response: 'unknown callsign' });
    }
    return json(response, 200, { response: { flightroute: { callsign: callsign[1], ...route } } });
  }

  // FlightAware: /aeroapi/flights/{flightNumber}
  if (/^\/aeroapi\/flights\/\w+$/.test(url.pathname)) {
    if (request.method === 'PUT') {
      flights.set(url.pathname, JSON.parse(await readBody(request)));
      return json(response, 200, {});
    }
    return json(response, 200, { flights: flights.has(url.pathname) ? [flights.get(url.pathname)] : [] });
  }

  // the assistant's model endpoint
  if (url.pathname === '/openai/responses') {
    const body = await readBody(request);
    // A structured request carries a schema; reply with something that fits it.
    const structured = body.includes('json_schema');
    return json(
      response,
      200,
      responsesReply(structured ? JSON.stringify({ category: 'unknown' }) : 'The assistant is reachable.')
    );
  }

  if (url.pathname === '/rates/v6/latest/USD') {
    return json(response, 200, {
      result: 'success',
      base_code: 'USD',
      rates: { USD: 1, EUR: 0.9, GBP: 0.8, JPY: 150 },
    });
  }

  if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(url.pathname)) {
    response.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': blankTile.length });
    return response.end(blankTile);
  }

  if (gazetteer[url.pathname]) {
    response.writeHead(200, { 'Content-Type': 'application/gzip' });
    return response.end(gzipSync(JSON.stringify(gazetteer[url.pathname])));
  }

  if (/^\/push\/[\w-]+$/.test(url.pathname)) {
    if (request.method === 'GET') return json(response, 200, pushed.get(url.pathname) || []);
    if (!/^vapid t=[^,\s]+, k=[^,\s]+$/.test(request.headers.authorization || '')) return json(response, 401, {});
    const message = (await readBytes(request)).toString('base64');
    pushed.set(url.pathname, [...(pushed.get(url.pathname) || []), message]);
    return json(response, 201, {});
  }

  if (/^\/immich\/[\w-]+$/.test(url.pathname) && request.method === 'PUT') {
    albums.set(url.pathname.slice('/immich/'.length), JSON.parse(await readBody(request)));
    return json(response, 200, {});
  }
  if (url.pathname.startsWith('/api/')) return immich(request, response, url);

  if (url.pathname === '/health') {
    return json(response, 200, { ok: true });
  }

  json(response, 404, { error: `no mock for ${request.method} ${url.pathname}` });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`mock services listening on http://127.0.0.1:${port}`);
});

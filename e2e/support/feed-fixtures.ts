const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const now = Math.floor(Date.now() / (6 * minute)) * 6 * minute;
const station = { id: '9447130', name: 'Seattle', state: 'WA', lat: 47.60264, lng: -122.3393 };
const creek = {
  longitude: -74.0,
  latitude: 40.0,
  name: 'Upstream gauge',
};
const iso = (t: number) => new Date(t).toISOString();
const noaaTime = (t: number) => iso(t).slice(0, 16).replace('T', ' ');
const levels = Array.from({ length: 481 }, (_, i) => {
  const t = now - (481 - i) * 6 * minute;
  return { t, v: Number((0.85 + 0.48 * Math.cos((t - now) / (2 * hour))).toFixed(2)) };
});
const monthly = Array.from({ length: 48 }, (_, i) => ({
  year: String(2021 + Math.floor(i / 12)),
  month: String((i % 12) + 1),
  MSL: String(0.4 + Math.sin((i * Math.PI) / 6) / 5 + i * 0.002),
  highest: '1.55',
  inferred: '0',
}));

export function stubFeeds() {
  const native = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === '127.0.0.1') return native(input, options);
    const { hostname, pathname, searchParams: params } = url;
    const found = (data: unknown) => Response.json(data);
    const properties = (properties: object) => ({ properties });
    if (hostname === 'mapservices.weather.noaa.gov') {
      return found({
        features: [
          {
            attributes: {
              gaugelid: 'RIV01',
              waterbody: 'Sample Creek',
              location: 'Port Example',
              state: 'WA',
              wfo: 'TST',
            },
          },
        ],
      });
    }
    if (hostname === 'api.water.noaa.gov') {
      if (pathname.endsWith('/RIV01'))
        return found({
          lid: 'RIV01',
          name: 'Sample Creek at Port Example',
          state: { name: 'Washington' },
          latitude: 47,
          longitude: -122,
        });
      if (pathname.endsWith('/stageflow/observed'))
        return found({
          primaryName: 'Water Height (MHHW)',
          primaryUnits: 'ft',
          data: levels.map(row => ({ validTime: iso(row.t), primary: row.v })),
        });
      if (pathname.endsWith('/TST01'))
        return found({
          flood: {
            crests: {
              historic: [
                { stage: 1.85, occurredTime: '2025-10-04T17:00:00Z', olddatum: false },
                { stage: 1.54, occurredTime: '2025-10-06T18:00:00Z', olddatum: false },
              ],
            },
          },
        });
    }
    if (hostname === 'api.tidesandcurrents.noaa.gov') {
      if (pathname.endsWith('/datums.json'))
        return found({ datums: [{ name: 'NAVD88' }, { name: 'MLLW' }] });
      if (pathname.endsWith('/stations.json'))
        return found({
          stations: [
            { ...station, type: 'R' },
            ...(params.get('type') === 'tidepredictions'
              ? [{ ...station, id: '0000042', name: 'Sample Creek', type: 'S' }]
              : []),
          ],
        });
      const product = params.get('product');
      if (product === 'monthly_mean') return found({ data: monthly });
      if (product === 'predictions' && params.get('interval') === 'hilo') {
        if (params.get('begin_date') === '20240130') {
          return found({
            predictions: [
              {
                t: '2024-02-01 12:00',
                v: params.get('station') === '0000042' ? '2.42' : '1.30',
                type: 'H',
              },
            ],
          });
        }
        return found({
          predictions: Array.from({ length: 12 }, (_, i) => ({
            t: noaaTime(now + (i + 1) * 6 * hour),
            v: i % 2 ? '0.12' : '1.20',
            type: i % 2 ? 'L' : 'H',
          })),
        });
      }
      const data = levels.map(row => ({
        t: noaaTime(row.t),
        v: String(row.v - (product === 'predictions' ? 0.18 : 0)),
        f: '0,0,0,0',
      }));
      if (product !== 'water_level')
        data.push({ t: noaaTime(now + 16 * hour), v: '1.35', f: '0,0,0,0' });
      return found(product === 'predictions' ? { predictions: data } : { data });
    }
    if (hostname === 'api.waterdata.usgs.gov') {
      if (pathname.endsWith('/monitoring-locations/items'))
        return found({
          features: /sample|example|00000001/i.test(params.get('q') ?? '')
            ? [
                {
                  id: 'USGS-00000001',
                  properties: {
                    monitoring_location_name: 'Sample Creek upstream',
                    state_name: 'Washington',
                  },
                },
              ]
            : [],
        });
      if (pathname.includes('/monitoring-locations/'))
        return found({
          properties: { monitoring_location_name: creek.name, state_name: 'Test region' },
          geometry: { coordinates: [creek.longitude, creek.latitude] },
        });
      if (pathname.includes('/time-series-metadata/'))
        return found({
          features: [
            {
              id: 'test-daily-series',
              properties: { parent_time_series_id: 'test-series', unit_of_measure: 'ft' },
            },
          ],
          links: [],
        });
      const water = (t: number, v: number, units = 'ft') =>
        properties({
          time: iso(t),
          value: String(v),
          unit_of_measure: units,
          time_series_id: pathname.includes('/daily/') ? 'test-daily-series' : 'test-series',
          monitoring_location_id: 'USGS-00000001',
        });
      const features = pathname.includes('/latest-continuous/')
        ? [
            params.get('parameter_code') === '72137'
              ? water(now - day, 40, 'ft^3/s')
              : water(now - 15 * minute, 1.1),
          ]
        : pathname.includes('/daily/')
          ? monthly.map(row =>
              water(Date.UTC(Number(row.year), Number(row.month) - 1, 12), Number(row.MSL)),
            )
          : levels.filter((_, i) => i % 3 === 0).map(row => water(row.t, row.v));
      return found({ features, links: [] });
    }
    if (hostname === 'api.weather.gov') {
      if (pathname === '/alerts')
        return found({
          features: [
            {
              id: 'https://api.weather.gov/alerts/qa-cancellation',
              properties: {
                status: 'Actual',
                event: 'Coastal Flood Advisory',
                messageType: 'Cancel',
                sent: iso(now - 2 * hour),
                headline: 'Coastal flooding has subsided',
                description: 'Water has receded below advisory levels.',
                areaDesc: 'Test coastline',
              },
            },
          ],
        });
      if (pathname.startsWith('/alerts/'))
        return found({
          features: params.get('point')?.startsWith('40.0000,')
            ? [
                {
                  id: 'https://api.weather.gov/alerts/qa-local',
                  properties: {
                    id: 'qa-local',
                    event: 'Coastal Flood Advisory',
                    headline: 'Elevated water expected',
                    description: 'Low-lying streets may flood during high tide.',
                    ends: iso(now + 10 * hour),
                    expires: iso(now + 10 * hour),
                    status: 'Actual',
                    senderName: 'NWS Test Office',
                    areaDesc: 'Test coastline',
                    instruction: 'Avoid flooded streets.',
                  },
                },
              ]
            : [],
        });
      if (pathname === '/stations/KTST' || pathname === '/stations/KALT') {
        const stationIdentifier = pathname.slice(-4);
        return found(
          properties({
            stationIdentifier,
            name: stationIdentifier === 'KTST' ? 'Example airport' : 'Alternate airport',
          }),
        );
      }
      if (pathname === '/gridpoints/TST/1,1/stations')
        return found({
          features: [properties({ stationIdentifier: 'KTST', name: 'Example airport' })],
        });
      if (pathname.startsWith('/points/'))
        return found(
          properties({
            forecastGridData: 'https://api.weather.gov/gridpoints/TST/1,1',
            observationStations: 'https://api.weather.gov/gridpoints/TST/1,1/stations',
          }),
        );
      if (pathname.startsWith('/gridpoints/'))
        return found(
          properties({
            quantitativePrecipitation: {
              uom: 'wmoUnit:mm',
              values: [{ validTime: iso(now - hour) + '/PT60H', value: 4 }],
            },
          }),
        );
      if (pathname.startsWith('/stations/'))
        return found({
          features: Array.from({ length: 32 }, (_, i) =>
            properties({
              timestamp: iso(now - i * hour),
              windSpeed: { unitCode: 'wmoUnit:km_h-1', value: 21 },
              windGust: { unitCode: 'wmoUnit:km_h-1', value: 30 },
              windDirection: { value: 45 },
              barometricPressure: { unitCode: 'wmoUnit:Pa', value: 101_000 + i * 10 },
            }),
          ),
        });
    }
    if (hostname.endsWith('mesonet.agron.iastate.edu')) {
      if (pathname.endsWith('/asos.py'))
        return new Response(
          'station,valid,drct,sknt,alti,p01i\n' +
            Array.from(
              { length: 24 },
              (_, i) => `TST,${noaaTime(now - i * hour)},45,11,29.95,0.01`,
            ).join('\n'),
        );
      if (pathname.endsWith('/hml.py')) {
        const t = Math.max(Date.UTC(2024, 4, 1), Date.parse(params.get('sts') ?? ''));
        const end = Date.parse(params.get('ets') ?? '');
        if (end <= t) return new Response('station,valid,label,value\n');
        const samples = Math.min(720, Math.ceil((end - t) / (6 * minute)));
        return new Response(
          'station,valid[UTC],Water Height (MHHW)[ft]\n' +
            Array.from(
              { length: samples },
              (_, i) => `TST01,${noaaTime(t + i * 6 * minute)},0.75`,
            ).join('\n'),
        );
      }
    }
    throw new Error(`Unhandled QA fixture ${hostname}${pathname}`);
  };
}

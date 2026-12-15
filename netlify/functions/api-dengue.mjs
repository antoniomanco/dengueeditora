// API pública de solo lectura: sirve lo que guardó la función programada.
// {enf} = dengue | leptospirosis
//   /api/{enf}                        todo
//   /api/{enf}/resumen                versión liviana (para el interactivo)
//   /api/{enf}/nacional
//   /api/{enf}/departamentos/piura
//   /api/{enf}/diris/diris-lima-norte
//   /api/{enf}/estado
//   /api/{enf}/historico              lista de fechas
//   /api/{enf}/historico/2026-12-14
import { getStore } from '@netlify/blobs';
import parserMod from '../../parser.js';

const { fechaClave, compactarAnterior } = parserMod;

const CLAVES = {
  dengue: { datos: 'dengue', resumen: 'dengue-resumen', estado: 'estado', hist: 'historico/' },
  leptospirosis: { datos: 'leptospirosis', resumen: 'leptospirosis-resumen', estado: 'estado-leptospirosis', hist: 'historico-leptospirosis/' },
};

const CORS = process.env.CORS_ORIGIN || '*'; // en Netlify: Project configuration > Environment variables

const json = (code, obj, maxAge = 60) =>
  new Response(JSON.stringify(obj), {
    status: code,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': CORS,
      'Cache-Control': `public, max-age=${maxAge}`,
      'Netlify-CDN-Cache-Control': `public, max-age=${maxAge}`, // la CDN de Netlify responde sin despertar la función
    },
  });

export default async (req) => {
  if (req.method === 'OPTIONS') return json(204, {});
  const store = getStore('dengue');
  const partes = new URL(req.url).pathname.replace(/\/+$/, '').split('/').slice(2); // ['dengue', 'resumen', ...]
  const enf = partes[0];
  const c = CLAVES[enf];
  if (!c) return json(404, { error: 'Enfermedad no disponible', disponibles: Object.keys(CLAVES) });
  const ruta = '/' + partes.slice(1).join('/');

  if (ruta === '/estado') {
    const { hash, etag, ...visible } = (await store.get(c.estado, { type: 'json' })) || {};
    return json(200, { enfermedad: enf, ...visible, intervalo_minutos: 10 }, 30);
  }
  if (ruta === '/resumen') {
    const r = await store.get(c.resumen, { type: 'json' });
    if (!r) return json(503, { error: 'Datos aún no disponibles' }, 0);
    if (r.anterior === undefined) {
      // Resúmenes guardados antes de esta mejora: se completa una vez con el histórico
      const actual = fechaClave(r.corte && r.corte.fecha);
      const { blobs } = await store.list({ prefix: c.hist });
      const previas = blobs.map((b) => b.key.slice(c.hist.length)).filter((k) => k < actual).sort();
      r.anterior = previas.length ? compactarAnterior(await store.get(c.hist + previas[previas.length - 1], { type: 'json' })) : null;
      if (r.anterior) await store.setJSON(c.resumen, r);
    }
    return json(200, r);
  }
  if (ruta === '/historico') {
    const { blobs } = await store.list({ prefix: c.hist });
    return json(200, { fechas: blobs.map((b) => b.key.slice(c.hist.length)).sort() });
  }
  let m;
  if ((m = ruta.match(/^\/historico\/(\d{4}-\d{2}-\d{2})$/))) {
    const h = await store.get(c.hist + m[1], { type: 'json' });
    return h ? json(200, h, 86400) : json(404, { error: 'Sin datos para esa fecha' });
  }

  const d = await store.get(c.datos, { type: 'json' });
  if (!d) return json(503, { error: 'Datos aún no disponibles' }, 0);
  if (ruta === '/') return json(200, d);
  if (ruta === '/nacional') return json(200, { corte: d.corte, ...d.nacional });
  if ((m = ruta.match(/^\/departamentos\/([^/]+)$/))) {
    const x = d.departamentos[decodeURIComponent(m[1])];
    return x ? json(200, { corte: d.corte, ...x }) : json(404, { error: 'No existe', disponibles: Object.keys(d.departamentos) });
  }
  if ((m = ruta.match(/^\/diris\/([^/]+)$/))) {
    const x = d.diris[m[1]];
    return x ? json(200, { corte: d.corte, ...x }) : json(404, { error: 'No existe', disponibles: Object.keys(d.diris) });
  }
  return json(404, { error: 'Ruta no encontrada' });
};

export const config = { path: ['/api/dengue', '/api/dengue/*', '/api/leptospirosis', '/api/leptospirosis/*'] };

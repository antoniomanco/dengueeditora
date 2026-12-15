// Función programada de Netlify: corre cada 10 minutos, consulta la Sala Situacional
// Diaria del CDC-MINSA (dengue y leptospirosis) y guarda los datos en Netlify Blobs.
import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';
import parserMod from '../../parser.js';
import shinyMod from '../../shiny.js';

const { convertirShiny, resumir, compactarAnterior } = parserMod;
const { consultarSala } = shinyMod;

// Claves de almacenamiento por enfermedad (las de dengue se mantienen de la versión anterior)
const CLAVES = {
  dengue: { datos: 'dengue', resumen: 'dengue-resumen', estado: 'estado', hist: 'historico/' },
  leptospirosis: { datos: 'leptospirosis', resumen: 'leptospirosis-resumen', estado: 'estado-leptospirosis', hist: 'historico-leptospirosis/' },
};

async function actualizar(store, enf) {
  const c = CLAVES[enf];
  const estado = (await store.get(c.estado, { type: 'json' })) || {};
  const ahora = new Date().toISOString();
  try {
    const values = await consultarSala(enf, { timeoutMs: 22000 }); // usa el WebSocket nativo de Node (22 o superior)
    const datos = convertirShiny(values, enf);
    if (!datos.corte || typeof datos.nacional.resumen.casos_totales !== 'number') {
      throw new Error('No se encontraron los totales o la fecha de corte: la sala pudo cambiar de formato');
    }
    const { extraido_en, ...sinHora } = datos;
    const hash = crypto.createHash('sha256').update(JSON.stringify(sinHora)).digest('hex');
    if (hash === estado.hash) {
      await store.setJSON(c.estado, { ...estado, ultima_consulta: ahora, resultado: 'sin cambios' });
      return { enf, cambio: false };
    }
    const fecha = datos.corte.fecha.split('-').reverse().join('-'); // 14-12-2026 -> 2026-12-14
    const resumen = resumir(datos);
    // Cifras de la actualización anterior: el último corte guardado con fecha distinta a la actual
    try {
      const { blobs } = await store.list({ prefix: c.hist });
      const previas = blobs.map((b) => b.key.slice(c.hist.length)).filter((k) => k < fecha).sort();
      resumen.anterior = previas.length ? compactarAnterior(await store.get(c.hist + previas[previas.length - 1], { type: 'json' })) : null;
    } catch (e) { console.error(enf, 'sin anterior:', e.message); }
    await store.setJSON(c.datos, datos);
    await store.setJSON(c.resumen, resumen);
    await store.setJSON(c.hist + fecha, datos);
    await store.setJSON(c.estado, { hash, ultima_consulta: ahora, ultima_actualizacion: ahora, corte: datos.corte, resultado: 'datos nuevos' });
    console.log(enf, 'datos nuevos', datos.corte, datos.nacional.resumen.casos_totales);
    return { enf, cambio: true };
  } catch (e) {
    console.error(enf, 'ERROR:', e.message);
    await store.setJSON(c.estado, { ...estado, ultima_consulta: ahora, resultado: 'error: ' + e.message });
    return { enf, error: e.message };
  }
}

export default async () => {
  const store = getStore({ name: 'dengue', consistency: 'strong' });
  // Las dos consultas en paralelo (cada una tarda unos 3 a 6 segundos)
  const r = await Promise.all([actualizar(store, 'dengue'), actualizar(store, 'leptospirosis')]);
  console.log(JSON.stringify(r));
};

export const config = { schedule: '*/10 * * * *' };

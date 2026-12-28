// Consulta la Sala Situacional Diaria del CDC-MINSA (dengue y leptospirosis)
// y guarda los resúmenes en data/ como JSON. Lo ejecuta GitHub Actions cada 10 minutos.
//
//   node scripts/actualizar.mjs
//
// Archivos que escribe (solo si hay datos nuevos):
//   data/dengue-resumen.json, data/leptospirosis-resumen.json   -> los que lee el interactivo
//   data/estado-dengue.json,  data/estado-leptospirosis.json    -> fecha de corte y última actualización
//   data/historico/<enf>/AAAA-MM-DD.json                       -> copia de cada corte (para "cifra anterior")
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { convertirShiny, resumir, compactarAnterior } = require('../parser.js');
const { consultarSala } = require('../shiny.js');

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = process.env.DATA_DIR || path.join(RAIZ, 'data');

const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const escribir = (f, obj) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(obj)); };

async function actualizar(enf) {
  const fEstado = path.join(DATA, `estado-${enf}.json`);
  const estado = leer(fEstado) || {};
  const values = await consultarSala(enf, { timeoutMs: 40000 });
  const datos = convertirShiny(values, enf);
  if (!datos.corte || typeof datos.nacional.resumen.casos_totales !== 'number') {
    throw new Error('No se encontraron los totales o la fecha de corte: la sala pudo cambiar de formato');
  }
  const resumen = resumir(datos);
  // Huella de los datos (sin la hora de extracción) para guardar solo cuando cambian
  const { extraido_en, ...sinHora } = resumen;
  const hash = crypto.createHash('sha256').update(JSON.stringify(sinHora)).digest('hex');
  if (hash === estado.hash) return { enf, cambio: false, corte: datos.corte };

  const fecha = datos.corte.fecha.split('-').reverse().join('-'); // 14-12-2026 -> 2026-12-14
  const dirHist = path.join(DATA, 'historico', enf);
  // Cifras de la actualización anterior: el último corte guardado con fecha distinta a la actual
  let previas = [];
  try { previas = fs.readdirSync(dirHist).map((f) => f.replace('.json', '')).filter((k) => k < fecha).sort(); } catch { /* primera vez */ }
  resumen.anterior = previas.length ? compactarAnterior(leer(path.join(dirHist, previas[previas.length - 1] + '.json'))) : null;

  escribir(path.join(DATA, `${enf}-resumen.json`), resumen);
  escribir(path.join(dirHist, `${fecha}.json`), resumen);
  const ahora = new Date().toISOString();
  escribir(fEstado, { enfermedad: enf, hash, corte: datos.corte, ultima_actualizacion: ahora, casos_totales: datos.nacional.resumen.casos_totales });
  return { enf, cambio: true, corte: datos.corte, casos: datos.nacional.resumen.casos_totales };
}

const resultados = await Promise.allSettled([actualizar('dengue'), actualizar('leptospirosis')]);
let fallo = false;
for (const r of resultados) {
  if (r.status === 'fulfilled') console.log(JSON.stringify(r.value));
  else { fallo = true; console.error('ERROR:', r.reason && r.reason.message); }
}
// Si una enfermedad falla, la otra igual se guarda; el error queda marcado en GitHub Actions
process.exit(fallo ? 1 : 0);

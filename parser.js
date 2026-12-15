/**
 * Parser de la "Sala situacional diaria" de dengue y leptospirosis (CDC-MINSA / DGE)
 * Fuente actual: https://app7.dge.gob.pe/maps2/shiny_sala_diaria_web/ (ver convertirShiny)
 * Fuente anterior (ya no se actualiza): https://app7.dge.gob.pe/maps2/sala_diaria_dengue.html
 *
 * La página NO usa una API: es un HTML estático generado con R (flexdashboard)
 * que trae todos los datos incrustados en bloques
 *   <script type="application/json" data-for="htmlwidget-...">{...}</script>
 * Este módulo convierte ese HTML en un JSON limpio.
 * Funciona en Node.js (>=18) y en el navegador (sin dependencias).
 */

const toNum = (s) => {
  if (s == null) return null;
  const t = String(s).replace(/[\s ]/g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) && t !== '' ? n : s;
};

const slug = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\*+/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const decodeEntities = (s) =>
  s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
   .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Convierte {col:[...]} (formato reactable) en [{col:val}, ...] */
function columnsToRows(data) {
  const cols = Object.keys(data);
  const n = data[cols[0]].length;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const r = {};
    for (const c of cols) r[c] = data[c][i];
    rows.push(r);
  }
  return rows;
}

/** Recibe un trozo de HTML de una página y devuelve sus "value boxes" */
function parseValueBoxes(html) {
  const out = {};
  const re = /class="valor-label">\s*<b>([^<]*)<\/b>\s*<\/span>\s*<br\s*\/?>\s*<span class="texto-label">([^<]*)</g;
  let m;
  while ((m = re.exec(html))) {
    const label = decodeEntities(m[2]).trim();
    const raw = decodeEntities(m[1]).trim();
    const key = slug(label);
    if (key in out) continue; // solo el primer bloque de la página
    out[key] = /fecha|hora/.test(key) ? raw : toNum(raw);
  }
  return out;
}

/** Interpreta un widget htmlwidgets y devuelve {tipo, ...datos} o null */
function parseWidget(json) {
  const x = json && json.x;
  if (!x) return null;

  // Tabla reactable
  if (x.tag && x.tag.attribs && x.tag.attribs.data) {
    return { tipo: 'tabla', filas: columnsToRows(x.tag.attribs.data) };
  }

  // Gráfico echarts4r
  if (x.opts && Array.isArray(x.opts.series)) {
    const cats = (x.opts.xAxis && x.opts.xAxis[0] && x.opts.xAxis[0].data) || [];
    const titulo = [].concat(x.opts.title || []).map((t) => t.text).filter(Boolean).join(' | ');
    const subtitulo = [].concat(x.opts.title || []).map((t) => t.subtext).filter(Boolean).join(' | ');
    const series = x.opts.series.map((s) => ({
      nombre: s.name,
      tipo: s.type,
      // echarts4r guarda pares [x, y] o valores simples
      valores: (s.data || []).map((d) => {
        const v = d && typeof d === 'object' && 'value' in d ? d.value : d;
        return Array.isArray(v) ? toNum(v[v.length - 1]) : toNum(v);
      }),
    }));
    return {
      tipo: 'grafico',
      titulo,
      nota: subtitulo,
      categorias: cats.map((c) => String(c).replace(/\n/g, ' ')),
      series,
    };
  }

  if (x.calls) return { tipo: 'mapa' };
  return null;
}

/**
 * Parser principal.
 * @param {string} html  HTML completo de sala_diaria_dengue.html
 * @returns {object}     datos estructurados
 */
function parseSalaDengue(html) {
  // 1) Páginas (nivel 1 de flexdashboard): Nacional, departamentos y DIRIS
  const pageRe = /<div id="([^"]+)" class="section level1"([^>]*)>\s*<h1>([^<]*)<\/h1>/g;
  const pages = [];
  let m;
  while ((m = pageRe.exec(html))) {
    const menu = (m[2].match(/data-navmenu="([^"]*)"/) || [])[1] || null;
    pages.push({ id: m[1], nombre: decodeEntities(m[3]).trim(), menu, start: m.index });
  }
  pages.forEach((p, i) => (p.end = i + 1 < pages.length ? pages[i + 1].start : html.length));

  // 2) Widgets con datos
  const wRe = /<script type="application\/json" data-for="(htmlwidget-[^"]+)">([\s\S]*?)<\/script>/g;
  const widgets = [];
  while ((m = wRe.exec(html))) widgets.push({ id: m[1], pos: m.index, json: m[2] });

  // Título de la sección (nivel 3) más cercana antes del widget
  const secRe = /<div id="([^"]+)" class="section level3[^"]*"[^>]*>\s*<h3>([^<]*)<\/h3>/g;
  const secs = [];
  while ((m = secRe.exec(html))) secs.push({ id: m[1], titulo: decodeEntities(m[2]).trim(), pos: m.index });
  const secFor = (pos) => {
    let s = null;
    for (const x of secs) { if (x.pos < pos) s = x; else break; }
    return s;
  };

  const resultado = {
    fuente: 'CDC-MINSA / DGE - Sala situacional diaria de dengue',
    url: 'https://app7.dge.gob.pe/maps2/sala_diaria_dengue.html',
    extraido_en: new Date().toISOString(),
    corte: null,
    nacional: {},
    departamentos: {},
    diris: {},
  };

  for (const p of pages) {
    const chunk = html.slice(p.start, p.end);
    const entry = { nombre: p.nombre, resumen: parseValueBoxes(chunk) };

    for (const w of widgets.filter((w) => w.pos >= p.start && w.pos < p.end)) {
      let parsed;
      try { parsed = parseWidget(JSON.parse(w.json)); } catch (e) { continue; }
      if (!parsed || parsed.tipo === 'mapa') continue;
      const sec = secFor(w.pos);
      let key = slug(sec ? sec.titulo : w.id);

      // Nombres estables según contenido (no según posición)
      if (parsed.tipo === 'tabla') {
        const cols = Object.keys(parsed.filas[0] || {});
        if (cols.includes('Sexo')) key = 'por_sexo';
        else if (cols.includes('Etapa de vida')) key = 'por_etapa_de_vida';
        else if (cols.includes('Con signos de alarma')) key = 'por_distrito_forma_clinica';
        else if (cols.includes('Distrito')) key = 'por_distrito';
        else if (cols.includes('Letalidad (%)')) key = 'por_departamento';
      } else if (/tendencia/.test(key)) key = 'tendencia_semanal';
      else if (/sexo/.test(key)) key = 'grafico_sexo_edad';

      if (entry[key]) { let i = 2; while (entry[key + '_' + i]) i++; key = key + '_' + i; }
      entry[key] = parsed.tipo === 'tabla' ? parsed.filas : parsed;
    }

    if (p.id === 'nacional') resultado.nacional = entry;
    else if (p.menu === 'Diris') resultado.diris[p.id] = entry;
    else resultado.departamentos[p.id] = entry;
  }

  // Tablas semanales (casos/defunciones por SE y departamento) del bloque nacional
  const n = resultado.nacional;
  for (const k of Object.keys(n)) {
    if (!Array.isArray(n[k]) || !n[k][0] || !('1' in n[k][0])) continue;
    if (/defunc/.test(k)) { n.defunciones_por_semana = n[k]; if (k !== 'defunciones_por_semana') delete n[k]; }
    else if (/casos/.test(k)) { n.casos_por_semana = n[k]; if (k !== 'casos_por_semana') delete n[k]; }
  }

  const r = n.resumen || {};
  resultado.corte = { fecha: r.fecha_de_corte || null, hora: r.hora_de_corte_peru || null };
  return resultado;
}


/* ===================================================================
 * NUEVA FUENTE (desde dic. 2026): aplicación Shiny
 * https://app7.dge.gob.pe/maps2/shiny_sala_diaria_web/?enf=dengue
 * Los datos llegan por WebSocket como "values" de Shiny (ver shiny.js).
 * convertirShiny() los lleva al mismo formato que usan los interactivos.
 * =================================================================== */

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const sinAst = (s) => String(s == null ? '' : s).replace(/\*+/g, '').trim();
const idDe = (nombre) => sinAst(nombre).toLowerCase().replace(/\s+/g, '-');
const textoPlano = (html) => decodeEntities(String(html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const htmlDe = (v) => (v == null ? '' : typeof v === 'string' ? v : v.html || '');
const filasDe = (v) => {
  const d = v && v.x && v.x.tag && v.x.tag.attribs && v.x.tag.attribs.data;
  return d ? columnsToRows(d) : [];
};

/** "(*) Hasta el 14 de diciembre del 2026  Hora de corte: 08:00" -> {fecha:'14-12-2026', hora:'08:00'} */
function corteDe(texto) {
  const t = textoPlano(texto);
  const m = /(\d{1,2})\s+de\s+([a-záéíóú]+)\s+del?\s+(\d{4})/i.exec(t);
  const h = /corte:\s*(\d{1,2}:\d{2})/i.exec(t);
  if (!m) return null;
  const mes = MESES[m[2].toLowerCase()];
  if (!mes) return null;
  return { fecha: `${String(m[1]).padStart(2, '0')}-${String(mes).padStart(2, '0')}-${m[3]}`, hora: h ? h[1] : null };
}

/** Lee las tarjetas de indicadores (kpi_row): { casos_totales: {total, sub:{confirmados, probables}}, ... } */
function leerKpis(html) {
  const out = {};
  const tarjetas = String(html || '').split(/<div class="card kpi-/).slice(1);
  for (const t of tarjetas) {
    const total = /kpi-(?:split|single)-total"[^>]*>([^<]*)</.exec(t);
    const titulo = /kpi-(?:split|single)-title"[^>]*>([^<]*)</.exec(t);
    if (!total || !titulo) continue;
    const sub = {};
    const re = /kpi-split-label"[^>]*>([^<]*)<[\s\S]*?kpi-split-val"[^>]*>([^<]*)</g;
    let m;
    while ((m = re.exec(t))) sub[slug(decodeEntities(m[1]))] = toNum(decodeEntities(m[2]));
    out[slug(decodeEntities(titulo[1]))] = { total: toNum(decodeEntities(total[1])), sub };
  }
  return out;
}

/** Gráfico echarts por departamento (SE01/25 ... SE49/26, series Confirmado/Probable) -> formato de tendencia */
function tendenciaTerritorial(widget) {
  const o = widget && widget.x && widget.x.opts;
  if (!o || !o.series) return null;
  const cats = (o.xAxis && o.xAxis[0] && o.xAxis[0].data) || [];
  const s2025 = Array(53).fill(null), conf = Array(53).fill(null), prob = Array(53).fill(null);
  for (const s of o.series) {
    const esConf = /^confirm/i.test(s.name), esProb = /^probab/i.test(s.name);
    (s.data || []).forEach((d, i) => {
      const par = d && d.value ? d.value : [cats[i], d];
      const m = /SE(\d+)\/(\d+)/.exec(par[0]);
      if (!m) return;
      const se = Number(m[1]) - 1, anio = Number(m[2]), val = toNum(par[par.length - 1]);
      if (typeof val !== 'number' || se < 0 || se > 52) return;
      if (anio === 25) s2025[se] = (s2025[se] || 0) + val;
      else if (anio === 26) { if (esConf) conf[se] = val; else if (esProb) prob[se] = val; }
    });
  }
  return {
    categorias: Array.from({ length: 53 }, (_, i) => String(i + 1)),
    series: [{ nombre: '2025', valores: s2025 }, { nombre: '2026 Conf.', valores: conf }, { nombre: '2026 Prob.', valores: prob }],
  };
}

const nombreDiris = (n) => sinAst(n).toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).replace(/^Diris/, 'DIRIS');

/**
 * Convierte los "values" de la sala Shiny en el formato de datos del interactivo.
 * @param {object} v    values recibidos (claves "tab-...")
 * @param {string} enf  'dengue' | 'leptospirosis'
 */
function convertirShiny(v, enf) {
  const g = (k) => v['tab-' + k];
  const esLepto = enf === 'leptospirosis';
  const corte = corteDe(htmlDe(g('foot_tbl_dep'))) || corteDe(htmlDe(g('foot_tbl_dis'))) || corteDe(JSON.stringify(g('fig_tendencia') || ''));

  // --- Indicadores nacionales ---
  const k = leerKpis(htmlDe(g('kpi_row')));
  const ct = k.casos_totales || {}, fa = k.total_de_fallecidos || {}, ho = k.hospitalizados || {};
  const resumenNac = {
    fecha_de_corte: corte && corte.fecha, hora_de_corte_peru: corte && corte.hora,
    casos_totales: ct.total, casos_confirmados: (ct.sub || {}).confirmados, casos_probables: (ct.sub || {}).probables,
    fallecidos_total: fa.total,
    fallecidos_por_dengue: esLepto ? null : (fa.sub || {}).fallecido_por_dengue,
    fallecidos_en_investigacion: esLepto ? null : (fa.sub || {}).en_investigacion,
    fallecidos_confirmados: esLepto ? (fa.sub || {}).confirmados : null,
    fallecidos_probables: esLepto ? (fa.sub || {}).probables : null,
    hospitalizados: ho.total == null ? null : ho.total,
    hospitalizados_confirmados: (ho.sub || {}).confirmados == null ? null : ho.sub.confirmados,
    hospitalizados_probables: (ho.sub || {}).probables == null ? null : ho.sub.probables,
    recuperados: k.casos_recuperados ? k.casos_recuperados.total : null,
    gestantes: k.casos_gestantes ? k.casos_gestantes.total : null,
  };

  // --- Tendencia nacional ---
  const tw = parseWidget(g('fig_tendencia'));
  const tendencia = tw && tw.tipo === 'grafico' ? { categorias: tw.categorias, series: tw.series.map((s) => ({ nombre: s.nombre, valores: s.valores })) } : null;

  // --- Tabla por departamento / DIRIS ---
  const filasDep = filasDe(g('tbl_dep'));
  const resumenFila = (f) => ({
    casos_totales: f['Total de casos'], casos_confirmados: f.Confirmados, casos_probables: f.Probables,
    fallecidos_total: f['Total de fallecidos'],
    fallecidos_por_dengue: esLepto ? null : f['Relacionados a dengue'],
    fallecidos_en_investigacion: esLepto ? null : f['En investigación'],
    hospitalizados: f['Total de hospitalizados'] == null ? null : f['Total de hospitalizados'],
    incidencia: f['Incidencia x 100 mil'],
  });
  const por_departamento = filasDep.map((f) => ({
    Departamento: sinAst(f.Unidad), Confirmados: f.Confirmados, Probables: f.Probables,
    'Total de casos': f['Total de casos'], 'Incidencia x 100 mil': f['Incidencia x 100 mil'],
    'Total de hospitalizados': f['Total de hospitalizados'] == null ? null : f['Total de hospitalizados'],
    'Total de fallecidos': f['Total de fallecidos'], 'Letalidad (%)': f['Letalidad (%)'],
  }));

  // --- Curvas por departamento (las tarjetas "tendencia territorial") ---
  const curvas = {};
  const grid = g('grid_territorial');
  if (grid && grid.html) {
    const nombres = [...grid.html.matchAll(/card-header[\s\S]*?<span[^>]*>([^<]+)<\/span>/g)].map((m) => sinAst(decodeEntities(m[1])));
    const ids = [...grid.html.matchAll(/id="(tab-fig_terr_\d+)"/g)].map((m) => m[1]);
    ids.forEach((id, i) => { const t = tendenciaTerritorial(v[id]); if (t && nombres[i]) curvas[nombres[i].toUpperCase()] = t; });
  }

  const departamentos = {}, diris = {};
  let lima = null;
  for (const f of filasDep) {
    const nombre = sinAst(f.Unidad);
    if (/^TOTAL$/i.test(nombre)) continue;
    const r = resumenFila(f);
    if (/^DIRIS/i.test(nombre)) {
      diris[idDe(nombre)] = { nombre: nombreDiris(nombre), resumen: r };
    } else {
      departamentos[idDe(nombre)] = { nombre, resumen: r, tendencia_semanal: curvas[nombre.toUpperCase()] || null };
    }
    if (/^DIRIS|^LIMA REGI/i.test(nombre)) {
      // Lima (departamento) = 4 DIRIS + Lima Región
      lima = lima || { casos_totales: 0, casos_confirmados: 0, casos_probables: 0, fallecidos_total: 0, fallecidos_por_dengue: esLepto ? null : 0, fallecidos_en_investigacion: esLepto ? null : 0, hospitalizados: esLepto ? 0 : null };
      for (const c of Object.keys(lima)) if (lima[c] !== null && typeof r[c] === 'number') lima[c] += r[c];
    }
  }
  if (lima) departamentos.lima = { nombre: 'LIMA', resumen: lima, tendencia_semanal: curvas.LIMA || null };

  // --- Distritos (mismo orden de columnas que la fuente anterior, más campos nuevos al final) ---
  const por_distrito = filasDe(g('tbl_dis')).map((f) => ({
    Departamento: f.Departamento, Provincia: f.Provincia, Distrito: f.Distrito,
    'Casos*': f['Casos**'], 'Incidencia* x100mil': f['Incidencia** x100mil'], 'Fallecidos*': f['Fallecidos***'],
    Confirmados: f.Confirmados == null ? null : f.Confirmados, Probables: f.Probables == null ? null : f.Probables,
    Hospitalizados: f['Hospitalizados**'] == null ? null : f['Hospitalizados**'],
    'Sin signos de alarma': f['Sin signos de alarma'] == null ? null : f['Sin signos de alarma'],
    'Con signos de alarma': f['Con signos de alarma'] == null ? null : f['Con signos de alarma'],
    Grave: f.Grave == null ? null : f.Grave,
  }));

  // --- Curso de vida y sexo ---
  const filasEdad = filasDe(g('tbl_edad_sexo'));
  const fila = (f) => ({ 'Casos total': f.Total, 'Casos confirmados': f.Confirmados, 'Casos probables': f.Secundario, '%': f['%'] });
  const por_etapa_de_vida = filasEdad.filter((f) => /curso|etapa/i.test(f['Dimensión'])).map((f) => ({ 'Etapa de vida': f['Categoría'], ...fila(f) }));
  const por_sexo = filasEdad.filter((f) => /sexo/i.test(f['Dimensión'])).map((f) => ({ Sexo: f['Categoría'], ...fila(f) }));

  return {
    fuente: 'CDC-MINSA - Sala situacional diaria (' + (esLepto ? 'leptospirosis' : 'dengue') + ')',
    url: 'https://app7.dge.gob.pe/maps2/shiny_sala_diaria_web/?enf=' + enf,
    enfermedad: enf,
    extraido_en: new Date().toISOString(),
    corte,
    nacional: { nombre: 'Nacional', resumen: resumenNac, tendencia_semanal: tendencia, por_departamento, por_distrito, por_etapa_de_vida, por_sexo },
    departamentos,
    diris,
  };
}

/** Versión liviana para el interactivo (~20 KB en vez de ~230 KB) */
function resumir(d) {
  const tend = (t) => t && { categorias: t.categorias, series: t.series.map((s) => ({ nombre: s.nombre, valores: s.valores })) };
  const pag = (p) => ({ nombre: p.nombre, resumen: p.resumen, tendencia_semanal: tend(p.tendencia_semanal) });
  return {
    fuente: d.fuente, url: d.url, enfermedad: d.enfermedad || 'dengue', corte: d.corte, extraido_en: d.extraido_en,
    nacional: { ...pag(d.nacional), por_departamento: d.nacional.por_departamento, por_sexo: d.nacional.por_sexo, por_etapa_de_vida: d.nacional.por_etapa_de_vida },
    // Distritos en formato compacto para el buscador: [departamento, provincia, distrito, casos, incidencia, fallecidos, en_investigacion]
    distritos: (d.nacional.por_distrito || []).map((f) => {
      const v = Object.values(f);
      const nom = String(v[2]);
      return [v[0], v[1], nom.replace(/\s*\*+\s*$/, ''), v[3], v[4], v[5], /\*\*/.test(nom) ? 1 : 0];
    }),
    departamentos: Object.fromEntries(Object.entries(d.departamentos).map(([k, v]) => [k, pag(v)])),
    diris: Object.fromEntries(Object.entries(d.diris).map(([k, v]) => [k, pag(v)])),
  };
}

/** "03-12-2026" -> "2026-12-03" (clave del histórico) */
function fechaClave(fecha) {
  const p = String(fecha || '').split('-');
  return p.length === 3 ? `${p[2]}-${p[1]}-${p[0]}` : '';
}

/**
 * Versión mínima de un corte anterior, para mostrar "cifra de la anterior actualización".
 * Recibe los datos completos (dengue.json / histórico) o el resumen.
 */
function compactarAnterior(d) {
  if (!d || !d.nacional) return null;
  const r = d.distritos ? d : resumir(d);
  const campos = (x) => {
    const s = (x && x.resumen) || {};
    return {
      casos_totales: s.casos_totales, casos_confirmados: s.casos_confirmados, casos_probables: s.casos_probables,
      fallecidos_por_dengue: s.fallecidos_por_dengue, fallecidos_en_investigacion: s.fallecidos_en_investigacion,
      fallecidos_total: s.fallecidos_total, hospitalizados: s.hospitalizados,
    };
  };
  const mapa = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, campos(v)]));
  return {
    corte: r.corte,
    nacional: campos(r.nacional),
    departamentos: mapa(r.departamentos),
    diris: mapa(r.diris),
    // distrito -> [casos, incidencia, fallecidos]
    distritos: Object.fromEntries((r.distritos || []).map((f) => [f[0] + '|' + f[1] + '|' + f[2], [f[3], f[4], f[5]]])),
  };
}

if (typeof module !== 'undefined') module.exports = { parseSalaDengue, resumir, fechaClave, compactarAnterior, convertirShiny, leerKpis, corteDe };
if (typeof window !== 'undefined') window.parseSalaDengue = parseSalaDengue;

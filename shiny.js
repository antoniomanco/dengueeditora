/**
 * Cliente mínimo de la Sala Situacional Diaria (aplicación Shiny del CDC-MINSA).
 * https://app7.dge.gob.pe/maps2/shiny_sala_diaria_web/?enf=dengue
 *
 * La sala no tiene API: el navegador abre un WebSocket (SockJS + Shiny Server),
 * envía los valores de sus controles y el servidor responde con las tablas y
 * gráficos ("values"). Este módulo hace lo mismo desde Node.
 *
 * Protocolo (verificado en dic. 2026):
 *   wss://.../__sockjs__/n=<id18>/<srv3>/<sesion8>/websocket
 *   servidor -> 'o' (abierto), 'h' (latido), 'a["..."]' (mensajes)
 *   cliente  -> '["<idHex>#0|o|"]'  abre el canal 0
 *               '["<idHex>#0|m|{json}"]'  mensaje de Shiny (init, update)
 *               '["ACK <idHex>"]'  confirma lo recibido
 */

const WS_BASE = (typeof process !== 'undefined' && process.env && process.env.SALA_WS_BASE) || 'wss://app7.dge.gob.pe/maps2/shiny_sala_diaria_web/__sockjs__/';

// Salidas que se piden; las demás se marcan ocultas para que el servidor no las calcule (el mapa pesa 1,3 MB)
const VISIBLES = ['kpi_row', 'fig_tendencia', 'tbl_dep', 'tbl_dis', 'tbl_edad_sexo', 'grid_territorial', 'foot_tbl_dep', 'foot_tbl_dis', 'ctx_enf', 'es_lepto'];
const OCULTAS = ['mapa_peru', 'tbl_casos_sem', 'tbl_hosp_sem', 'tbl_def_sem', 'fig_sexo_edad', 'tit_terr', 'dl_terr_img', 'tit_mapa', 'dl_mapa_img',
  'tit_tbl_etapa', 'dl_tbl_edad_sexo', 'lbl_pill_dep', 'tit_tbl_dep', 'dl_tbl_dep', 'tit_tbl_dis', 'dl_tbl_dis', 'tit_casos_sem', 'dl_casos_sem',
  'tit_hosp_sem', 'dl_hosp_sem', 'tit_def_sem', 'dl_def_sem', 'foot_def_sem', 'ctx_ambito'];
const REQUERIDAS = ['tab-kpi_row', 'tab-fig_tendencia', 'tab-tbl_dep', 'tab-tbl_dis', 'tab-tbl_edad_sexo', 'tab-grid_territorial'];

const azar = (n, abc) => Array.from({ length: n }, () => abc[Math.floor(Math.random() * abc.length)]).join('');

function entradasIniciales(enf) {
  const d = {
    'tab-tend_modo': 'SEMANAL', 'tab-edad_tipo': 'CASOS', 'tab-sel_enf': enf.toUpperCase(), 'tab-tabs_main': 'Tendencias',
    'tab-pills_tendencias': 'Tendencia general', 'tab-pills_indicadores': 'pill_dep', 'tab-pills_matrices': 'casos_sem',
    'tab-run:shiny.action': 0, 'tab-sel_dep': 'TODOS', 'tab-sel_prov': 'TODAS', 'tab-sel_dist': 'TODOS',
    'tab-sel_diresa': 'LIMA REGIÓN', 'tab-sel_ambito': 'DEP',
    '.clientdata_pixelratio': 1, '.clientdata_url_protocol': 'https:', '.clientdata_url_hostname': 'app7.dge.gob.pe',
    '.clientdata_url_port': '', '.clientdata_url_pathname': '/maps2/shiny_sala_diaria_web/', '.clientdata_url_search': '?enf=' + enf,
    '.clientdata_url_hash_initial': '', '.clientdata_url_hash': '', '.clientdata_singletons': '',
    '.clientdata_output_tab-fig_tendencia_width': 900, '.clientdata_output_tab-fig_tendencia_height': 400,
  };
  for (const o of VISIBLES) d[`.clientdata_output_tab-${o}_hidden`] = false;
  for (const o of OCULTAS) d[`.clientdata_output_tab-${o}_hidden`] = true;
  // Curvas por departamento (tarjetas de "tendencia territorial")
  for (let i = 1; i <= 30; i++) {
    d[`.clientdata_output_tab-fig_terr_${i}_hidden`] = false;
    d[`.clientdata_output_tab-fig_terr_${i}_width`] = 400;
    d[`.clientdata_output_tab-fig_terr_${i}_height`] = 200;
  }
  return d;
}

/**
 * Consulta la sala y devuelve los "values" de Shiny.
 * @param {'dengue'|'leptospirosis'} enf
 * @param {{WebSocket?: Function, timeoutMs?: number}} opciones  por defecto usa el WebSocket nativo (Node 22+)
 */
function consultarSala(enf, { WebSocket = globalThis.WebSocket, timeoutMs = 22000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== 'function') { reject(new Error('Este entorno no tiene WebSocket: se necesita Node.js 22 o superior')); return; }
    const url = `${WS_BASE}n=${azar(18, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')}/${azar(3, '0123456789')}/${azar(8, 'abcdefghijklmnopqrstuvwxyz0123456789')}/websocket`;
    const ws = new WebSocket(url, {
      headers: { Origin: 'https://app7.dge.gob.pe', 'User-Agent': 'Mozilla/5.0 (interactivo de dengue; +https://andina.pe)' },
    });
    const values = {};
    const errores = {};
    let salida = 0;
    let terminado = false;
    const enviar = (m) => ws.send(JSON.stringify([(salida++).toString(16).toUpperCase() + '#' + m]));

    const terminar = (motivo) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(reloj);
      try { ws.close(); } catch (e) { /* nada */ }
      const faltan = REQUERIDAS.filter((k) => !(k in values));
      if (faltan.length) reject(new Error(`La sala no envió ${faltan.join(', ')} (${motivo})` + (Object.keys(errores).length ? ' · errores: ' + JSON.stringify(errores).slice(0, 300) : '')));
      else resolve(values);
    };
    const completo = () => {
      if (!REQUERIDAS.every((k) => k in values)) return false;
      const n = (String(values['tab-grid_territorial'].html || '').match(/id="tab-fig_terr_\d+"/g) || []).length;
      for (let i = 1; i <= n; i++) if (!(`tab-fig_terr_${i}` in values)) return false;
      return true;
    };
    const reloj = setTimeout(() => terminar('tiempo agotado'), timeoutMs);

    ws.onerror = (e) => { if (!terminado) { terminado = true; clearTimeout(reloj); reject(new Error('WebSocket: ' + (e && e.message ? e.message : 'error de conexión'))); } };
    ws.onclose = () => terminar('conexión cerrada');
    ws.onmessage = (e) => {
      const d = String(e.data);
      if (d === 'o') {
        enviar('0|o|');
        enviar('0|m|' + JSON.stringify({ method: 'init', data: entradasIniciales(enf) }));
        return;
      }
      if (d[0] !== 'a') return; // 'h' = latido
      let lote;
      try { lote = JSON.parse(d.slice(1)); } catch (err) { return; }
      for (const msg of lote) {
        const m = /^([0-9A-F]+)#0\|m\|([\s\S]*)$/.exec(msg);
        if (!m) continue;
        ws.send(JSON.stringify(['ACK ' + (parseInt(m[1], 16) + 1).toString(16).toUpperCase()]));
        let j;
        try { j = JSON.parse(m[2]); } catch (err) { continue; }
        if (j.values) Object.assign(values, j.values);
        if (j.errors) Object.assign(errores, j.errors);
      }
      if (completo()) terminar('completo');
    };
  });
}

module.exports = { consultarSala, entradasIniciales };

# Dengue y leptospirosis en el Perú — Agencia Andina y Diario Oficial El Peruano

Interactivo accesible con los casos de **dengue** y **leptospirosis** de la Sala Situacional
Diaria del CDC-MINSA, actualizado automáticamente cada 10 minutos en Netlify.

## Fuente de datos

Desde diciembre de 2026 el Minsa publica la sala en una aplicación **Shiny**:

- Dengue: https://app7.dge.gob.pe/maps2/shiny_sala_diaria_web/?enf=dengue
- Leptospirosis: la misma aplicación, con el selector "Leptospirosis".

La aplicación no tiene una API: envía los datos por una conexión WebSocket mientras la página
está abierta. `shiny.js` hace lo mismo que el navegador (abre la conexión, pide las tablas y las
recibe) y `parser.js` las convierte al formato del interactivo. La página anterior
(`sala_diaria_dengue.html`) dejó de actualizarse el 12-12-2026.

Cada consulta tarda entre 3 y 6 segundos (las dos enfermedades se piden en paralelo), muy por
debajo del límite de 30 segundos de Netlify.

## Qué hay en esta carpeta

| Archivo | Para qué sirve |
|---|---|
| `index.html` | El interactivo (selector Dengue/Leptospirosis, buscador, cifras, mapa, gráfico y tablas) |
| `netlify/functions/actualizar-dengue.mjs` | Consulta la sala cada 10 minutos (dengue y leptospirosis) |
| `netlify/functions/api-dengue.mjs` | Publica la API `/api/dengue/...` y `/api/leptospirosis/...` |
| `shiny.js` | Cliente de la aplicación Shiny del Minsa |
| `parser.js` | Convierte los datos de la sala al formato del interactivo |
| `netlify.toml`, `package.json` | Configuración de Netlify (no hay que tocar nada) |

Requiere Node.js 22 o superior (Netlify usa Node 24 en los sitios nuevos).

## Subirlo a GitHub (desde el navegador)

1. Descomprima el ZIP en su computadora.
2. En el repositorio: **Add file → Upload files** en la página principal.
3. Arrastre **todo lo que hay dentro** de la carpeta, incluida la carpeta `netlify`. Pulse **Commit changes**.
4. Compruebe que se vean `index.html`, `shiny.js`, `parser.js`, `netlify.toml`, `package.json`
   y `netlify/functions` con dos archivos `.mjs`.
5. Puede borrar `server.js` y `extractor.js` si siguen en el repositorio: ya no se usan.

## Publicarlo en Netlify

1. **Add new project → Import an existing project → GitHub** y elija el repositorio.
2. No cambie nada y pulse **Deploy** / **Start building**.
3. Si aparece como privado: **Project configuration → General → Visitor access → Project visibility → Public**.
4. Opcional: variable de entorno `CORS_ORIGIN` = `https://andina.pe`.
5. En la siguiente hora múltiplo de 10 abra `https://SU-SITIO.netlify.app/api/dengue/estado`
   y `https://SU-SITIO.netlify.app/api/leptospirosis/estado`: deben decir `"resultado":"datos nuevos"`.

## Insertarlo en andina.pe

```html
<!-- Dengue -->
<iframe src="https://SU-SITIO.netlify.app/?enf=dengue" title="Dengue en el Perú: casos y fallecidos"
        style="width:100%;height:2400px;border:0" loading="lazy"></iframe>

<!-- Leptospirosis -->
<iframe src="https://SU-SITIO.netlify.app/?enf=leptospirosis" title="Leptospirosis en el Perú: casos y fallecidos"
        style="width:100%;height:2400px;border:0" loading="lazy"></iframe>
```

El lector puede cambiar de enfermedad con los botones de la parte superior.

## API

`{enf}` = `dengue` o `leptospirosis`

```
/api/{enf}/resumen                 datos para el interactivo (incluye distritos y cifras anteriores)
/api/{enf}                         todo
/api/{enf}/nacional
/api/{enf}/departamentos/piura
/api/{enf}/diris/diris-lima-norte
/api/{enf}/estado                  última consulta y fecha de corte
/api/{enf}/historico               fechas guardadas
/api/{enf}/historico/2026-12-14    datos de un día
```

## Cosas a saber

- El Minsa actualiza la sala de lunes a viernes (excepto feriados), con fecha de corte 08:00.
- La sala nueva ya no trae fallecidos por curso de vida y sexo: esas tablas muestran casos confirmados.
- Las curvas por departamento llegan solo para los 18 departamentos con más casos; para el resto
  el interactivo muestra la curva nacional y lo indica.
- Si el Minsa cambia la aplicación, `/api/{enf}/estado` mostrará `"resultado":"error: ..."` y la
  página seguirá mostrando los últimos datos buenos.
- Fuente que debe citarse: Centro Nacional de Epidemiología, Prevención y Control de Enfermedades (CDC-MINSA).

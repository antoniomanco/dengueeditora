# Datos de dengue y leptospirosis (Sala Situacional Diaria del CDC-MINSA)

Este repositorio **no necesita servidor ni pago**:

1. **GitHub Actions** consulta cada 10 minutos la sala del Minsa
   (https://app7.dge.gob.pe/maps2/shiny_sala_diaria_web/?enf=dengue) y guarda los datos en `data/`.
2. **GitHub Pages** publica esos archivos JSON en internet.
3. El **interactivo** (un HTML estático) se sube a portal.andina.pe o enlinea.pe y lee esos JSON.

Ambos servicios son gratuitos en repositorios **públicos**. Los datos del Minsa son públicos.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `.github/workflows/actualizar.yml` | Programa la consulta cada 10 minutos (copia visible: `workflow-actualizar.yml`) |
| `scripts/actualizar.mjs` | Consulta la sala y escribe los JSON |
| `shiny.js` | Cliente de la aplicación Shiny del Minsa (la sala no tiene API) |
| `parser.js` | Convierte los datos al formato del interactivo |
| `index.html` | Copia del interactivo (también se ve en GitHub Pages) |
| `data/` | Lo crea la primera ejecución: `dengue-resumen.json`, `leptospirosis-resumen.json`, `estado-*.json` e `historico/` |

## Paso 1. Crear el repositorio

1. En GitHub: **+ → New repository**. Nombre: **`dengueeditora`**. Visibilidad: **Public**. Sin README.
2. **uploading an existing file** → arrastre todo lo de esta carpeta **menos** `.github` → **Commit changes**.
3. Cree el flujo automático: pestaña **Actions** → **set up a workflow yourself** →
   borre el contenido de ejemplo, pegue el contenido de `workflow-actualizar.yml`,
   cambie el nombre del archivo de `main.yml` a `actualizar.yml` y pulse **Commit changes**.

## Paso 2. Dar permiso de escritura al flujo

**Settings → Actions → General → Workflow permissions → Read and write permissions → Save.**
(Sin esto el flujo consulta la sala pero no puede guardar los datos.)

## Paso 3. Ejecutarlo la primera vez

**Actions → Actualizar datos de dengue y leptospirosis → Run workflow**. En 1 o 2 minutos debe
aparecer la carpeta `data/` en el repositorio. Después se ejecuta solo cada 10 minutos (GitHub
puede retrasarlo unos minutos).

## Paso 4. Activar GitHub Pages

**Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: main / (root) → Save.**

En 1 o 2 minutos los datos quedan en:

- https://antoniomanco.github.io/dengueeditora/data/dengue-resumen.json
- https://antoniomanco.github.io/dengueeditora/data/leptospirosis-resumen.json
- https://antoniomanco.github.io/dengueeditora/data/estado-dengue.json (fecha de corte y última actualización)

## Paso 5. Subir el interactivo al servidor

Suba el `index.html` de la carpeta `portal-andina` a una carpeta nueva del servidor, por ejemplo
`/edpespeciales/2026/dengue-leptospirosis-2026/index.html`, igual que los otros interactivos.

El interactivo ya apunta a `https://antoniomanco.github.io/dengueeditora/data/{enf}-resumen.json`.
Si el repositorio tiene otro nombre o está en otra cuenta, cambie esa línea en el `index.html`
(busque `DATOS_GITHUB`).

Para abrir directamente leptospirosis: `index.html?enf=leptospirosis`.

## Cosas a saber

- GitHub desactiva las tareas programadas de un repositorio público si pasan **60 días sin
  cambios**. Como los datos cambian casi cada día, no debería pasar; si ocurre, aparece un aviso
  en **Actions** con un botón para reactivarlas.
- Si la sala del Minsa cambia de formato, la ejecución sale en rojo en **Actions** (GitHub avisa
  por correo) y el interactivo sigue mostrando los últimos datos buenos.
- Si la conexión a GitHub falla, el interactivo muestra datos de ejemplo con un aviso.
- Fuente que debe citarse: Centro Nacional de Epidemiología, Prevención y Control de Enfermedades (CDC-MINSA).

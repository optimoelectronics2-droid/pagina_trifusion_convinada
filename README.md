# Catálogo Trifusion Technologies

Catálogo público estático para GitHub Pages. Los productos se cargan desde `data/`, se presentan con paginación y filtros del cliente, y consultan precios e imágenes del catálogo público revisado de Omega.

## Publicación

El flujo de GitHub Actions publica automáticamente cada cambio en la rama `main`.

## Datos y actualización

La página consulta los archivos estáticos cada 30 segundos. La conexión en vivo con Google Sheets requiere que el libro y el Apps Script estén instalados y publicados desde Google Drive; el endpoint aún no se configura en `js/config.js`.

La tienda de Omega se vuelve a revisar desde el proyecto de origen antes de actualizar los archivos del catálogo.

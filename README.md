# Visor de Delimitación de Fajas Marginales

AAA Cañete - Fortaleza

Visor web de cuencas, delimitaciones de faja marginal y máximos hidráulicos. La versión inicial reúne Leticia, Pucará, Alcaparrosa, Quisquichaca (Arahuay), Huerta Vieja, Cocayalta, Caracol y Cañón. Cada escenario conserva su periodo de retorno y los datos del estudio correspondiente.

## Funciones

- Todos los tramos permanecen en el mismo mapa. Seleccionar una cuenca cambia la ficha y el hidrograma.
- Consulta de tirante y velocidad máximos en la celda original; las unidades son m y m/s. Las celdas sin dato se identifican expresamente.
- Hidrogramas de entrada/salida, Cv y factor de bulking cuando están disponibles en el estudio.
- Linderos amarillos, hitos triangulares verdes y etiquetas; contornos y subunidades de cuenca.
- Importación temporal de SHP en ZIP, KML y KMZ dentro del navegador. El ZIP requiere .shp, .shx, .dbf y .prj. Las capas importadas se pierden al recargar.

## Datos y consulta

`catalogo.json` reúne los estudios y sus documentos de respaldo. `capas.json` identifica las capas disponibles. `mapas/` contiene imágenes de visualización; `datos/` conserva los valores Float32 originales en bloques comprimidos sin pérdida. La consulta no estima valores a partir del color ni utiliza los mapas reducidos.

La resolución y el sistema de coordenadas originales se guardan en los metadatos de cada capa. Las coordenadas del clic se transforman con Proj4 y se consulta la celda mediante el mismo criterio que el visor local. Se conservan ceros válidos y se diferencian de las celdas sin dato. Los TIFF, VRT, HDF y DSS de origen se mantienen en el proyecto de preparación y no son necesarios para ejecutar esta web.

La imagen satelital procede de Esri World Imagery y conserva su atribución. Las bibliotecas se incluyen en `vendor/` con sus versiones y licencias. La visualización por tiempos permanece en pausa.

## Publicación

En Settings > Pages, elegir Deploy from a branch, rama `main`, carpeta `/ (root)`. GitHub publica el sitio cuando se actualiza esa rama. El archivo `.nojekyll` mantiene los archivos preparados sin transformaciones. El visor admite la subcarpeta de un sitio de proyecto (`usuario.github.io/repositorio/`) y no requiere un servidor Python en producción.

## Actualizar estudios

En el proyecto de preparación local, registrar el estudio en `catalogo.json`, conservar las capas vectoriales e hidrogramas en `dist/` y los resultados numéricos en `insumos/<id>/`. Ejecutar `Preparar_GitHub.cmd`, validar la exportación y ejecutar `Publicar_GitHub.cmd`. El preparador reutiliza las capas cuya huella de origen no cambió y vuelve a generar las modificadas.

Las referencias a resoluciones e informes corresponden a cada tramo. Los resultados hidráulicos no reemplazan las delimitaciones aprobadas ni sus documentos de respaldo.

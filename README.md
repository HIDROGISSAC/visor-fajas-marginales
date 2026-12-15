# Visor de Delimitación de Fajas Marginales

AAA Cañete - Fortaleza

Visor web de cuencas, delimitaciones de faja marginal y máximos hidráulicos. Reúne Leticia, Pucará, Alcaparrosa, Quisquichaca (Arahuay), Huerta Vieja, Cocayalta, Caracol, Cañón, Río Seco–Caballero y Viscas. Cada escenario conserva su periodo de retorno y los datos del estudio correspondiente.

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

Río Seco–Caballero usa el plan `TR100_RS` (`MODELO_RIO_SECO.p02`), Cv 35 %, entrada líquida cada 15 minutos y resultados de entrada con sólidos y salida cada minuto. La cartografía oficial de la R.D. 0387-2025-ANA-AAA.CF aporta dos linderos y 95 hitos (47 derechos y 48 izquierdos). La R.D. 0595-2025 precisa el Visto de aquella resolución. Las cinco subcuencas proceden de `Cuenca_Rio_Seco.shp`: se seleccionaron los polígonos con `Descriptio` informado y se conservaron esos nombres para los rótulos. La autointersección de Pampay se reparó en la copia de visualización sin modificar el SHP ni su área. El contorno exterior reúne las cinco subcuencas y el hidrograma sigue correspondiendo al modelo hidráulico del tramo.

Viscas usa `Modelo_viscas.p01`, plan `Plan1`, flujo `TR100` y Cv 35 %. El hidrograma reúne las entradas `Entrada1` y `entrada2`, cuya suma se identifica en las etiquetas; la entrada líquida conserva intervalos de cinco minutos y los caudales calculados, de un minuto. Las cinco subunidades SU1–SU5 y su contorno proceden de `Cuenca_viscas.sqlite/subbasin2d` (19,8982 km²). Los GeoTIFF máximos conservan la celda original de 0,10 m. Las 116 coordenadas de los hitos coinciden con los cuadros de la R.D. 0832-2025-ANA-AAA.CF: 51 derechos y 42 izquierdos del cauce principal, y 8 derechos y 15 izquierdos del aportante. Los cuatro linderos se trazaron por esos puntos, ordenados dentro de cada margen y cauce. Se conserva la numeración publicada, incluido el salto de HI-21 a HI-27, sin agregar hitos. La ficha indica que las líneas proceden de los cuadros de coordenadas de la RD.

## Publicación

En Settings > Pages, elegir Deploy from a branch, rama `main`, carpeta `/ (root)`. GitHub publica el sitio cuando se actualiza esa rama. El archivo `.nojekyll` mantiene los archivos preparados sin transformaciones. El visor admite la subcarpeta de un sitio de proyecto (`usuario.github.io/repositorio/`) y no requiere un servidor Python en producción.

## Actualizar estudios

En el proyecto de preparación local, registrar el estudio en `catalogo.json`, conservar las capas vectoriales e hidrogramas en `dist/` y los resultados numéricos en `insumos/<id>/`. Ejecutar `Preparar_GitHub.cmd`, validar la exportación y ejecutar `Publicar_GitHub.cmd`. El preparador reutiliza las capas cuya huella de origen no cambió y vuelve a generar las modificadas.

Las referencias a resoluciones e informes corresponden a cada tramo. Los resultados hidráulicos no reemplazan las delimitaciones aprobadas ni sus documentos de respaldo.

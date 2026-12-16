# Visor de Delimitación de Fajas Marginales

AAA Cañete - Fortaleza

El inventario reúne 299 fichas de delimitación, 20.150 hitos vigentes y 478 líneas de lindero. Catorce fichas incluyen resultados hidráulicos; las otras 285 conservan un identificador estable para añadir los modelos posteriormente. Se puede buscar por cuenca, nombre, resolución o distrito y distinguir las fichas con resultados de las que todavía no los tienen. Los hitos se agrupan al alejar el mapa; al acercarse se muestran los triángulos y etiquetas. La selección de una ficha conserva visibles las demás capas.

La base procede de `Faja_Marginal.shp` y `Hitos_FM2019_V3.shp` facilitados por el usuario. Se incorporan los hitos con `ESTADO=VIGENTE` y resolución identificable. Las líneas se vinculan mediante su resolución y la coincidencia de vértices con hitos vigentes, o por vigencia expresamente consignada. Se excluyen registros no vigentes, observados o anulados. Se mantienen 88 líneas pendientes de vinculación, 12 no vigentes y tres sin geometría en el informe local `publicacion/qa/catalogo_aaa/lineas-por-revisar.csv`; no se presentan como delimitaciones vigentes confirmadas. La incorporación del inventario no equivale a una revisión jurídica individual de todas las resoluciones.

Visor web de cuencas, delimitaciones de faja marginal y máximos hidráulicos. Reúne Leticia, Pucará, Alcaparrosa, Quisquichaca (Arahuay), Huerta Vieja, Cocayalta, Caracol, Cañón, Río Seco–Caballero, Viscas, los tramos I, II y III del río Chillón en Huaros y la confluencia de Potura con el Chillón en Obrajillo. Cada escenario conserva los datos de su estudio y su periodo de retorno cuando está identificado.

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

El río Chillón – Tramo III (Huaros) usa los máximos de `PTr50.zip`, con píxeles de 0,10 m en UTM WGS 84 18S. La R.D. 0689-2025-ANA-AAA.CF corresponde al tramo 109+000–112+900 (3,90 km); se incorporaron sus dos linderos y 54 hitos, cuyos vértices coinciden. Por indicación del usuario se utiliza la hoja `corregido` de `Hietograma_T03.xlsx`: 424 caudales cada tres minutos, pico de 117,56 m³/s. Entrada y salida comparten esa serie proporcionada; no se interpreta la salida como una extracción independiente del HDF. El modelo de río no incorpora Cv, factor de bulking ni Cv máximo; sus tarjetas no se muestran. El paquete suministrado no contiene una delimitación hidrológica de cuenca.

El río Chillón – Tramo I (Huaros) corresponde a las progresivas 97+860–99+400, R.D. 0987-2025-ANA-AAA.CF: 1,54 km, dos linderos y 31 hitos. Se conservan los TIFF máximos de `planTr50_v2`, con celda de 0,50 m. Sus hidrogramas se extrajeron de `MODELO_CHILLON.dss`, seleccionando exclusivamente el identificador `planTr50_v2` y los caudales de BC Line 1 y BC Line 2. Cada serie tiene 451 registros cada tres minutos; los picos son 154,9213 m³/s de entrada y 155,8054 m³/s de salida. El HDF p01 y Backup.u01 incluidos en el paquete corresponden a otra corrida y no alimentan estos hidrogramas. La ficha de flujo de río no muestra parámetros de Cv. El archivo no incluye una delimitación hidrológica de cuenca.

El río Chillón – Tramo II (Huaros), progresivas 102+650–105+500, corresponde a la R.D. 0990-2025-ANA-AAA.CF: 2,85 km, dos linderos y 47 hitos (21 derechos y 26 izquierdos), todos cotejados con las coordenadas de la RD. El archivo `Modelo.zip` conserva la corrida completa `Modelo.p01` / `Plan1`, flujo `TR50`, geometría g01 y simulación 01Mar2000 08:39–21:54. Se publican los VRT máximos `Depth (Max)22` y `Velocity (Max)22` registrados bajo ese plan en RAS Mapper, con sus dos TIFF dependientes y celda de 0,10 m; se preservan sus archivos y transformación originales. Los TIFF procesados `*_ok` y el HDF `snapshot` al 9 % no se utilizan. La entrada y salida proceden del HDF de la corrida completa: 796 registros por serie cada minuto, con picos de 140,4100 y 140,3586 m³/s. El modelo es líquido y no muestra parámetros de Cv. El paquete no incluye un polígono identificado de cuenca hidrológica.

Potura y Chillón–Obrajillo usan el modelo Iber 2.6 `model 2.0`, con entradas constantes de 2,272 y 50,397 m³/s y una salida conjunta calculada durante 40 minutos. Los mapas proceden de `Maps of Maximums`, con celda de 0,20 m; se cotejaron las 306.086.552 celdas de cada conversión ASC a GeoTIFF sin diferencias. El ASC no declara proyección: se asignó WGS84/UTM 18S por correspondencia con las coordenadas oficiales de ambos cauces, conservando la malla y todos sus valores. Los tiempos reales del reporte Iber se mantienen aunque no sean uniformes. El HEC-HMS regional proporcionado contiene una corrida de 100 años cuyos picos no coinciden con las entradas de Iber, por lo que el escenario se identifica por sus caudales y su TR queda pendiente de confirmar. No se publica un polígono de cuenca sin identificación suficiente.

Los cuatro linderos y 352 hitos de este estudio coinciden con los cuadros anexos de la R.D. 0096-2025-ANA-AAA.CF: Potura tiene 180 hitos (110/70) y Chillón–Obrajillo 172 (80/92). El texto general de la RD presenta otros conteos; se conservan las coordenadas y numeración de los anexos, incluido el salto HI46 a HI48 del Chillón. Las dos líneas de Potura se identificaron por coincidencia de todos sus vértices con esos anexos; el SHP original rotula las cuatro líneas como CHILLON. Se preserva ese rótulo de origen en `NOM_FUE_ORIGINAL` y no se modifica la geometría.

## Publicación

En Settings > Pages, elegir Deploy from a branch, rama `main`, carpeta `/ (root)`. GitHub publica el sitio cuando se actualiza esa rama. El archivo `.nojekyll` mantiene los archivos preparados sin transformaciones. El visor admite la subcarpeta de un sitio de proyecto (`usuario.github.io/repositorio/`) y no requiere un servidor Python en producción.

## Actualizar estudios

En el proyecto de preparación local, registrar el estudio en `catalogo.json`, conservar las capas vectoriales e hidrogramas en `dist/` y los resultados numéricos en `insumos/<id>/`. Para una ficha del inventario ya publicada, añadir sus escenarios al mismo identificador estable y mantener sus referencias cartográficas; las fichas sin resultados conservan `escenarios: []`. Los GeoJSON compartidos se separan por `FM_ID`, sin descargar una copia por ficha. Ejecutar `Preparar_GitHub.cmd`, validar la exportación y ejecutar `Publicar_GitHub.cmd`. El preparador reutiliza las capas cuya huella de origen no cambió y vuelve a generar las modificadas.

Las referencias a resoluciones e informes corresponden a cada tramo. Los resultados hidráulicos no reemplazan las delimitaciones aprobadas ni sus documentos de respaldo.

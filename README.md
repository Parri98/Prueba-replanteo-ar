# TopoAR Web V1 — Muro Exterior / Salto de Losa

Prototipo web para visualizar mediante **GPS y cámara del móvil** puntos topográficos importados desde TXT y una geometría lineal interpretada a partir del plano de prueba.

## Proyecto de referencia de esta versión

Esta V1 se ha adaptado al formato del archivo TXT facilitado:

```txt
ID  ESTE  NORTE  COTA  CODIGO
1   240911.323  4132766.482  0.000  MU_EXT
```

Sistema de referencia configurado:

```txt
ETRS89 / UTM huso 30N — EPSG:25830
```

A partir del plano PDF, la app interpreta provisionalmente la capa `MU_EXT` como un perímetro cerrado:

```txt
1 → 2 → 3 → ... → 16 → 1
```

Los puntos `SALTO_LOSA` se muestran diferenciados, pero **no se unen automáticamente**, porque el TXT no contiene la geometría lineal completa de esos saltos.

## Qué incluye

- Importación de TXT/CSV separado por espacios, comas o punto y coma.
- Lectura de ID, Este, Norte, Cota y Código.
- Conversión EPSG:25830 a latitud/longitud en el navegador.
- Visualización del contorno `MU_EXT` en el plano 2D.
- Interruptor para activar o desactivar el cierre automático de `MU_EXT`.
- Visualización independiente de puntos `SALTO_LOSA`.
- GPS de alta precisión del dispositivo, con lectura de precisión declarada.
- Listado de vértices cercanos por distancia y rumbo.
- Cámara trasera con indicadores aproximados de puntos cercanos.
- Ajuste manual de orientación de brújula.

## Limitación crítica

Esta V1 es un **visor orientativo**, no un sistema de replanteo. La cámara indica dirección y distancia hacia vértices, pero la línea no queda fijada al suelo con precisión topográfica. No se debe utilizar para marcar ni validar puntos en obra.

## Publicación en GitHub Pages

1. Crea un repositorio, por ejemplo `topoar-web`.
2. Sube `index.html`, `styles.css`, `app.js`, `README.md` y la carpeta `data`.
3. Entra en **Settings > Pages**.
4. Selecciona **Deploy from a branch**, rama `main` y carpeta `/root`.
5. Abre el enlace generado desde el móvil.

GitHub Pages ofrece HTTPS, necesario para cámara y GPS.

## Uso con el TXT real

No incluyas ficheros reales de obra en el repositorio. La web incorpora solo un fichero ficticio de demostración. En el móvil, pulsa **Cargar archivo TXT** y selecciona tu archivo local: el procesamiento se realiza en el navegador.

## Siguiente evolución

Para dibujar exactamente los saltos de losa y cualquier otra geometría del plano, la siguiente versión debería cargar:

- un DXF con líneas/polilíneas, o
- un archivo auxiliar de líneas exportado desde CAD, o
- líneas creadas manualmente en la propia web.

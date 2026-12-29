# Código del navegador: se edita en `fuente/`, nunca el publicado

Las páginas y scripts que ve el navegador se publican ofuscados. El código legible vive en `fuente/`
(misma ruta que el archivo publicado). Los archivos están listados en `tools/ofuscar/archivos.json`.

Después de cualquier cambio en `fuente/`:

```
cd tools/ofuscar && npm install    # una sola vez
node tools/ofuscar/ofuscar.mjs     # regenera los publicados
```

y se commitean juntos la fuente y el publicado. `node tools/ofuscar/ofuscar.mjs --check` falla si algún
publicado quedó desactualizado (lo corre también GitHub en cada push).

Un `<script data-no-ofuscar>` se publica tal cual (para líneas que el servidor reemplaza por texto).

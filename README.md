# Merlin · Patrón del dólar futuro

Página de proyección intradía del DLR (plan Premium y administrador) y base de datos de velas de 1 minuto.

- `data/meses/DLR_<MES>.json`: base cargada (JUL26 a DIC26). El 03/08 y el 31/08 de AGO26 están reconstruidos desde los % guardados (sin volumen).
- `data/patrones/<MES>.json`: patrón vigente (días, base, meses fuente comprimidos). La página usa el más nuevo.
- El Merlin ROFEX Bot manda cada día, después de las 15:10, las velas del contrato del mes en curso a `POST /api/velas`; quedan en el volumen (`DATA_DIR`).

Variables en Railway: `CLAVE_ROFEXBOT` (la misma que `CLAVE_PATRON` del ROFEX Bot), `DATA_DIR=/data` con un volumen montado en `/data`.

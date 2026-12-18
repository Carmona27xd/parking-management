# Estacionamiento

App web de portafolio para operar un estacionamiento de una sucursal. Incluye entrada por placa, ocupación, cobro y salida, turnos de caja, comprobantes, historial reciente, acceso por roles y auditoría de operaciones.

## Arranque local

Para preparar un servidor con HTTPS, secretos y respaldos consulta la [guía de despliegue](deploy/README.md). La configuración de producción usa `compose.production.yaml` y el proyecto `parking-production`, separados del Compose local que se describe aquí.

Con Docker Desktop iniciado, desde esta carpeta ejecuta:

```powershell
$env:PARKING_ADMIN_PASSWORD = 'elige-una-clave-segura-de-al-menos-12-caracteres'
docker compose up --build -d
```

Abre [http://localhost:8080](http://localhost:8080) e inicia sesión con el usuario `admin` y la contraseña configurada. El primer arranque compila Java y Vue, inicia PostgreSQL y aplica las migraciones de Flyway. Java, Maven y Node.js se usan dentro de los contenedores. Si el puerto está ocupado, define `PARKING_PORT` antes de levantar Compose.

La contraseña inicial debe tener al menos 12 caracteres y como máximo 72 bytes UTF-8. Solo se utiliza para crear el primer administrador si no existe un administrador; cambiar la variable no cambia una contraseña ya guardada. No guardes contraseñas reales en el repositorio.

## Datos ficticios para pruebas locales

Con los servicios locales iniciados, carga el conjunto de demostración:

```powershell
docker compose --profile tools run --rm seed
```

Agrega **4500 estancias** con placas `ZZ000001` a `ZZ004500`, distribuidas en los últimos 90 días. Incluye pagos en efectivo y tarjeta, tarifas históricas, comprobantes, auditoría, accesos y 270 turnos de caja (267 cerrados con diferencias de efectivo y tres abiertos). Algunas salidas históricas no tienen pago, para probar ese caso. Hasta seis vehículos quedan dentro, según la disponibilidad, dejando un lugar libre cuando es posible. Los registros auxiliares se agregan además de las 4500 estancias.

| Usuario | Rol |
| --- | --- |
| `demo.admin` | Administrador |
| `demo.encargado` | Encargado |
| `demo.cajero1`, `demo.cajero2`, `demo.cajero3` | Operador |

Todos usan la contraseña local **`DemoParking2026!`**. Abre [http://localhost:8080](http://localhost:8080) para probar filtros, paginación, reportes, CSV y cobros. Los cajeros ya tienen turno abierto; el administrador debe abrir el suyo para cobrar.

La carga conserva los datos existentes, las contraseñas y la configuración del estacionamiento. Se ejecuta en una transacción y guarda un marcador en `local_demo_seed`: repetir el comando no duplica registros, actualiza fechas ni deshace operaciones manuales. Si ya existe un usuario o placa reservados sin ese marcador, aborta sin cambios. No borres el volumen si quieres conservar tu trabajo.

Este servicio pertenece exclusivamente al Compose local, exige el usuario local de PostgreSQL con privilegios de superusuario y no está disponible en `compose.production.yaml`. No se ejecuta automáticamente ni mediante migraciones Flyway.

## Identidad del vehículo

En **Registrar entrada**, escribe la placa y pulsa **Buscar por placa** para recuperar la última marca, modelo y color conocidos. Revisa o completa los tres campos antes de registrar la entrada. Si corriges la placa, vuelve a buscar para evitar asociar los datos de otro vehículo.

Cada entrada requiere los cuatro campos. Por ejemplo, `POST /api/parking/stays` acepta `{"plate":"ABC-123","brand":"Nissan","model":"Versa","color":"Azul"}`. La consulta `GET /api/parking/vehicles?plate=ABC123` utiliza la misma normalización de placa. Una nueva visita actualiza la ficha sin modificar las visitas anteriores.

Flyway V8 vincula las estancias existentes por placa y deja los detalles desconocidos en blanco. En local, volver a ejecutar el seeder completa los datos ficticios de las estancias de demostración anteriores a V8.

## Usuarios y auditoría

Todas las operaciones de la API requieren sesión. Las contraseñas se almacenan con BCrypt; las operaciones que modifican datos requieren un token CSRF. El cierre de sesión invalida la sesión del servidor.

- Administrador (`ADMIN`): opera el estacionamiento, configura capacidad y tarifa, crea y consulta usuarios y ve las últimas 100 acciones de auditoría.
- Operador (`OPERATOR`): registra entradas y salidas y consulta el panel.
- Encargado (`MANAGER`): opera el estacionamiento y consulta ingresos y cierres de todos los cajeros. No administra usuarios ni configuración.

La pantalla del administrador permite crear cuentas y asignarles un rol. Cada entrada y salida guarda el usuario responsable y un evento de auditoría dentro de la misma transacción. La creación de usuarios también se audita; los intentos de acceso exitosos y fallidos se guardan en `login_event`. Las estancias previas conservan sus responsables vacíos. La edición, desactivación y recuperación de contraseñas quedan para una entrega posterior.

Registra `ABC-123` con marca, modelo y color, comprueba que baja la disponibilidad, abre tu turno de caja y selecciona **Registrar salida**. Revisa el importe, captura el pago y confirma la salida. La app guarda la estancia, el pago y el responsable en PostgreSQL. El sistema empieza con 12 plazas y una cuota de 25 MXN por hora iniciada, con mínimo de una hora.

`docker compose down` detiene los servicios y conserva la base de datos.

## Capacidad y tarifa

Con sesión de administrador, abre **Configuración del estacionamiento**, captura la capacidad total y la tarifa por hora iniciada en MXN y pulsa **Guardar configuración**. El panel actualiza la ocupación, la disponibilidad y la tarifa después de guardar.

- La capacidad debe ser un entero positivo y no puede quedar por debajo de los vehículos dentro. Puede igualar la ocupación; en ese caso no se admiten entradas hasta que se libere un lugar.
- La tarifa debe estar entre 0.01 y 99999999.99 MXN, con máximo dos decimales.
- El cambio de tarifa solo afecta nuevas entradas. Por ejemplo, un vehículo que entró con tarifa de 25 MXN conserva esa tarifa aunque se cambie a 35 MXN antes de su salida.
- Cada cambio registra al administrador, la fecha y los valores anteriores y nuevos en la auditoría. Guardar los mismos valores no genera otro evento.
- La actualización usa el mismo bloqueo de base de datos que las entradas para evitar exceder la capacidad ante operaciones simultáneas. Operadores y encargados pueden consultar la tarifa vigente en el panel, pero no modificar la configuración.

Los valores persisten en PostgreSQL. La migración `V3__configuration_audit.sql` amplía la auditoría sin modificar las migraciones anteriores ni las estancias existentes.

## Operación de caja

Cada usuario autenticado opera su propio turno de caja. Puede tener un turno abierto a la vez; no se comparten turnos entre usuarios. Las entradas siguen disponibles sin caja abierta, pero para cobrar y registrar una salida es obligatorio tener turno abierto.

1. En **Mi caja**, captura el fondo inicial en efectivo y pulsa **Abrir turno**.
2. En **Vehículos dentro**, selecciona **Registrar salida**. El sistema calcula el importe con la tarifa original y las horas iniciadas.
3. Elige efectivo o tarjeta. Con efectivo, captura lo recibido y revisa el cambio; con tarjeta, confirma primero el pago en tu terminal externa y registra el importe exacto. Esta versión registra el método; no procesa cargos bancarios.
4. Pulsa **Confirmar pago y salida**. El servidor vuelve a calcular el importe; si cambió al iniciar otra hora, solicita actualizarlo antes de cobrar. El pago y la salida se guardan juntos, evitando cobros duplicados.
5. Imprime el comprobante o vuelve a consultarlo desde **Salidas recientes**. Contiene folio, estancia, placa, fechas, tarifa, total, método, recibido, cambio, turno y responsable. Las salidas históricas anteriores a caja conservan sus datos y no tienen comprobante de pago.
6. Al terminar, cuenta el efectivo físico y pulsa **Cerrar turno**. El efectivo esperado es fondo inicial más cobros en efectivo; los cobros con tarjeta se muestran por separado. La diferencia es contado menos esperado: negativa indica faltante y positiva indica sobrante. Se muestran los últimos 20 cierres propios.

Las aperturas y cierres quedan en auditoría. Una salida cobrada registra también al responsable, y su pago se vincula al turno. El cierre y los cobros usan el mismo bloqueo para que un cobro simultáneo quede incluido antes del cierre o sea rechazado si el turno ya se cerró. No se permiten nuevos cobros ni volver a cerrar un turno cerrado. Devoluciones, cancelaciones, retiros y depósitos durante el turno quedan para etapas posteriores.

La migración `V4__cash_operations.sql` crea turnos y pagos sin inventar pagos para las salidas anteriores. La API de salida ahora recibe `{ "method": "CASH", "received": 50, "expectedAmount": 25 }` y devuelve `{ "stay": ..., "receipt": ... }`. El cálculo previo está en `GET /api/parking/stays/{id}/quote`; el comprobante, en `GET /api/parking/stays/{id}/receipt`.

## Historial de estancias

Todos los usuarios con sesión pueden consultar el historial completo desde **Historial de estancias**, además del resumen de las últimas 20 salidas.

- Busca una placa completa o un fragmento de 1 a 10 letras o números. La búsqueda ignora mayúsculas, espacios y guiones.
- Filtra por estado: todas, dentro o finalizadas.
- Las fechas filtran la **entrada**, usando `America/Mexico_City`. Desde y hasta son opcionales; el día hasta se incluye completo. Las fechas y horas de la tabla también se muestran en esa zona horaria.
- Pulsa **Buscar historial** para aplicar los filtros. Al cambiar de página se conservan los filtros aplicados; los cambios pendientes del formulario se aplican al volver a buscar. **Limpiar filtros** restaura la consulta inicial.
- Elige 10, 20 o 50 registros por página. La tabla se ordena por entrada más reciente y folio descendente para resolver empates. Muestra total de registros y número de páginas; al buscar vuelve a la primera página.
- Consulta tarifa, importe, método de pago y responsables. Los registros antiguos pueden no tener responsables ni pago registrado; el botón de comprobante solo aparece cuando existe un pago.
- Las entradas y salidas nuevas refrescan el historial conservando los filtros. La paginación usa desplazamiento: si otro cajero agrega registros entre consultas, las posiciones pueden cambiar.

La API es `GET /api/parking/history?plate=ABC&status=EXITED&from=2026-12-01&to=2026-12-13&page=1&pageSize=20`. Devuelve `items`, `total`, `page`, `pageSize` y `totalPages`. La página empieza en 1; el tamaño permitido por API es de 1 a 100. Si se solicita una página superior a la última, devuelve la última disponible. Sin resultados devuelve `items: []`, `totalPages: 0` y `page: 1`. La migración `V5__history_indexes.sql` agrega índices y conserva los registros existentes.

## Consulta consolidada de cierres

Administrador y encargado pueden consultar **Cierres de caja** de todos los usuarios, con filtros por cajero y fecha de cierre. La consulta es de solo lectura: cerrar un turno sigue siendo una operación de su propio cajero.

- Solo incluye turnos cerrados. Los cajeros con cierres anteriores siguen apareciendo en el selector aunque estén inactivos.
- Las fechas corresponden al **cierre** en `America/Mexico_City`, con ambos días incluidos. El rango inicial es de 30 días y se permite consultar entre 1 y 366 días.
- Cada fila muestra cajero, apertura, cierre, fondo inicial, cantidad de pagos, cobros por método, efectivo esperado, contado y diferencia. El efectivo esperado es fondo inicial más cobros en efectivo.
- Los totales corresponden a **todos** los cierres filtrados, independientemente de la página. Faltantes y sobrantes se suman por separado como importes positivos. Por ejemplo, diferencias de -5 y +5 dan faltantes de 5, sobrantes de 5 y diferencia neta de 0.
- Cada cierre incluye todos los pagos de su turno, aunque se cobraran otro día. Estos totales pueden diferir del reporte de ingresos, que filtra por fecha de pago.
- La tabla se ordena por cierre e identificador descendentes y permite 10, 20 o 50 filas por página. Al consultar nuevos filtros vuelve a la página 1; al navegar conserva los filtros aplicados.
- Abrir o cerrar la caja propia refresca esta consulta. Para incluir cierres recientes de otros cajeros, pulsa **Consultar cierres**.

API: `GET /api/reports/shifts?from=2026-12-01&to=2026-12-16&cashierId=2&page=1&pageSize=20`. Sin `cashierId` incluye todos. Las fechas omitidas siguen el mismo criterio del reporte de ingresos. Devuelve rango, cajero, zona horaria, `totals`, `items` y paginación; `totals.shiftCount` es el total de cierres. El tamaño de página permitido por API es de 1 a 100. Una página superior a la última se ajusta a la última disponible; sin resultados devuelve página 1, cero páginas y una lista vacía. `GET /api/reports/cashiers` devuelve identificador, nombre y estado de usuarios con algún cierre registrado. Ambas rutas requieren administrador o encargado. La migración `V7__closed_shift_indexes.sql` agrega índices sin modificar los turnos existentes.

## Reportes de ingresos

Administrador y encargado pueden consultar **Reporte de ingresos**. El operador no tiene acceso al reporte ni a su API. El rango inicial abarca los últimos 30 días; se puede consultar entre 1 y 366 días, con ambos extremos incluidos.

- Las fechas corresponden al **pago**, en `America/Mexico_City`, independientemente de cuándo entró el vehículo.
- Filtra por todos los métodos, efectivo o tarjeta. **Consultar ingresos** aplica las fechas y el método del formulario.
- Muestra el importe total, el número de pagos y el desglose por método, además de una tabla diaria de los días con pagos, ordenada del más reciente al más antiguo.
- Los totales usan `payment.amount`, calculado en el servidor con decimales exactos. No incluyen fondo inicial de caja, efectivo recibido de más, cambio, estancias sin pago ni importes históricos que no tengan un pago registrado.
- Los pagos cuentan tanto en turnos abiertos como cerrados; cerrar un turno no cambia los ingresos. El reporte respeta el método seleccionado también en los totales.
- El reporte se refresca después de cobrar desde esta pantalla, conservando los filtros aplicados. Para incluir operaciones recientes de otros cajeros, vuelve a consultar.

API: `GET /api/reports/revenue?from=2026-12-01&to=2026-12-14&method=ALL`. `method` acepta `ALL`, `CASH` o `CARD`. Si se omite hasta, se usa hoy en CDMX; si se omite desde, se usan los 29 días anteriores a hasta. Devuelve rango efectivo, zona horaria, `totals` y `days`; sin pagos, los totales son cero y `days` es vacío. La migración `V6__revenue_indexes.sql` agrega índices sobre fecha y método sin modificar pagos existentes.

## Exportación a CSV

Cada sección tiene su propia descarga: **Descargar historial CSV**, **Descargar ingresos CSV** y **Descargar cierres CSV**. Primero aplica los filtros con Buscar/Consultar y después descarga. Los cambios pendientes del formulario no modifican la descarga. Los archivos incluyen todos los resultados filtrados, independientemente de la página visible; los datos se vuelven a consultar al descargar.

- **Historial:** disponible para cualquier usuario con sesión. Incluye folio, placa, estado, entrada, salida, tarifa, importe, método de pago, responsables y existencia de comprobante. Conserva los mismos filtros de placa, estado y fecha de entrada.
- **Ingresos:** exclusivo de administrador y encargado. Incluye el desglose diario por fecha de cobro, con importes y cantidad de pagos por método. Respeta el rango y método del reporte consultado.
- **Cierres:** exclusivo de administrador y encargado. Incluye todos los turnos cerrados por fecha de cierre y cajero, con fondo, cobros, esperado, contado, diferencia, faltante y sobrante por turno.

Los archivos se llaman `historial.csv`, `ingresos.csv` y `cierres-caja.csv`. Usan UTF-8 con BOM, comas como separadores y saltos CRLF. Los campos entre comillas conservan comas, comillas y saltos de línea; el texto que podría interpretarse como fórmula lleva un apóstrofo inicial. Los importes se exportan con dos decimales, punto decimal y sin símbolo de moneda; los negativos siguen siendo números. Las fechas con hora incluyen el desfase de Ciudad de México y las fechas del desglose diario usan `AAAA-MM-DD`. Los campos sin registro quedan vacíos. Sin resultados se descarga únicamente la fila de encabezados.

Cada CSV contiene filas de datos, sin una fila adicional de totales que pudiera duplicar importes al sumarlos. Los filtros y validaciones son los mismos de las consultas JSON. La exportación de historial y cierres reutiliza páginas internas dentro de una sola transacción con vista consistente, para que nuevas operaciones no desplacen filas entre lotes. El archivo completo se genera en memoria en esta versión local.

Rutas: `GET /api/parking/history.csv?plate=ABC&status=EXITED&from=2026-12-01&to=2026-12-16`, `GET /api/reports/revenue.csv?from=2026-12-01&to=2026-12-16&method=CASH` y `GET /api/reports/shifts.csv?from=2026-12-01&to=2026-12-16&cashierId=2`. No usan `page` ni `pageSize`: siempre exportan el resultado completo. Mantienen los permisos de la sección y devuelven archivos como adjuntos sin caché. No requieren una nueva migración.

## Verificaciones

GitHub Actions construye las imágenes, ejecuta las pruebas de Vitest, comprueba los tipos y el build de Vue, ejecuta Maven y prueba el flujo completo por HTTP contra PostgreSQL. El workflow está configurado para PR y push a `develop` y `main`. Para volverlo obligatorio, marca `parking-flow` como check requerido en las reglas de ambas ramas de GitHub.

Para correr las pruebas de TypeScript y Vue dentro de Docker, ejecuta `docker build --target build ./frontend`. Las pruebas `*.test.ts` están junto al código que verifican.

Con Compose activo, puedes reproducir la comprobación en un contenedor de Node:

```powershell
docker compose run --rm smoke
```

El sistema está limitado a uso local; el despliegue corresponde a una etapa posterior. La prueba HTTP también verifica acceso sin sesión, permisos del operador, protección CSRF, auditoría, cierre de sesión, validación de configuración, cupo lleno y conservación de la tarifa original. La prueba cambia temporalmente capacidad y tarifa y restaura sus valores al finalizar correctamente. `scripts/cash-smoke.mjs`, ejecutado desde la misma prueba, comprueba turnos, aislamiento entre cajeros, efectivo, cambio, tarjeta, comprobantes, doble cobro y cierre simultáneo con un cobro.

## Migraciones de PostgreSQL

Flyway aplica automáticamente los archivos SQL en `backend/src/main/resources/db/migration/` al arrancar Spring Boot. `V1__parking.sql` crea las tablas, las restricciones y la configuración inicial. Para cambiar el esquema, agrega una migración como `V2__descripcion_del_cambio.sql`. Conserva intactas las migraciones que ya se aplicaron. La prueba HTTP de CI arranca con una base nueva y verifica el flujo sobre el esquema creado por Flyway.

CI también ejecuta `scripts/revenue-smoke.mjs` para validar permisos, rangos, filtros por método y totales de pagos reales. En su base desechable carga `scripts/revenue-fixtures.sql` y repite el script con `REVENUE_BOUNDARIES=1` para verificar medianoche en CDMX, precisión decimal y exclusión de fondos, cambio y estancias sin pago. Esos fixtures son exclusivos de pruebas; no se deben cargar en una base de operación.

`scripts/shift-reports-smoke.mjs` valida permisos, consulta de otros cajeros y conciliación con pagos reales. CI carga `scripts/shift-reports-fixtures.sql` únicamente en la base desechable y ejecuta el script con `SHIFT_REPORT_FIXTURES=1` para comprobar medianoche en CDMX, empates de fechas entre páginas, cajeros inactivos, exclusión de turnos abiertos y faltantes/sobrantes separados. No cargues estos fixtures en una base de operación.

Para las descargas, CI carga `scripts/csv-fixtures.sql` solo en la base desechable y ejecuta `scripts/csv-smoke.mjs`. Verifica exportaciones completas de 105 estancias y cierres, filtros, permisos, importes, fechas, UTF-8, texto con comillas/saltos, campos que podrían ser fórmulas y resultados vacíos.

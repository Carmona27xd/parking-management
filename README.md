# Estacionamiento

App web de portafolio para operar un estacionamiento de una sucursal. Incluye entrada por placa, ocupación, salida, historial reciente, acceso por roles y auditoría de operaciones.

## Arranque local

Con Docker Desktop iniciado, desde esta carpeta ejecuta:

```powershell
$env:PARKING_ADMIN_PASSWORD = 'elige-una-clave-segura-de-al-menos-12-caracteres'
docker compose up --build -d
```

Abre [http://localhost:8080](http://localhost:8080) e inicia sesión con el usuario `admin` y la contraseña configurada. El primer arranque compila Java y Vue, inicia PostgreSQL y aplica las migraciones de Flyway. Java, Maven y Node.js se usan dentro de los contenedores. Si el puerto está ocupado, define `PARKING_PORT` antes de levantar Compose.

La contraseña inicial debe tener al menos 12 caracteres y como máximo 72 bytes UTF-8. Solo se utiliza para crear el primer administrador si no existe un administrador; cambiar la variable no cambia una contraseña ya guardada. No guardes contraseñas reales en el repositorio.

## Usuarios y auditoría

Todas las operaciones de la API requieren sesión. Las contraseñas se almacenan con BCrypt; las operaciones que modifican datos requieren un token CSRF. El cierre de sesión invalida la sesión del servidor.

- Administrador (`ADMIN`): opera el estacionamiento, crea y consulta usuarios y ve las últimas 100 acciones de auditoría.
- Operador (`OPERATOR`): registra entradas y salidas y consulta el panel.
- Encargado (`MANAGER`): por ahora tiene los mismos permisos operativos que el operador; se conserva el rol definido en el esquema para etapas posteriores.

La pantalla del administrador permite crear cuentas y asignarles un rol. Cada entrada y salida guarda el usuario responsable y un evento de auditoría dentro de la misma transacción. La creación de usuarios también se audita; los intentos de acceso exitosos y fallidos se guardan en `login_event`. Las estancias previas conservan sus responsables vacíos. La edición, desactivación y recuperación de contraseñas quedan para una entrega posterior.

Registra `ABC-123`, comprueba que baja la disponibilidad y registra la salida. La app guarda la estancia y el importe en PostgreSQL. Para este hito, el sistema empieza con 12 plazas y una cuota de 25 MXN por hora iniciada, con mínimo de una hora. La salida registra el importe calculado.

`docker compose down` detiene los servicios y conserva la base de datos.

## Verificaciones

GitHub Actions construye las imágenes, ejecuta las pruebas de Vitest, comprueba los tipos y el build de Vue, ejecuta Maven y prueba el flujo completo por HTTP contra PostgreSQL. El workflow está configurado para PR y push a `develop` y `main`. Para volverlo obligatorio, marca `parking-flow` como check requerido en las reglas de ambas ramas de GitHub.

Para correr las pruebas de TypeScript y Vue dentro de Docker, ejecuta `docker build --target build ./frontend`. Las pruebas `*.test.ts` están junto al código que verifican.

Con Compose activo, puedes reproducir la comprobación en un contenedor de Node:

```powershell
docker compose run --rm smoke
```

El sistema está limitado a uso local. La administración de tarifas desde la web y el despliegue corresponden a etapas posteriores. La prueba HTTP también verifica acceso sin sesión, permisos del operador, protección CSRF, auditoría y cierre de sesión.

## Migraciones de PostgreSQL

Flyway aplica automáticamente los archivos SQL en `backend/src/main/resources/db/migration/` al arrancar Spring Boot. `V1__parking.sql` crea las tablas, las restricciones y la configuración inicial. Para cambiar el esquema, agrega una migración como `V2__descripcion_del_cambio.sql`. Conserva intactas las migraciones que ya se aplicaron. La prueba HTTP de CI arranca con una base nueva y verifica el flujo sobre el esquema creado por Flyway.

# Preparación del despliegue

Esta configuración está preparada para un servidor Linux con Docker Engine y Docker Compose v2, una instancia de API y PostgreSQL 17. No contrata infraestructura ni publica el proyecto. El proveedor, el dominio y la política de acceso a una demo pública se definirán antes de la publicación real.

## Topología

```mermaid
flowchart LR
    U[Internet] -->|80 y 443| P[Caddy]
    P --> W[Nginx + Vue]
    W --> A[Spring Boot]
    A --> D[PostgreSQL]
    B[Respaldo periódico] --> D
    B --> V[Volumen de respaldos]
    V --> R[Restauración en red aislada]
```

`compose.production.yaml` es independiente de `compose.yaml`: no los combines con dos argumentos `-f`. Solo Caddy publica puertos. API, web y base de datos están en redes internas; la restauración usa otra red y no puede conectarse a la base principal. El proyecto de producción se llama `parking-production`, separado del entorno local y sus volúmenes.

Caddy gestiona HTTPS y redirige HTTP a HTTPS. Para un dominio público requiere DNS apuntando al servidor y los puertos 80/443 accesibles. En CI se usa `localhost` con una CA local confiada explícitamente por el cliente de pruebas; no se solicita un certificado público ni se instala esa CA en el equipo del usuario. Véase [HTTPS de Caddy](https://caddyserver.com/docs/automatic-https).

## Secretos y primer arranque

Desde la raíz del repositorio, en el servidor Linux:

```sh
cp .env.production.example .env.production
umask 077
mkdir -p deploy/secrets
openssl rand -hex 32 | tr -d '\n' > deploy/secrets/db_password
openssl rand -hex 32 | tr -d '\n' > deploy/secrets/db_admin_password
openssl rand -hex 32 | tr -d '\n' > deploy/secrets/admin_password
chmod 700 deploy/secrets
chmod 444 deploy/secrets/db_password deploy/secrets/db_admin_password deploy/secrets/admin_password
```

Edita `.env.production`: dominio, correo para ACME y rutas a esos tres archivos. Usa un dominio, sin esquema, puerto ni ruta. Los archivos de secretos deben contener una sola línea sin BOM; los comandos anteriores no agregan salto de línea. El secreto de `admin` admite entre 12 y 72 bytes UTF-8. Conserva una copia segura para iniciar sesión con `admin`; evita imprimirlo en logs o incluirlo en comandos compartidos.

La carpeta privada con modo 700 protege los archivos en el host. Los archivos son legibles dentro del montaje para que el usuario no privilegiado de la API pueda leerlos; Compose con secretos de archivo utiliza montajes, y no ofrece por sí mismo cifrado de esos archivos en disco. `.env.production`, `deploy/secrets/` y `backups/` están excluidos de Git. Los secretos no se copian a las imágenes ni aparecen como contraseñas en las variables de Compose. Referencias: [secretos de Compose](https://docs.docker.com/compose/how-tos/use-secrets/) y [configtree de Spring Boot](https://docs.spring.io/spring-boot/3.5/reference/features/external-config.html#features.external-config.files.configtree).

```sh
docker compose --env-file .env.production -p parking-production -f compose.production.yaml config --quiet
docker compose --env-file .env.production -p parking-production -f compose.production.yaml up --build -d
docker compose --env-file .env.production -p parking-production -f compose.production.yaml ps
```

La inicialización crea un rol de aplicación `parking` sin `SUPERUSER`, `CREATEDB` ni `CREATEROLE`, y una cuenta PostgreSQL administrativa separada. La API recibe únicamente el secreto del rol de aplicación y el secreto inicial de `admin`. Flyway aplica el esquema al arrancar; web y proxy esperan las comprobaciones de disponibilidad. La API utiliza un sistema de archivos de solo lectura, un directorio temporal y el usuario 10001. Nginx también usa raíz de solo lectura con sus directorios temporales separados. Los logs tienen rotación de tres archivos de hasta 10 MB por servicio.

La primera inicialización utiliza volúmenes nuevos. Cambiar un archivo de contraseña no cambia automáticamente la contraseña de un rol PostgreSQL ni la contraseña ya guardada de `admin`. Las rotaciones deben coordinarse con las credenciales existentes. No reutilices directamente el volumen del Compose local: sus credenciales y roles son distintos.

## Disponibilidad y sesiones

- `GET /api/health/readiness`: 200 cuando la aplicación está lista y PostgreSQL responde; 503 si la base deja de responder.
- `GET /api/health/liveness`: estado del proceso, independiente de la base.
- Solo se expone el endpoint de salud de Actuator, sin componentes, errores, configuración ni detalles internos.
- En producción las cookies de sesión son `Secure`, `HttpOnly` y `SameSite=Lax`. El tráfico debe ingresar por Caddy. Se conservan CSRF y los permisos existentes.
- Caddy elimina el encabezado `Forwarded` recibido del cliente; Nginx transmite la información de proxy de Caddy a Spring. La API reconoce HTTPS para las cookies y HSTS.
- Las sesiones están en memoria y se invalidan al reiniciar la API. Los datos operativos permanecen en PostgreSQL. Esta configuración usa una sola instancia de API.

Las comprobaciones de salud no sustituyen alertas externas ni causan por sí solas reinicios por estado `unhealthy`; `unless-stopped` reinicia procesos que terminan. Más detalles en [salud y probes de Spring Boot](https://docs.spring.io/spring-boot/3.5/reference/actuator/endpoints.html).

## Respaldos

El servicio `backup` espera a que exista el administrador inicial y genera respaldos periódicos en el volumen `backups`, incluso si la API deja de funcionar después. El intervalo predeterminado es de 24 horas y la retención de 14 días. Se configura mediante `PARKING_BACKUP_INTERVAL_SECONDS` (60 a 2592000) y `PARKING_BACKUP_RETENTION_DAYS` (1 a 365). Si un respaldo falla, registra el error y vuelve a intentar en 60 segundos.

Cada archivo `parking-AAAAMMDDTHHMMSSZ-ID.dump` usa un identificador aleatorio de 16 caracteres hexadecimales y el formato custom de `pg_dump`, se publica al completar su escritura y tiene un archivo SHA-256 asociado. La limpieza solo elimina los archivos generados por este sistema en su volumen de respaldos. Un respaldo manual, por ejemplo antes de actualizar:

```sh
docker compose --env-file .env.production -p parking-production -f compose.production.yaml run --rm --no-deps --entrypoint sh backup /ops/backup.sh
```

El comando devuelve el nombre del archivo. Para extraer una copia fuera del volumen, usa ese nombre real:

```sh
mkdir -p backups
docker compose --env-file .env.production -p parking-production -f compose.production.yaml cp backup:/backups/parking-NOMBRE-REAL.dump backups/
docker compose --env-file .env.production -p parking-production -f compose.production.yaml cp backup:/backups/parking-NOMBRE-REAL.dump.sha256 backups/
```

El volumen de respaldos está en el mismo servidor; la copia cifrada fuera de ese servidor y sus alertas siguen pendientes de elegir almacenamiento. El archivo contiene datos de la aplicación, incluyendo hashes de contraseñas, por lo que debe mantenerse privado. La suma SHA-256 comprueba integridad, no cifra ni autentica el archivo. Véase [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html).

## Comprobar una restauración

Selecciona un archivo generado por el sistema y crea una base de validación vacía. `restore-db` solo pertenece a la red de restauración, no publica puertos y usa un volumen anónimo renovado con el comando siguiente:

```sh
export PARKING_RESTORE_FILE=parking-NOMBRE-REAL.dump
docker compose --env-file .env.production -p parking-production -f compose.production.yaml --profile ops up -d --force-recreate --renew-anon-volumes restore-db
docker compose --env-file .env.production -p parking-production -f compose.production.yaml run --rm restore-check
```

El nombre debe seguir el formato del respaldo generado. La herramienta verifica SHA-256, rechaza un destino diferente de `restore-db/restore_check`, comprueba que esté vacío y ejecuta `pg_restore` dentro de una sola transacción. Después consulta migraciones y conteos de tablas. No elimina tablas ni modifica la base principal. Repetirla sobre una base poblada debe fallar; para repetir la prueba renueva únicamente el volumen anónimo de `restore-db` mediante el comando anterior. Véase [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html).

No ejecutes `down -v` contra `parking-production`: elimina los volúmenes persistentes. Para detener producción conservándolos usa `down` sin `-v`. Una recuperación real sobre la base operativa es una acción aparte: requiere elegir el respaldo, un destino nuevo y una ventana de mantenimiento. Este comando solo valida una copia aislada.

## Actualizaciones y validación

Antes de actualizar, genera y extrae un respaldo y comprueba su restauración. Después de revisar el commit a publicar, vuelve a ejecutar `up --build -d` con el mismo proyecto y archivo de configuración. No reviertas migraciones ya aplicadas ni cambies a una versión incompatible con el esquema; ante un cambio incompatible, usa una recuperación planificada en un destino nuevo. Las sesiones de la API se cierran durante su reinicio.

CI ejecuta `scripts/deployment-check.sh`: crea secretos desechables, valida la topología, construye las imágenes, prueba HTTPS local verificando su certificado, sesiones/CSRF/cobros/CSV, verifica el rol PostgreSQL, genera un respaldo y lo restaura en otra base. Compara conteos de estancias, pagos, usuarios, turnos, auditoría y migraciones; verifica que se rechace sobrescribir la base restaurada y que readiness falle al detener la base de prueba. Limpia únicamente el proyecto fijo `parking-deployment-test` al terminar. El script es para un entorno desechable Linux; no publica nada ni configura despliegue continuo.

La publicación real, dominio y DNS, almacenamiento externo de respaldos, alertas, CD y protección/restablecimiento de una demo pública siguen pendientes. No se han creado cuentas demo ni un reinicio automático de sus datos.

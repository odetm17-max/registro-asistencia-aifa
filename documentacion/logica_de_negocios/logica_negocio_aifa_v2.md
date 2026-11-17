# Sistema Web de Registro de Asistencia AIFA
## Especificación Funcional, Reglas de Negocio y Arquitectura de Datos (Versión 2.0)

---

### 1. Descripción General
El **Sistema Web de Registro de Asistencia AIFA** es una plataforma web integral diseñada para controlar, registrar, auditar y administrar la asistencia del personal y practicantes en las distintas sedes del Aeropuerto Internacional Felipe Ángeles (AIFA).

El sistema opera bajo dos contextos de acceso estrictamente separados:
1. **Terminal de Marcaje (Kiosco Público):** Permite identificar al trabajador mediante su número de empleado único (sin usuario ni contraseña), consultar únicamente el progreso secuencial de sus **4 registros del día actual**, determinar automáticamente el siguiente movimiento habilitado y capturar obligatoriamente evidencia fotográfica en tiempo real mediante la cámara del dispositivo.
2. **Panel de Administración (Acceso Autenticado):** Exclusivo para el Administrador, quien es el **único actor con credenciales e inicio de sesión** para visualizar los dashboards en tiempo real, administrar el padrón de personal (altas manuales, bajas lógicas e importación masiva desde Excel), gestionar turnos, auditar o depurar evidencias fotográficas y generar reportes analíticos exportables en Excel.

---

### 2. Objetivos

#### Objetivo General
Diseñar e implementar un sistema web seguro, automatizado e intuitivo para la gestión, control secuencial de jornada, evaluación de puntualidad y reportería auditable de asistencias con fotoverificación en tiempo real para el personal y practicantes del AIFA.

#### Objetivos Específicos
1. **Identificación Única y Acotada:** Validar al personal mediante su número de empleado único en el kiosco, restringiendo su visibilidad exclusivamente a su jornada del día corriente.
2. **Control Secuencial en Servidor:** Controlar de forma determinista y desde el servidor la secuencia fija e inalterable de los 4 eventos diarios: entrada, salida a comida, regreso de comida y salida final.
3. **Evaluación de Puntualidad por Turno:** Clasificar automáticamente el evento de entrada (`A_TIEMPO` o `RETARDO`) comparando la hora oficial del servidor contra el turno asignado y su tolerancia.
4. **Evidencia Fotográfica Obligatoria y Auditada:** Garantizar la captura de fotografía válida por cada marcaje y registrar en bitácora cualquier depuración administrativa de imágenes.
5. **Gestión Normalizada de Personal e Importación Masiva:** Administrar catálogos maestros (sedes, áreas, turnos) y procesar cargas masivas desde Excel mediante transacciones atómicas con historial de lote.
6. **Control de Estado Operativo:** Permitir la desactivación y reactivación lógica de empleados conservando íntegramente su historial de asistencias.
7. **Módulo de Dashboards y Reportes:** Proveer indicadores en tiempo real y filtros combinados (fecha exacta, rango, mes, sede, área, turno y tipo de evento) exclusivamente para el Administrador.
8. **Exportación Consolidada:** Exportar reportes detallados en Excel multi-hoja (una hoja por día calendario, incluidos días sin actividad) sin incrustar imágenes binarias.

---

### 3. Matriz de Actores y Control de Acceso (RBAC)

| Actor | Mecanismo de Acceso | Alcance y Permisos Estrictos |
| :--- | :--- | :--- |
| **Personal / Practicantes** | **Sin sesión ni contraseña** (Identificación puntual por `numero_empleado` en Kiosco). | • **NO** inicia sesión ni accede a dashboards, métricas globales o historial de días anteriores.<br>• Consulta únicamente sus datos básicos de identificación (Nombre, Sede, Área, Turno, Estado) y el estado de sus **4 eventos del día actual**.<br>• Visualiza el único evento habilitado según su secuencia diaria.<br>• Captura, previsualiza (con opción a repetir toma) y confirma su fotografía de evidencia. |
| **Administrador** | **Único actor con inicio de sesión** (`username` + `password_hash` con `bcrypt` y token `JWT`). | • Acceso exclusivo a los Dashboards operativos y métricas en tiempo real.<br>• Alta, edición y cambio de estado lógico (`ACTIVO` / `INACTIVO`) de empleados.<br>• Administración de catálogos (`cat_sedes`, `cat_areas`, `cat_turnos`).<br>• Importación masiva de personal mediante archivos Excel con trazabilidad de lote.<br>• Consulta del Reportador con filtros avanzados, visualización y eliminación auditada de fotografías.<br>• Exportación de reportes Excel multi-hoja y consulta de bitácora de auditoría. |

---

### 4. Estructura de Datos Normalizada (PostgreSQL 16+ / 3FN)

El modelo relacional se estructura en **8 tablas** agrupadas en tres capas arquitectónicas (Catálogos Maestros, Núcleo Operativo y Control/Auditoría), sin tablas de rompimiento `N:M` artificiales:

#### Capa 1: Catálogos Maestros
* **`cat_sedes`:** `id` (PK), `nombre` (UK), `descripcion`, `activa` (`BOOLEAN`), `created_at`.
* **`cat_areas`:** `id` (PK), `nombre` (UK), `descripcion`, `activa` (`BOOLEAN`), `created_at`.
* **`cat_turnos`:** `id` (PK), `nombre` (UK, ej. *Matutino*, *Administrativo*), `hora_entrada` (`TIME`), `hora_salida` (`TIME`), `tolerancia_minutos` (`INT`), `activo` (`BOOLEAN`).

#### Capa 2: Núcleo Operativo
* **`empleados`:** `numero_empleado` (PK, `VARCHAR(50)`), `nombre_completo`, `sede_id` (FK $\rightarrow$ `cat_sedes`), `area_id` (FK $\rightarrow$ `cat_areas`), `turno_id` (FK $\rightarrow$ `cat_turnos`), `estado` (`ENUM: ACTIVO, INACTIVO`), `fecha_registro` (`TIMESTAMPTZ`), `updated_at` (`TIMESTAMPTZ`).
* **`asistencias`:** `id` (PK, `UUID`), `numero_empleado` (FK $\rightarrow$ `empleados`), `tipo_asistencia` (`ENUM: ENTRADA, SALIDA_A_COMIDA, REGRESO_DE_COMIDA, SALIDA`), `estatus_puntualidad` (`ENUM: A_TIEMPO, RETARDO, NO_APLICA`), `fecha` (`DATE`), `hora` (`TIME(0)`), `timestamp` (`TIMESTAMPTZ`).
* **`fotografias`:** `id` (PK, `UUID`), `asistencia_id` (FK/UK $\rightarrow$ `asistencias`, relación 1:1), `ruta_referencia` (`VARCHAR(500)`), `fecha_captura` (`TIMESTAMPTZ`).

#### Capa 3: Seguridad, Importaciones y Auditoría
* **`administradores`:** `id` (PK, `UUID`), `username` (UK), `password_hash` (`bcrypt`), `nombre`, `activo` (`BOOLEAN`), `created_at`, `updated_at`.
* **`cargas_masivas`:** `id` (PK, `UUID`), `administrador_id` (FK $\rightarrow$ `administradores`), `nombre_archivo`, `total_filas`, `insertados`, `actualizados`, `fallidos`, `detalle_errores` (`JSONB`), `fecha_carga` (`TIMESTAMPTZ`).
* **`auditoria_logs`:** `id` (PK, `UUID`), `administrador_id` (FK $\rightarrow$ `administradores`), `accion` (`VARCHAR(100)`), `entidad_afectada` (`VARCHAR(50)`), `referencia_id` (`VARCHAR(100)`), `detalle` (`JSONB`), `ip_origen` (`VARCHAR(45)`), `timestamp` (`TIMESTAMPTZ`).

---

### 5. Reglas de Negocio Actualizadas (RN-01 a RN-05)

#### RN-01: Identificación, Catálogos y Gestión de Empleados
* **RN-01.1 (Unicidad de Clave):** El `numero_empleado` es único, no nulo y no vacío (`CHECK (btrim(numero_empleado) <> '')`). Actúa como clave primaria natural de identificación.
* **RN-01.2 (Prohibición de Auto-Registro):** El personal no puede darse de alta ni reactivarse desde el kiosco público. Toda alta o modificación pertenece exclusivamente al Administrador autenticado.
* **RN-01.3 (Importación Masiva en Excel con Resolución de Catálogos y Bitácora):**
  * Al importar un archivo Excel, el servidor limpia y estandariza (`TRIM` + capitalización) los textos de Sede y Área, resolviendo automáticamente su existencia en `cat_sedes` y `cat_areas` (`INSERT ... ON CONFLICT DO NOTHING`) para obtener sus llaves foráneas sin interrumpir el lote.
  * Si el `numero_empleado` **ya existe** en PostgreSQL $\rightarrow$ Actualiza `nombre_completo`, `sede_id`, `area_id` y `updated_at`.
  * Si el `numero_empleado` **no existe** $\rightarrow$ Crea el registro con estado `ACTIVO` y turno predeterminado.
  * La importación **nunca** elimina registros previos y persiste obligatoriamente un resumen de métricas en `cargas_masivas`. Si una fila carece de número de empleado o nombre, se omite y se documenta en `detalle_errores` sin abortar las filas válidas.
* **RN-01.4 (Desactivación y Reactivación Lógica):**
  * Al dar de baja a un trabajador se actualiza `estado = 'INACTIVO'`. Se conserva todo su historial y se bloquea cualquier intento de marcaje en el kiosco con el mensaje: *"El empleado se encuentra inactivo y no puede registrar asistencia."*
  * Si un empleado es reactivado (`INACTIVO` $\rightarrow$ `ACTIVO`) durante el mismo día en que ya había registrado eventos previos, el sistema retoma exactamente el siguiente evento pendiente en la secuencia diaria sin reiniciar la jornada.
* **RN-01.5 (Prohibición de Borrado Físico de Personal):** Queda prohibido eliminar físicamente (`DELETE`) un registro de `empleados` que tenga asistencias asociadas (`ON DELETE RESTRICT`).

#### RN-02: Registro, Secuencia y Puntualidad de Asistencia
* **RN-02.1 (Secuencia Diaria Obligatoria):** La jornada laboral diaria consta estrictamente de 4 eventos en orden determinista:
  $$\text{ENTRADA} \longrightarrow \text{SALIDA A COMIDA} \longrightarrow \text{REGRESO DE COMIDA} \longrightarrow \text{SALIDA}$$
* **RN-02.2 (Integridad de Orden y No Duplicidad):**
  * No se permite registrar un evento fuera de su posición secuencial ni duplicar un tipo de evento en el mismo día calendario.
  * La base de datos blinda esta regla a nivel de motor mediante la restricción única compuesta `UNIQUE (numero_empleado, fecha, tipo_asistencia)`, previniendo duplicados por condiciones de carrera o doble clic.
* **RN-02.3 (Cierre y Aislamiento de Jornada):** Al completar los 4 eventos del día, el kiosco muestra *"¡Jornada completada!"* y bloquea nuevos registros hasta el siguiente día calendario. El empleado nunca tiene acceso en pantalla a historial de fechas anteriores.
* **RN-02.4 (Autoridad Temporal y Zona Horaria):** La fecha y hora se obtienen exclusivamente del servidor central ignorando el reloj del cliente. El almacenamiento absoluto se realiza en UTC (`TIMESTAMPTZ`), pero el corte de día calendario (`fecha`) y la hora operativa (`hora`) se calculan bajo la zona horaria oficial del AIFA (`America/Mexico_City`).
* **RN-02.5 (Cálculo Automático de Puntualidad):** Al registrar el evento `ENTRADA`, el servidor compara la `hora` del marcaje contra `hora_entrada + tolerancia_minutos` del turno asignado en `cat_turnos`:
  * Si `hora <= hora_entrada + tolerancia_minutos` $\rightarrow$ `estatus_puntualidad = 'A_TIEMPO'`.
  * Si `hora > hora_entrada + tolerancia_minutos` $\rightarrow$ `estatus_puntualidad = 'RETARDO'`.
  * Para los eventos intermedios y de salida (`SALIDA_A_COMIDA`, `REGRESO_DE_COMIDA`, `SALIDA`), se asigna `estatus_puntualidad = 'NO_APLICA'`.

#### RN-03: Evidencia Fotográfica y Transaccionalidad
* **RN-03.1 (Obligatoriedad):** Ningún evento de asistencia puede guardarse sin una captura fotográfica válida.
* **RN-03.2 (Validación de Cámara y Archivo):** Si no existen permisos de cámara, no hay imagen capturada, o el archivo enviado no corresponde a un formato web válido (`JPEG`/`WEBP`) dentro del límite de peso permitido (`<= 2 MB`), el sistema rechaza la operación con el mensaje: *"No se puede registrar la asistencia sin fotografía válida."*
* **RN-03.3 (Previsualización):** Antes de confirmar el guardado, el trabajador visualiza la captura y puede repetirla ("Volver a tomar") si salió borrosa.
* **RN-03.4 (Persistencia Atómica y Depuración Auditada):**
  * El guardado del evento en `asistencias`, la escritura de la imagen en el sistema de archivos del servidor y la inserción de `ruta_referencia` en `fotografias` se ejecutan dentro de una **transacción atómica** (`ROLLBACK` total si falla el almacenamiento del archivo).
  * Las fotografías **nunca** se incrustan en los archivos Excel exportados.
  * Si el Administrador elimina una fotografía desde el panel, se elimina el archivo físico y el registro en `fotografias`, manteniendo intacto el registro en `asistencias` (mostrando *"Evidencia depurada"*) y registrando obligatoriamente la acción y su motivo en `auditoria_logs`.

#### RN-04: Dashboards, Reportador y Exportación
* **RN-04.1 (Acceso Exclusivo y Vista Predeterminada):** Únicamente el Administrador autenticado accede a los dashboards y al reportador. La vista inicial carga las asistencias del día actual ordenadas cronológicamente de la más reciente a la más antigua (`fecha DESC, timestamp DESC`).
* **RN-04.2 (Conservación Histórica):** Todos los registros de asistencia se conservan indefinidamente en PostgreSQL para auditoría y consulta histórica.
* **RN-04.3 (Exportación Excel Multi-Hoja):** Al exportar un periodo (semana, mes o rango personalizado), el sistema genera un libro `.xlsx` con **una hoja independiente por cada día calendario** del rango consultado, incluyendo columnas de puntualidad (`A Tiempo` / `Retardo`).
* **RN-04.4 (Días Sin Actividad):** Para las fechas dentro del rango que no registren movimientos (fines de semana o días inhábiles), se genera su hoja correspondiente con la leyenda *"Sin registros encontrados"*.

#### RN-05: Seguridad y Auditoría Administrativa
* **RN-05.1 (Autenticación Única y Cifrado):** El acceso al panel administrativo requiere autenticación con credenciales almacenadas mediante hash `bcrypt` y sesiones firmadas con `JWT`.
* **RN-05.2 (Bitácora Forense Inmutable):** Toda operación administrativa crítica (inicio de sesión, cambio de estado `ACTIVO`/`INACTIVO`, eliminación de evidencia fotográfica y creación/edición de catálogos) se registra en `auditoria_logs` (`append-only`) con identificador del administrador, timestamp, IP de origen y detalle en `JSONB`.

---

### 6. Flujo Operativo del Sistema

```text
[Kiosco: Ingreso Número de Empleado] ➔ [Consulta en PostgreSQL]
                                                │
                             ┌──────────────────┴──────────────────┐
                      (No existe)                              (Existe)
                             │                                     │
                             ▼                                     ▼
             [Empleado No Encontrado]                     ¿Estado del Empleado?
                                                                   │
                                                 ┌─────────────────┴─────────────────┐
                                            (INACTIVO)                           (ACTIVO)
                                                 │                                   │
                                                 ▼                                   ▼
                                        [Empleado Inactivo]           [Mostrar Ficha + Progreso Hoy]
                                       (Bloqueo de Marcaje)              (Solo 4 eventos del día)
                                                                                     │
                                                                                     ▼
                                                                       [Determinar Siguiente Evento]
                                                                                     │
                                                                                     ▼
                                                                          [Activar Cámara Web]
                                                                                     │
                                                                                     ▼
                                                                         ¿Captura Foto Válida?
                                                                           /               \
                                                                         (NO)              (SÍ)
                                                                         /                   \
                                                                        ▼                     ▼
                                                                  [Bloquear Botón]  [Transacción Atómica]
                                                                                    (Asistencia + Puntualidad
                                                                                     + Foto + Hora Servidor)
                                                                                              │
                                                                                              ▼
                                                                                   ¿Completó 4 Eventos?
                                                                                     /              \
                                                                                   (NO)             (SÍ)
                                                                                   /                  \
                                                                                  ▼                    ▼
                                                                         [Habilitar Siguiente]  [¡Jornada Completada!]
```

---

### 7. Tabla de Estados del Sistema

| Estado | Ámbito | Descripción Operativa |
| :--- | :--- | :--- |
| **`ACTIVO`** | Empleado | Habilitado para identificarse en el kiosco y registrar su secuencia diaria de 4 eventos. |
| **`INACTIVO`** | Empleado | Bloqueado para marcaje en kiosco; conserva su historial en PostgreSQL. |
| **`A_TIEMPO` / `RETARDO`** | Asistencia | Clasificación automática calculada en `ENTRADA` según el turno asignado en `cat_turnos`. |
| **`Esperando Identificación`** | Kiosco UI | Pantalla inicial del kiosco en espera del número de empleado. |
| **`Empleado No Encontrado`** | Kiosco UI | Alerta cuando el número ingresado no existe en el padrón. |
| **`Empleado Inactivo`** | Kiosco UI | Pantalla de restricción indicando contactar al Administrador. |
| **`Esperando Fotografía`** | Kiosco UI | Muestra datos del trabajador, sus 4 pasos del día y activa la cámara para el siguiente evento. |
| **`Fotografía Tomada`** | Kiosco UI | Previsualización de captura con opciones "Volver a tomar" o "Confirmar Registro". |
| **`Jornada Completada`** | Kiosco UI | Estado final tras registrar los 4 eventos del día; bloquea marcajes adicionales hasta mañana. |
| **`Sesión Administrativa`** | Panel Admin | Único entorno autenticado (`JWT`) con acceso a Dashboards, Gestión de Personal, Reportes y Auditoría. |

---

### 8. Stack Tecnológico Oficial
* **Motor de Base de Datos:** PostgreSQL 16+ (3FN, `UUID`, `ENUM`, `TIMESTAMPTZ`, `JSONB`, restricciones compuestas).
* **ORM:** Prisma ORM (v6.19.3).
* **Backend:** Node.js + Express / Next.js API Routes (TypeScript), autenticación `JWT` + `bcrypt`.
* **Frontend:** React / Next.js + TypeScript + Tailwind CSS / Bootstrap.
* **Captura Multimedia:** API `MediaDevices` / WebRTC en navegadores de PC, tablet o móvil.
* **Procesamiento Excel:** `ExcelJS` / `SheetJS` (importación masiva con resolución de catálogos y exportación multi-hoja).
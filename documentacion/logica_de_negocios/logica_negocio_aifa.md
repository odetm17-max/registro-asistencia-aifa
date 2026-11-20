# Sistema Web de Registro de Asistencia AIFA

## 1. Descripción General
El **Sistema de Registro de Asistencia AIFA** es una plataforma web integral diseñada para controlar, registrar y administrar la asistencia del personal y practicantes en distintas sedes del AIFA. El sistema permite identificar al personal mediante un número de empleado único, consultar su estado operativo, determinar automáticamente la secuencia de entradas y salidas durante la jornada laboral, y capturar obligatoriamente una evidencia fotográfica en tiempo real a través de la cámara del dispositivo.

Asimismo, cuenta con un panel de administración centralizado que permite gestionar la información del personal (mediante registros manuales o la importación masiva de archivos Excel), controlar el estado activo/inactivo de los trabajadores, examinar las evidencias fotográficas almacenadas y generar reportes analíticos exportables en formato Excel organizados por días, periodos o meses.

---

## 2. Objetivos

### Objetivo General
Diseñar e implementar un sistema web seguro, automatizado e intuitivo para la gestión, control secuencial de jornada y reporte de asistencias con fotoverificación en tiempo real para el personal y practicantes del AIFA.

### Objetivos Específicos
1. **Identificación Única:** Validar e identificar al personal de manera ágil a través de un número de empleado único.
2. **Control Secuencial:** Controlar de forma automatizada y desde el servidor Express 5 la secuencia fija e inalterable de los eventos de la jornada laboral:
   $$\text{ENTRADA} \longrightarrow \text{SALIDA A COMIDA} \longrightarrow \text{REGRESO DE COMIDA} \longrightarrow \text{SALIDA}$$
3. **Evidencia Fotográfica:** Garantizar la captura obligatoria de evidencia fotográfica por cada evento de asistencia.
4. **Gestión de Personal:** Proporcionar un módulo administrativo para el registro manual, actualización e importación masiva de empleados a partir de listados en Excel sin duplicar información.
5. **Control de Estado Operativo:** Permitir la desactivación lógica de empleados para impedir su registro sin perder su historial operativo.
6. **Módulo de Reportes:** Ofrecer un reportador con filtros por fecha exacta, rango, mes, sede, área y tipo de evento, con vista previa de fotografías.
7. **Exportación Consolidada:** Exportar reportes detallados en Excel por día o periodo, generando hojas independientes para cada día (incluidos días sin registros) sin saturar los archivos con imágenes.
8. **Estampa Temporal Segura:** Registrar la fecha y hora de cada marcaje de asistencia directamente desde el servidor central Express.

---

## 3. Tipos de Usuarios y Roles

| Rol | Descripción y Permisos Principales |
| :--- | :--- |
| **Personal / Practicantes** | Autenticación mediante número de empleado (sin contraseña). Consulta de datos básicos (Nombre, Sede, Área, Estado). Visualización del único evento de asistencia habilitado según su secuencia del día. Captura y repetición de la fotografía de evidencia antes de confirmar. |
| **Administrador** | Autenticación estricta mediante usuario y contraseña protegida por hash. Registro y edición manual de empleados. Importación masiva de personal mediante archivos Excel. Cambio de estado de empleados (Activo/Inactivo). Consulta de reportes con filtros avanzados, visualización y eliminación de fotografías. Exportación de reportes en Excel. |

---

## 4. Estructura de Datos Requerida

### A. Datos del Empleado (Modelo `Empleado`)
- **Número de Empleado:** Clave única primaria de identificación.
- **Nombre Completo:** Nombre(s) y apellidos del trabajador.
- **Sede:** Instalación o ubicación asignada (ej. AIFA, Sede Central).
- **Área:** Departamento o unidad operacional.
- **Estado:** Estado del empleado (`ACTIVO` o `INACTIVO`).
- **Fecha de Registro:** Timestamp de alta en el sistema.

### B. Datos de Asistencia (Modelo `Asistencia`)
- **ID de Asistencia:** Identificador único del evento.
- **ID / Número de Empleado:** Referencia relacional al empleado correspondiente.
- **Tipo de Asistencia:** Evento registrado (`ENTRADA`, `SALIDA A COMIDA`, `REGRESO DE COMIDA`, `SALIDA`).
- **Fecha:** Fecha generada por el servidor Express (`AAAA-MM-DD`).
- **Hora:** Hora generada por el servidor Express (`HH:MM:SS`).
- **Timestamp:** Marca temporal para ordenamiento preciso.

### C. Datos de Fotografía (Modelo `Fotografia`)
- **ID de Fotografía:** Identificador único del archivo.
- **ID de Asistencia:** Referencia relacional a la asistencia asociada.
- **Ruta / Referencia:** Identificador o ubicación del archivo en el servidor de imágenes.
- **Fecha de Captura:** Timestamp de subida.

---

## 5. Reglas de Negocio (Business Rules)

### RN-01: Identificación y Alta de Empleados
- **RN-01.1 (Unicidad):** El número de empleado es único e irrepetible en el sistema. No pueden existir registros duplicados.
- **RN-01.2 (Restricción de registro público):** El personal no puede registrarse a sí mismo desde la interfaz de marcaje de asistencia. Solo el Administrador realiza altas.
- **RN-01.3 (Importación en Excel):** Al importar un Excel de empleados, la API de Express evalúa el número de empleado contra PostgreSQL mediante Prisma:
  - Si el número ya existe $\rightarrow$ Actualiza los campos de Nombre, Sede y Área.
  - Si el número no existe $\rightarrow$ Crea un nuevo registro en la base de datos.
  - La importación nunca debe vaciar o eliminar los registros existentes de la base de datos.
- **RN-01.4 (Desactivación lógica):** Al dar de baja a un empleado se cambia su estado a `INACTIVO`. Se conserva su información e historial de asistencias en PostgreSQL, pero se bloquea cualquier intento de marcaje mostrando el mensaje: *"El empleado se encuentra inactivo y no puede registrar asistencia."*

### RN-02: Registro y Secuencia de Asistencia
- **RN-02.1 (Secuencia obligatoria):** La jornada debe cumplir estrictamente el orden:
  $$\text{ENTRADA} \longrightarrow \text{SALIDA A COMIDA} \longrightarrow \text{REGRESO DE COMIDA} \longrightarrow \text{SALIDA}$$
- **RN-02.2 (Validación de orden):**
  - No se permite registrar Salida a Comida sin previa Entrada.
  - No se permite registrar Regreso de Comida sin previa Salida a Comida.
  - No se permite registrar Salida final sin previo Regreso de Comida.
  - No se permite duplicar ni repetir un evento en el mismo día.
- **RN-02.3 (Cierre de jornada):** Al completar los 4 eventos del día, el sistema bloquea nuevos registros mostrando el mensaje: *"¡Jornada completada!"*.
- **RN-02.4 (Hora de servidor):** La fecha y hora de cada registro son tomadas del servidor Node.js/Express para evitar manipulaciones en los dispositivos locales.

### RN-03: Evidencia Fotográfica
- **RN-03.1 (Obligatoriedad):** Es obligatorio capturar una fotografía para guardar cualquier registro de asistencia.
- **RN-03.2 (Validación de cámara):** Si no hay permisos de cámara o no se ha tomado la foto, se impide el guardado con el mensaje: *"No se puede registrar la asistencia sin fotografía."*
- **RN-03.3 (Previsualización):** El empleado puede revisar la foto capturada en la interfaz desarrollada con React 19 y seleccionar *"Volver a tomar"* si la imagen es borrosa antes de confirmar.
- **RN-03.4 (Almacenamiento):** Las fotografías se almacenan en el sistema de archivos del servidor (guardando en PostgreSQL mediante Prisma únicamente la referencia). Las fotos nunca se incrustan en los archivos Excel de exportación.

### RN-04: Reportador y Exportación
- **RN-04.1 (Vista predeterminada):** El reportador muestra por defecto las asistencias del día actual ordenadas de la más reciente a la más antigua.
- **RN-04.2 (Acumulación):** El historial de días anteriores permanece almacenado indefinidamente en PostgreSQL para consulta posterior.
- **RN-04.3 (Hojas por día en Excel):** Al exportar rangos de fechas (semana, mes o periodo personalizado), el archivo Excel genera una hoja independiente por cada día calendario.
- **RN-04.4 (Inclusión de días sin registro):** Si en una fecha consultada no hubo registros (ej. fines de semana o días festivos), el sistema genera la hoja correspondiente con la leyenda *"Sin registros encontrados"*.

---

## 6. Flujo del Sistema y Estados

### Flujo General de Operación
```
[Ingreso de Número de Empleado] ──> [Consulta API Express 5 / Prisma]
                                              │
                    ┌─────────────────────────┴─────────────────────────┐
              (No existe)                                            (Existe)
                    │                                                   │
                    ▼                                                   ▼
        [Empleado No Encontrado]                             ¿Estado del Empleado?
                                                                        │
                                            ┌───────────────────────────┴───────────────────────────┐
                                       (INACTIVO)                                                (ACTIVO)
                                            │                                                       │
                                            ▼                                                       ▼
                                    [Empleado Inactivo]                                 [Mostrar Datos del Empleado]
                                                                                                    │
                                                                                                    ▼
                                                                                        [Determinar Siguiente Evento]
                                                                                                    │
                                                                                                    ▼
                                                                                          [Activar Cámara Web]
                                                                                                    │
                                                                                                    ▼
                                                                                         ¿Captura Foto Válida?
                                                                                               /         \
                                                                                           (NO)           (SÍ)
                                                                                            /               \
                                                                                           ▼                 ▼
                                                                                   [Bloquear Botón]  [Guardar Asistencia]
                                                                                                     (Fecha/Hora Express)
                                                                                                             │
                                                                                                             ▼
                                                                                                   ¿Completó 4 Eventos?
                                                                                                         /         \
                                                                                                     (NO)           (SÍ)
                                                                                                      /               \
                                                                                                     ▼                 ▼
                                                                                           [Habilitar Siguiente]  [¡Jornada Completada!]
```

### Tabla de Estados del Sistema
| Estado | Tipo | Descripción |
| :--- | :--- | :--- |
| **ACTIVO** | Empleado | Habilitado para consultar sus datos y registrar su secuencia de asistencia. |
| **INACTIVO** | Empleado | Deshabilitado para realizar registros; mantiene su historial de asistencias. |
| **Esperando Identificación** | Interfaz (React) | Formulario inicial que espera el número de empleado. |
| **Empleado No Encontrado** | Interfaz (React) | Alerta de error indicando que el número no existe en la base de datos. |
| **Empleado Inactivo** | Interfaz (React) | Mensaje de restricción recomendando contactar al Administrador. |
| **Esperando Fotografía** | Interfaz (React) | Mapeo del siguiente evento y activación de la cámara. |
| **Fotografía Tomada** | Interfaz (React) | Previsualización de la foto con opciones para repetir o guardar. |
| **Registro Exitoso** | Interfaz (React) | Confirmación de guardado en PostgreSQL. |
| **Jornada Completada** | Interfaz (React) | Estado final del día tras completar los 4 eventos correspondientes. |

---

## 7. Módulo de Reportes y Exportación
El módulo del Reportador disponible para el Administrador permite realizar consultas y generar archivos Excel mediante los siguientes criterios:
1. **Filtro por Fecha Exacta:** Muestra exclusivamente los registros del día seleccionado.
2. **Filtro Mensual (YYYY-MM):** Agrupa todos los registros pertenecientes a un mes específico.
3. **Periodo Personalizado (Desde / Hasta):** Delimita un rango de fechas.
4. **Búsqueda por Empleado:** Búsqueda textual por número de empleado o nombre.
5. **Filtros por Sede y Área:** Selecciona ubicaciones específicas (ej. AIFA) o departamentos (ej. Sistemas).
6. **Filtro por Tipo de Evento:** Aísla registros por `ENTRADA`, `SALIDA A COMIDA`, `REGRESO DE COMIDA` o `SALIDA`.
7. **Exportación a Excel Multi-hoja:** Descarga reportes por Día, Mes o Periodo, creando una hoja por cada fecha e indicando cuáles no tuvieron actividad.

---

## 8. Tecnologías y Herramientas Utilizadas
- **React 19:** Biblioteca principal para el desarrollo de las interfaces visuales y componentes interactivos del sistema.
- **TypeScript:** Lenguaje utilizado tanto en el frontend como en el backend para desarrollar un código robusto con tipado estático.
- **Vite:** Herramienta para ejecutar, empaquetar y compilar el frontend de forma rápida en el entorno de desarrollo y producción.
- **Node.js:** Entorno de ejecución de JavaScript en el servidor que soporta la arquitectura del backend.
- **Express 5:** Framework para el desarrollo de las rutas, servicios y controladores API REST del backend.
- **PostgreSQL:** Sistema gestor de base de datos relacional para almacenar de manera estructurada la información de empleados, asistencias, fotografías y administradores.
- **Prisma ORM 6:** Manejador objeto-relacional para establecer la conexión, migraciones, modelos y consultas orientadas a objetos con PostgreSQL desde el código TypeScript.
- **Git + GitHub:** Control de versiones del proyecto (Repositorio: `registro-asistencia-aifa`, Rama: `asistencia`).
- **Captura de Imágenes:** API MediaDevices / Webcam integrada en navegadores web.

---

## 9. Conclusión
El **Sistema de Registro de Asistencia AIFA** constituye una solución integral adaptada a una arquitectura moderna basada en React 19, Express 5, PostgreSQL y Prisma ORM 6. La combinación de control de secuencia en el servidor Node.js y la fotoverificación obligatoria garantiza la integridad de la información. Además, la separación entre PostgreSQL (almacenamiento centralizado) y archivos Excel (mecanismo de carga y generación de reportes) asegura un rendimiento óptimo y una gestión administrativa eficiente.


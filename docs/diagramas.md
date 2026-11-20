# Diagramas · Sistema Web de Registro de Asistencia AIFA

Documentación visual derivada de la especificación funcional del sistema.
Las versiones finales para el documento de requerimientos se generan como **SVG/PNG** con el estilo claro tipo Mermaid (nodos lavanda `#ECECFF` con borde `#9370DB`, paneles amarillos `#FFFFDE` con borde `#AAAA33`, estados rosa `#F8D7DA`, verde `#D4EDDA` y ámbar `#FFF3CD`, tipografía Trebuchet MS), inspirado en los diagramas del documento de Incidencias UPTex.
Las fuentes **Mermaid** se conservan en cada sección como referencia editable y se renderizan en GitHub, GitLab y VS Code.

Imágenes en alta resolución (carpeta [`diagramas/`](diagramas/)) — PNG para el DOCX y SVG editable:

| Diagrama | Vector | Imagen |
| --- | --- | --- |
| Casos de uso | [SVG](diagramas/01-casos-de-uso.svg) | [PNG](diagramas/01-casos-de-uso.png) |
| Entidad-Relación | [SVG](diagramas/02-entidad-relacion.svg) | [PNG](diagramas/02-entidad-relacion.png) |
| UML de clases | [SVG](diagramas/03-uml-clases.svg) | [PNG](diagramas/03-uml-clases.png) |
| Flujo kiosco | [SVG](diagramas/04-1-flujo-kiosco.svg) | [PNG](diagramas/04-1-flujo-kiosco.png) |
| Flujo administrador | [SVG](diagramas/04-2-flujo-admin.svg) | [PNG](diagramas/04-2-flujo-admin.png) |
| Bloques / arquitectura | [SVG](diagramas/05-bloques-arquitectura.svg) | [PNG](diagramas/05-bloques-arquitectura.png) |

---

## 1. Diagrama de Casos de Uso

Actores: **Personal / Practicantes** (reconocimiento por fotografía, sin contraseña) y **Administrador** (usuario + contraseña con hash).

```mermaid
flowchart LR
    P["Personal / Practicantes"]
    A["Administrador"]

    subgraph SISTEMA["Sistema Web de Registro de Asistencia AIFA"]
        direction TB
        UC01(["Capturar fotografía para reconocimiento"])
        UC02(["Consultar datos e historial del día"])
        UC03(["Registrar evento de la jornada"])
        UC04(["Ver confirmación y evidencia registrada"])
        UC05(["Ver jornada completada"])
        UC06(["Iniciar sesión (usuario y contraseña)"])
        UC07(["Registrar empleado"])
        UC08(["Editar empleado"])
        UC09(["Importar empleados desde Excel"])
        UC10(["Cambiar estado Activo / Inactivo"])
        UC11(["Consultar reportes con filtros"])
        UC12(["Visualizar / eliminar evidencias fotográficas"])
        UC13(["Exportar reportes a Excel (cada 15 días)"])
        UC14(["Recuperar / cambiar contraseña"])
    end

    P --- UC01
    P --- UC02
    P --- UC03
    P --- UC05

    A --- UC06
    A --- UC07
    A --- UC08
    A --- UC09
    A --- UC10
    A --- UC11
    A --- UC12
    A --- UC13
    A --- UC14

    UC01 -.->|«include»| UC02
    UC03 -.->|«include»| UC04
```

> Nota: según RN-01.2, el personal **no** puede registrarse a sí mismo; el alta de empleados es exclusiva del Administrador.

---

## 2. Diagrama Entidad-Relación (ER)

Modelo de persistencia en **PostgreSQL** (acceso mediante **Prisma ORM**).

```mermaid
erDiagram
    EMPLEADO {
        string numeroEmpleado PK "Clave única e irrepetible"
        string nombreCompleto
        string sede "Instalación asignada"
        string area "Departamento / unidad"
        enum estado "ACTIVO | INACTIVO"
        datetime fechaRegistro "Timestamp de alta"
    }

    ASISTENCIA {
        string idAsistencia PK
        string numeroEmpleado FK
        enum tipoAsistencia "ENTRADA | SALIDA A COMIDA | REGRESO DE COMIDA | SALIDA"
        date fecha "Generada por el servidor (AAAA-MM-DD)"
        time hora "Generada por el servidor (HH:MM:SS)"
        bigint timestamp "Ordenamiento preciso"
    }

    FOTOGRAFIA {
        string idFotografia PK
        string idAsistencia FK "Relación 1:1 con la asistencia"
        string ruta "Referencia en el sistema de archivos"
        datetime fechaCaptura "Timestamp de subida"
    }

    ADMINISTRADOR {
        string id PK
        string usuario UK
        string email UK
        string passwordHash "Contraseña protegida por hash"
        boolean mustChangePassword
        datetime actualizadoEn
    }

    EMPLEADO ||--o{ ASISTENCIA : "registra"
    ASISTENCIA ||--|| FOTOGRAFIA : "tiene evidencia"
```

**Reglas reflejadas:** unicidad de `numeroEmpleado` (RN-01.1); historial conservado al desactivar (RN-01.4); fotografía obligatoria 1:1 por evento (RN-03.1); fecha/hora de servidor (RN-02.4).

---

## 3. Diagrama UML de Clases

```mermaid
classDiagram
    class EstadoEmpleado {
        <<enumeration>>
        ACTIVO
        INACTIVO
    }

    class TipoAsistencia {
        <<enumeration>>
        ENTRADA
        SALIDA_A_COMIDA
        REGRESO_DE_COMIDA
        SALIDA
    }

    class Empleado {
        -String numeroEmpleado
        -String nombreCompleto
        -String sede
        -String area
        -EstadoEmpleado estado
        -DateTime fechaRegistro
        +consultarDatos() Empleado
        +estaActivo() bool
        +activar()
        +desactivar()
    }

    class Asistencia {
        -String idAsistencia
        -String numeroEmpleado
        -TipoAsistencia tipoAsistencia
        -Date fecha
        -Time hora
        -BigInt timestamp
        +registrar()
        +validarSecuencia() bool
    }

    class Fotografia {
        -String idFotografia
        -String idAsistencia
        -String ruta
        -DateTime fechaCaptura
        +guardarReferencia()
    }

    class Administrador {
        -String id
        -String usuario
        -String email
        -String passwordHash
        -Boolean mustChangePassword
        +autenticar(usuario, password) bool
        +cambiarPassword(nueva)
    }

    class SecuenciaJornada {
        +EVENTOS TipoAsistencia
        +siguienteEvento(registros) TipoAsistencia
        +validarOrden(evento) bool
        +jornadaCompleta(registros) bool
    }

    class AuthService {
        +login(usuario, password) Administrador
        +hashPassword(password) String
        +recuperarPassword(email) String
        +verificarPassword(password) bool
    }

    class ImportacionService {
        +importarExcel(archivo) ResultadoImportacion
        -upsertEmpleado(datos) Empleado
    }

    class ReporteService {
        +filtrar(criterios) Asistencia
        +generarHojaPorDia(fecha) Hoja
        +exportarExcel(periodo) Archivo
    }

    class EvidenciaService {
        +subirFoto(archivo) Fotografia
        +obtenerUrl(idFotografia) String
        +eliminarFoto(idFotografia) bool
    }

    Empleado "1" --> "0..*" Asistencia : registra
    Asistencia "1" --> "1" Fotografia : evidencia
    Asistencia ..> SecuenciaJornada : valida secuencia
    Empleado ..> EstadoEmpleado : usa
    Asistencia ..> TipoAsistencia : usa
    Administrador --> AuthService : se autentica
    Administrador --> ImportacionService : importa personal
    Administrador --> ReporteService : genera reportes
    ReporteService --> Asistencia : consulta
    ImportacionService --> Empleado : crea / actualiza
    EvidenciaService --> Fotografia : gestiona archivos
```

---

## 4. Diagrama de Flujo

### 4.1 Flujo de registro en el Kiosco (Personal / Practicantes)

```mermaid
flowchart TD
    INICIO(["Empleado llega al kiosco"]) --> FOTO["Capturar fotografía<br/>reconocimiento facial + evidencia"]
    FOTO --> RECON{"¿Empleado reconocido<br/>y estado ACTIVO? (RN-01)"}

    RECON -->|No| ALERTA["Mostrar: no reconocido o inactivo<br/>Reintentar la captura"]
    ALERTA --> FOTO

    RECON -->|Sí| DATOS["Mostrar datos del empleado<br/>e historial del día"]
    DATOS --> COMPLETA{"¿Jornada completa?"}
    COMPLETA -->|Sí| JORNADA["Mostrar: ¡Jornada completada!"]
    JORNADA --> FIN(["Fin"])

    COMPLETA -->|No| SIGUIENTE["Determinar el siguiente evento<br/>ENTRADA → SALIDA A COMIDA →<br/>REGRESO DE COMIDA → SALIDA (RN-02)"]
    SIGUIENTE --> GUARDAR["Guardar marcaje<br/>hora del servidor + referencia de foto (RN-03 / RN-08)"]
    GUARDAR --> CONFIRMA["Confirmación con el siguiente evento"]
    CONFIRMA --> FIN
```

### 4.2 Flujo del Administrador (gestión y reportes)

```mermaid
flowchart TD
    A0(["Acceso del Administrador"]) --> A1["Ingresar usuario y contraseña"]
    A1 --> A2{"¿Credenciales válidas?"}
    A2 -->|No| A1
    A2 -->|Sí| A3{"¿Debe cambiar contraseña?"}
    A3 -->|Sí| A4["Cambio de contraseña obligatorio"]
    A4 --> A5["Panel de Administración"]
    A3 -->|No| A5

    A5 --> MOD{"Seleccionar módulo"}

    MOD -->|Empleados| E1["Registrar / editar empleado"]
    MOD -->|Empleados| E2["Importar Excel<br/>existe: actualiza · no existe: crea"]
    MOD -->|Empleados| E3["Activar / desactivar empleado"]

    MOD -->|Reportes| R1["Filtrar por fecha exacta, rango, mes,<br/>sede, área y tipo de evento"]
    R1 --> R2["Visualizar / eliminar evidencias fotográficas"]
    R2 --> R3["Exportar a Excel cada 15 días<br/>con los filtros aplicados"]
    R3 --> R4{"¿Quincena sin registros?"}
    R4 -->|Sí| R5["Hoja con leyenda: Sin registros encontrados"]
    R4 -->|No| R6["Hoja con los marcajes de la quincena"]
    R5 --> FIN(["Fin"])
    R6 --> FIN

    MOD -->|Configuración| C1["Cambiar contraseña / recuperar acceso"]
    C1 --> A5
```

---

## 5. Diagrama de Bloques (Arquitectura)

```mermaid
flowchart TB
    subgraph CLIENTE["Capa de Presentación · Navegador (PC / Tablet / Móvil)"]
        KIOSCO["Módulo Kiosco<br/>Personal / Practicantes"]
        ADMIN["Panel de Administración<br/>Administrador"]
        CAM["API MediaDevices<br/>Cámara Web"]
    end

    subgraph FRONT["Frontend · Next.js / React + TypeScript + Vite"]
        UI["Componentes de interfaz<br/>CSS / Bootstrap"]
        RUTAS["Gestión de estado y rutas"]
    end

    subgraph BACK["Backend · Next.js API Routes / Node.js"]
        API_ASIS["API Asistencias<br/>Secuencia y validación"]
        API_EMP["API Empleados<br/>CRUD + importación"]
        API_REP["API Reportes<br/>Filtros + exportación"]
        API_AUTH["API Autenticación<br/>Hash de contraseña"]
        SVC_FOTO["Servicio de Evidencias<br/>Subida de fotografías"]
        XLS["Procesador Excel<br/>Importación / Exportación"]
    end

    subgraph DATOS["Capa de Persistencia"]
        ORM["Prisma ORM"]
        PG[("PostgreSQL<br/>Empleado · Asistencia<br/>Fotografía · Administrador")]
        FS[("Sistema de Archivos<br/>Fotos de evidencia")]
    end

    KIOSCO --> UI
    ADMIN --> UI
    CAM --> KIOSCO
    UI --> RUTAS
    RUTAS --> API_ASIS
    RUTAS --> API_EMP
    RUTAS --> API_REP
    RUTAS --> API_AUTH
    KIOSCO --> SVC_FOTO
    API_ASIS --> ORM
    API_EMP --> ORM
    API_REP --> ORM
    API_AUTH --> ORM
    API_EMP --> XLS
    API_REP --> XLS
    SVC_FOTO --> FS
    SVC_FOTO --> ORM
    ORM --> PG
```

**Resumen de capas:** presentación (kiosco + panel), frontend React/Next.js, backend de API Routes con servicios de asistencias, empleados, reportes, autenticación y evidencias; persistencia en PostgreSQL vía Prisma y sistema de archivos para las fotografías (en la base solo se guarda la referencia, RN-03.4).

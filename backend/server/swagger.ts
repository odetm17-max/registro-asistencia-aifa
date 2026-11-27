export const swaggerDocument = {
  openapi: '3.0.3',
  info: {
    title: 'Sistema de Registro de Asistencia AIFA - API',
    version: '1.0.0',
    description:
      'Documentación interactiva de la API Backend conectada a PostgreSQL en AWS RDS (v1.0). Permite realizar pruebas manuales de autenticación, catálogos, empleados, asistencias, registro fotográfico y reportes.',
  },
  servers: [
    {
      url: '/',
      description: 'Servidor Actual (Local, Ngrok o Localtunnel)',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Introduce el token JWT obtenido del endpoint /api/admin/login con formato: Bearer <token>',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          mensaje: { type: 'string', example: 'Descripción del error' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['usuario', 'password'],
        properties: {
          usuario: { type: 'string', example: 'admin' },
          password: { type: 'string', example: '561813' },
        },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          token: { type: 'string', example: 'eyJhbGciOiJIUzI1Ni...' },
          usuario: { type: 'string', example: 'admin' },
          rol: { type: 'string', example: 'SUPERADMIN' },
        },
      },
      CatalogoItem: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          nombre: { type: 'string' },
          descripcion: { type: 'string', nullable: true },
        },
      },
      CatTurnoItem: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          nombre: { type: 'string', example: 'Matutino 08:00-16:00' },
          horaEntrada: { type: 'string', format: 'date-time' },
          horaSalida: { type: 'string', format: 'date-time' },
          toleranciaMinutos: { type: 'integer', example: 10 },
        },
      },
      EmpleadoInput: {
        type: 'object',
        required: ['numeroEmpleado', 'nombreCompleto'],
        properties: {
          numeroEmpleado: { type: 'string', example: '1001' },
          nombreCompleto: { type: 'string', example: 'Carlos Martínez López' },
          sedeId: { type: 'string', format: 'uuid', nullable: true },
          areaId: { type: 'string', format: 'uuid', nullable: true },
          turnoId: { type: 'string', format: 'uuid', nullable: true },
          estado: { type: 'string', enum: ['ACTIVO', 'INACTIVO'], default: 'ACTIVO' },
        },
      },
      AsistenciaInput: {
        type: 'object',
        required: ['numeroEmpleado', 'fotoBase64'],
        properties: {
          numeroEmpleado: { type: 'string', example: '1001' },
          fotoBase64: {
            type: 'string',
            description: 'Cadena Base64 de la imagen capturada (data:image/jpeg;base64,...)',
            example: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD...',
          },
          tipo: {
            type: 'string',
            enum: ['ENTRADA', 'SALIDA_A_COMER', 'REGRESO_DE_COMIDA', 'SALIDA'],
            description: 'Opcional. Si no se envía, el backend determina el siguiente evento automáticamente.',
          },
        },
      },
    },
  },
  tags: [
    { name: 'Health', description: 'Monitoreo y estado del servicio' },
    { name: 'Autenticación', description: 'Gestión de sesiones de administradores con JWT' },
    { name: 'Catálogos', description: 'Sedes, Áreas y Turnos configurados en AWS RDS' },
    { name: 'Empleados', description: 'Gestión y padrón de empleados' },
    { name: 'Asistencias', description: 'Registro de asistencias con fotografía y reportes' },
  ],
  paths: {
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Verificar salud del backend',
        responses: {
          200: {
            description: 'Servicio en línea',
            content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean', example: true } } } } },
          },
        },
      },
    },
    '/api/admin/login': {
      post: {
        tags: ['Autenticación'],
        summary: 'Iniciar sesión como administrador',
        description: 'Autentica credenciales y genera un Bearer JWT válido por 8 horas.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } },
        },
        responses: {
          200: {
            description: 'Inicio de sesión exitoso',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginResponse' } } },
          },
          401: { description: 'Usuario o contraseña incorrectos' },
          403: { description: 'Cuenta desactivada' },
        },
      },
    },
    '/api/admin/me': {
      get: {
        tags: ['Autenticación'],
        summary: 'Obtener datos de la sesión actual',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Datos del token decodificado' },
          401: { description: 'No autorizado' },
        },
      },
    },
    '/api/admin/password': {
      put: {
        tags: ['Autenticación'],
        summary: 'Cambiar contraseña del administrador autenticado',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['currentPassword', 'newPassword'],
                properties: {
                  currentPassword: { type: 'string', example: '561813' },
                  newPassword: { type: 'string', example: 'NuevaPassword123*' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Contraseña actualizada' },
          400: { description: 'Contraseña actual incorrecta' },
          401: { description: 'No autorizado' },
        },
      },
    },
    '/api/admin/registro': {
      post: {
        tags: ['Autenticación'],
        summary: 'Registrar un nuevo administrador secundario',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['usuario', 'password', 'authorizationCode'],
                properties: {
                  usuario: { type: 'string', example: 'operador1' },
                  password: { type: 'string', example: 'Operador2026*' },
                  authorizationCode: { type: 'string', example: 'CARGA-AEREA-2026' },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Administrador creado con rol ADMIN' },
          403: { description: 'Código de autorización inválido' },
          409: { description: 'Usuario ya existente' },
        },
      },
    },
    '/api/catalogos/sedes': {
      get: {
        tags: ['Catálogos'],
        summary: 'Listar sedes activas',
        responses: {
          200: {
            description: 'Lista de sedes',
            content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/CatalogoItem' } } } },
          },
        },
      },
    },
    '/api/catalogos/areas': {
      get: {
        tags: ['Catálogos'],
        summary: 'Listar áreas activas',
        responses: {
          200: {
            description: 'Lista de áreas',
            content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/CatalogoItem' } } } },
          },
        },
      },
    },
    '/api/catalogos/turnos': {
      get: {
        tags: ['Catálogos'],
        summary: 'Listar turnos y tolerancias',
        responses: {
          200: {
            description: 'Lista de turnos',
            content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/CatTurnoItem' } } } },
          },
        },
      },
    },
    '/api/empleados-activos': {
      get: {
        tags: ['Empleados'],
        summary: 'Listar empleados activos (Público para Kiosco)',
        responses: {
          200: { description: 'Lista de empleados activos con sedes y turnos' },
        },
      },
    },
    '/api/empleados': {
      get: {
        tags: ['Empleados'],
        summary: 'Listar y buscar empleados (Protegido)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Búsqueda por nombre o número de empleado' },
        ],
        responses: {
          200: { description: 'Lista completa de empleados con relaciones' },
          401: { description: 'No autorizado' },
        },
      },
      post: {
        tags: ['Empleados'],
        summary: 'Crear nuevo empleado (Protegido)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EmpleadoInput' } } },
        },
        responses: {
          201: { description: 'Empleado creado correctamente' },
          409: { description: 'Número de empleado duplicado' },
        },
      },
    },
    '/api/empleados/{numero}': {
      get: {
        tags: ['Empleados'],
        summary: 'Consultar empleado por número (Público)',
        parameters: [{ name: 'numero', in: 'path', required: true, schema: { type: 'string' }, example: '1001' }],
        responses: {
          200: { description: 'Datos del empleado' },
          404: { description: 'Empleado no encontrado' },
        },
      },
      put: {
        tags: ['Empleados'],
        summary: 'Actualizar empleado (Protegido)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'numero', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  nombreCompleto: { type: 'string' },
                  sedeId: { type: 'string', format: 'uuid', nullable: true },
                  areaId: { type: 'string', format: 'uuid', nullable: true },
                  turnoId: { type: 'string', format: 'uuid', nullable: true },
                  estado: { type: 'string', enum: ['ACTIVO', 'INACTIVO'] },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Empleado actualizado' },
          404: { description: 'Empleado no encontrado' },
        },
      },
      delete: {
        tags: ['Empleados'],
        summary: 'Eliminar o dar baja lógica a un empleado (Protegido)',
        description: 'Si tiene asistencias registradas, realiza baja lógica (INACTIVO); si no tiene historial, lo elimina del padrón.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'numero', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Empleado eliminado o desactivado' },
          404: { description: 'Empleado no encontrado' },
        },
      },
    },
    '/api/empleados/{numero}/estado': {
      patch: {
        tags: ['Empleados'],
        summary: 'Cambiar estado ACTIVO / INACTIVO (Protegido)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'numero', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['estado'],
                properties: { estado: { type: 'string', enum: ['ACTIVO', 'INACTIVO'] } },
              },
            },
          },
        },
        responses: {
          200: { description: 'Estado actualizado' },
        },
      },
    },
    '/api/asistencias/hoy/{numero}': {
      get: {
        tags: ['Asistencias'],
        summary: 'Consultar asistencias registradas hoy para un empleado',
        parameters: [{ name: 'numero', in: 'path', required: true, schema: { type: 'string' }, example: '1001' }],
        responses: {
          200: {
            description: 'Lista de eventos del día y el siguiente evento esperado (ENTRADA, SALIDA_A_COMER, etc.)',
          },
        },
      },
    },
    '/api/asistencias': {
      get: {
        tags: ['Asistencias'],
        summary: 'Reporte de asistencias con filtros y paginación (Protegido)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'fecha', in: 'query', schema: { type: 'string' }, description: 'Fecha exacta YYYY-MM-DD' },
          { name: 'desde', in: 'query', schema: { type: 'string' }, description: 'Rango desde YYYY-MM-DD' },
          { name: 'hasta', in: 'query', schema: { type: 'string' }, description: 'Rango hasta YYYY-MM-DD' },
          { name: 'mes', in: 'query', schema: { type: 'string' }, description: 'Mes YYYY-MM' },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Buscar por nombre o número' },
          { name: 'sede', in: 'query', schema: { type: 'string' }, description: 'Filtrar por nombre de sede' },
          { name: 'area', in: 'query', schema: { type: 'string' }, description: 'Filtrar por nombre de área' },
          { name: 'tipo', in: 'query', schema: { type: 'string', enum: ['ENTRADA', 'SALIDA_A_COMER', 'REGRESO_DE_COMIDA', 'SALIDA'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          200: { description: 'Reporte paginado con nombres, fotos y puntualidad' },
        },
      },
      post: {
        tags: ['Asistencias'],
        summary: 'Registrar nueva asistencia con fotografía',
        description: 'Registra la asistencia en AWS RDS. La fecha y hora exactas son calculadas por el trigger en PostgreSQL (America/Mexico_City). La fotografía se guarda en disco y se almacena la referencia.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/AsistenciaInput' } } },
        },
        responses: {
          201: { description: 'Asistencia registrada con estatus de puntualidad' },
          400: { description: 'Fotografía no válida o secuencia incorrecta' },
          403: { description: 'Empleado inactivo' },
          404: { description: 'Empleado no encontrado' },
          409: { description: 'Evento ya registrado hoy o jornada completada' },
        },
      },
    },
    '/api/asistencias/exportar': {
      get: {
        tags: ['Asistencias'],
        summary: 'Exportar asistencias a Excel .xlsx (Protegido)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'fecha', in: 'query', schema: { type: 'string' } },
          { name: 'desde', in: 'query', schema: { type: 'string' } },
          { name: 'hasta', in: 'query', schema: { type: 'string' } },
          { name: 'mes', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Archivo Excel generado dinámicamente',
            content: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {} },
          },
        },
      },
    },
    '/api/asistencias/{id}/fotografia': {
      get: {
        tags: ['Asistencias'],
        summary: 'Descargar la imagen de evidencia de una asistencia',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          200: {
            description: 'Imagen JPEG de evidencia',
            content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } },
          },
          404: { description: 'Fotografía no encontrada' },
        },
      },
    },
    '/api/empleados/importar': {
      post: {
        tags: ['Empleados'],
        summary: 'Carga masiva desde archivo Excel .xlsx (Protegido)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  file: { type: 'string', format: 'binary', description: 'Archivo Excel (.xlsx o .xls)' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Resumen de inserciones, actualizaciones y registro en cargas_masivas' },
        },
      },
    },
  },
};

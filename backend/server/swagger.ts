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
          usuario: { type: 'string', example: 'admin', description: 'Nombre de usuario o correo corporativo (@carga-aerea.com)' },
          password: { type: 'string', example: '561813' },
        },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          token: { type: 'string', example: 'eyJhbGciOiJIUzI1Ni...' },
          usuario: { type: 'string', example: 'admin' },
          rol: { type: 'string', example: 'SUPERADMIN' },
          nombre: { type: 'string', example: 'Administrador General AIFA' },
          email: { type: 'string', nullable: true },
          debeCambiarPassword: { type: 'boolean', description: 'true tras un restablecimiento: debe usar PUT /api/admin/password' },
          ultimoAcceso: { type: 'string', format: 'date-time', nullable: true, description: 'Acceso anterior a este inicio de sesión' },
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
          numeroEmpleado: { type: 'string', pattern: '^[0-9]{1,50}$', example: '1001', description: 'Solo dígitos (se conservan los ceros iniciales)' },
          nombreCompleto: { type: 'string', maxLength: 200, example: 'Carlos Martínez López', description: 'Letras, espacios, puntos, guiones y apóstrofes' },
          sedeId: { type: 'string', format: 'uuid', nullable: true },
          areaId: { type: 'string', format: 'uuid', nullable: true },
          turnoId: { type: 'string', format: 'uuid', nullable: true },
          estado: { type: 'string', enum: ['ACTIVO', 'INACTIVO'], default: 'ACTIVO' },
          motivoBaja: { type: 'string', minLength: 5, maxLength: 255, description: 'Obligatorio si estado = INACTIVO' },
        },
      },
      MotivoInput: {
        type: 'object',
        required: ['motivo'],
        properties: { motivo: { type: 'string', minLength: 5, maxLength: 255, example: 'Marcaje duplicado por doble toque' } },
      },
      AsistenciaInput: {
        type: 'object',
        required: ['fotoBase64'],
        properties: {
          fotoBase64: {
            type: 'string',
            description:
              'JPEG real (se validan los bytes) de hasta 2 MB como data URL. El empleado lo identifica el servicio facial; cualquier numeroEmpleado enviado se ignora.',
            example: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD...',
          },
        },
      },
      FotoInput: {
        type: 'object',
        required: ['fotoBase64'],
        properties: {
          fotoBase64: { type: 'string', description: 'JPEG real ≤ 2 MB como data URL (WEBP/PNG se convierten en el cliente)' },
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
    { name: 'Dashboard', description: 'Métricas agregadas para el panel administrativo' },
    { name: 'Biometría', description: 'Registro de referencias faciales vía Express (el servicio facial es interno)' },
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
        description:
          'Acepta nombre de usuario o correo @carga-aerea.com (sin distinguir mayúsculas en el correo). Responde el mismo 401 si la cuenta no existe o la contraseña es incorrecta. Autentica credenciales y genera un Bearer JWT válido por 8 horas. Registra ultimo_acceso y devuelve el acceso anterior. Si debeCambiarPassword = true, el resto de endpoints protegidos responde 403 (codigo DEBE_CAMBIAR_PASSWORD) hasta usar PUT /api/admin/password.',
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
        summary: 'Perfil del administrador autenticado (desde la BD)',
        description: 'Disponible aun con un cambio de contraseña pendiente. 401 si la cuenta ya no existe o está desactivada.',
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Perfil actual',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { admin: {
                    type: 'object',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      username: { type: 'string' },
                      nombre: { type: 'string' },
                      email: { type: 'string', nullable: true },
                      rol: { type: 'string', enum: ['SUPERADMIN', 'ADMIN'] },
                      activo: { type: 'boolean' },
                      debeCambiarPassword: { type: 'boolean' },
                      ultimoAcceso: { type: 'string', format: 'date-time', nullable: true },
                    },
                  } } },
              },
            },
          },
          401: { description: 'No autorizado o cuenta desactivada' },
        },
      },
    },
    '/api/admin/password': {
      put: {
        tags: ['Autenticación'],
        summary: 'Cambiar contraseña del administrador autenticado',
        description: 'También completa el cambio obligatorio tras un restablecimiento (debe_cambiar_password = false).',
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
          400: { description: 'Contraseña actual incorrecta, nueva igual a la actual o no cumple la política' },
          401: { description: 'No autorizado' },
        },
      },
    },
    '/api/admin/usuarios': {
      get: {
        tags: ['Autenticación'],
        summary: 'Listar administradores (solo SUPERADMIN)',
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Administradores registrados (sin hash de contraseña)',
            content: { 'application/json': { schema: { type: 'array', items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      username: { type: 'string' },
                      nombre: { type: 'string' },
                      email: { type: 'string', nullable: true },
                      rol: { type: 'string', enum: ['SUPERADMIN', 'ADMIN'] },
                      activo: { type: 'boolean' },
                      debeCambiarPassword: { type: 'boolean' },
                      ultimoAcceso: { type: 'string', format: 'date-time', nullable: true },
                    },
                  } } } },
          },
          403: { description: 'Requiere rol SUPERADMIN' },
        },
      },
    },
    '/api/admin/usuarios/{id}/email': {
      patch: {
        tags: ['Autenticación'],
        summary: 'Asignar o corregir el correo corporativo de un administrador (solo SUPERADMIN)',
        description: 'Solo dominio @carga-aerea.com; único. El cambio queda en auditoria_logs (anterior y nuevo).',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email'],
                properties: { email: { type: 'string', format: 'email', example: 'jonathan@carga-aerea.com' } },
              },
            },
          },
        },
        responses: {
          200: { description: 'Perfil actualizado del administrador' },
          400: { description: 'Correo inválido o fuera de @carga-aerea.com' },
          403: { description: 'Requiere rol SUPERADMIN' },
          404: { description: 'Administrador no encontrado' },
          409: { description: 'El correo ya pertenece a otra cuenta' },
        },
      },
    },
    '/api/admin/usuarios/{id}/restablecer-password': {
      post: {
        tags: ['Autenticación'],
        summary: 'Generar contraseña temporal para otro administrador (solo SUPERADMIN)',
        description:
          'Genera una contraseña aleatoria que cumple la política, la devuelve UNA sola vez y obliga a cambiarla en el siguiente acceso. Queda en auditoria_logs (sin la contraseña). No aplica a la propia cuenta.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          200: {
            description: 'Contraseña temporal generada',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    mensaje: { type: 'string' },
                    username: { type: 'string' },
                    passwordTemporal: { type: 'string', example: 'Kp7#xMq2aRt9' },
                  },
                },
              },
            },
          },
          400: { description: 'Intento de restablecer la propia cuenta' },
          403: { description: 'Requiere rol SUPERADMIN' },
          404: { description: 'Administrador no encontrado' },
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
                  email: { type: 'string', format: 'email', nullable: true, pattern: '@carga-aerea\\.com$', description: 'Opcional; solo dominio @carga-aerea.com, único y guardado en minúsculas' },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Administrador creado con rol ADMIN' },
          403: { description: 'Código de autorización inválido' },
          400: { description: 'Contraseña o correo no válidos' },
          409: { description: 'Usuario o correo ya existente' },
        },
      },
    },
    '/api/catalogos/sedes': {
      get: {
        tags: ['Catálogos'],
        summary: 'Listar sedes activas (Protegido)',
        security: [{ bearerAuth: [] }],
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
        summary: 'Listar áreas activas (Protegido)',
        security: [{ bearerAuth: [] }],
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
        summary: 'Listar turnos y tolerancias (Protegido)',
        security: [{ bearerAuth: [] }],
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
        summary: 'Listar empleados activos (Protegido)',
        security: [{ bearerAuth: [] }],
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
        summary: 'Consultar empleado por número (Protegido)',
        security: [{ bearerAuth: [] }],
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
                  motivoBaja: { type: 'string', minLength: 5, maxLength: 255, description: 'Obligatorio al pasar de ACTIVO a INACTIVO' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Empleado actualizado' },
          400: { description: 'Datos inválidos o falta el motivo de baja' },
          404: { description: 'Empleado no encontrado' },
        },
      },
      delete: {
        tags: ['Empleados'],
        summary: 'Eliminar o dar baja lógica a un empleado (Protegido)',
        description: 'Si tiene asistencias registradas, realiza baja lógica (INACTIVO) guardando fecha y motivo; si no tiene historial, lo elimina del padrón. La respuesta indica tipo = BAJA_LOGICA | ELIMINADO. El motivo queda en auditoria_logs.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'numero', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/MotivoInput' } } },
        },
        responses: {
          200: { description: 'Empleado eliminado (ELIMINADO) o desactivado (BAJA_LOGICA)' },
          400: { description: 'Motivo faltante o inválido' },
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
                properties: {
                  estado: { type: 'string', enum: ['ACTIVO', 'INACTIVO'] },
                  motivo: { type: 'string', minLength: 5, maxLength: 255, description: 'Obligatorio al desactivar; se guarda como motivo_baja' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Estado actualizado (al reactivar se limpian fecha y motivo de baja)' },
          400: { description: 'Estado inválido o falta el motivo de baja' },
        },
      },
    },
    '/api/asistencias/hoy/{numero}': {
      get: {
        tags: ['Asistencias'],
        summary: 'Consultar asistencias registradas hoy para un empleado (Protegido)',
        security: [{ bearerAuth: [] }],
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
        summary: 'Marcaje del Kiosco por reconocimiento facial (Público, limitado por IP)',
        description:
          'El cliente envía SOLO la fotografía. Express valida que sea un JPEG real, la envía al servicio facial interno y registra el siguiente evento del empleado RECONOCIDO (resultado: REGISTRADO | JORNADA_COMPLETADA | INACTIVO | NO_RECONOCIDO | ESPERA | FOTO_INVALIDA | SERVICIO_NO_DISPONIBLE). Fecha y hora las calcula el trigger (America/Mexico_City); la foto se guarda en un directorio privado y solo se consulta con GET /api/asistencias/{id}/fotografia (JWT).',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/AsistenciaInput' } } },
        },
        responses: {
          201: {
            description: 'Asistencia registrada con estatus de puntualidad',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    mensaje: { type: 'string' },
                    tipo: { type: 'string', enum: ['ENTRADA', 'SALIDA_A_COMER', 'REGRESO_DE_COMIDA', 'SALIDA'] },
                    estatusPuntualidad: { type: 'string', enum: ['A_TIEMPO', 'RETARDO', 'SALIDA_ANTICIPADA', 'NO_APLICA'] },
                    minutosRetardo: { type: 'integer', nullable: true, description: 'Minutos desde la hora de entrada del turno (solo RETARDO)' },
                    minutosSalidaAnticipada: { type: 'integer', nullable: true, description: 'Minutos antes de la hora de salida del turno (solo SALIDA_ANTICIPADA)' },
                    siguiente: { type: 'string', description: 'Siguiente evento o JORNADA_COMPLETADA' },
                    asistencia: { type: 'object' },
                    fotografiaId: { type: 'string', format: 'uuid' },
                    timestamp: { type: 'string', format: 'date-time' },
                    fecha: { type: 'string', example: '2026-11-30', description: 'Fecha local de México (trigger)' },
                    hora: { type: 'string', example: '09:05:12', description: 'Hora local de México (trigger)' },
                  },
                },
              },
            },
          },
          400: { description: 'Fotografía no válida o secuencia incorrecta' },
          403: { description: 'Empleado inactivo' },
          404: { description: 'Empleado no encontrado' },
          409: { description: 'Evento ya registrado hoy o jornada completada' },
        },
      },
    },
    '/api/biometria/empleados/{numero}/fotos': {
      post: {
        tags: ['Biometría'],
        summary: 'Registrar una fotografía facial adjunta desde el panel (Protegido)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'numero', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/FotoInput' } } } },
        responses: {
          201: { description: 'Referencia facial registrada (auditada)' },
          409: { description: 'El rostro ya pertenece a otro empleado' },
          413: { description: 'Fotografía mayor a 2 MB' },
          415: { description: 'El contenido no es un JPEG real' },
          422: { description: 'Cero o más de un rostro' },
          503: { description: 'Servicio facial no disponible o sin configurar' },
        },
      },
    },
    '/api/biometria/enrolamientos': {
      post: {
        tags: ['Biometría'],
        summary: 'Autorizar el registro del rostro en el Kiosco (Protegido)',
        description: 'Emite un token firmado de 10 minutos, ligado a un empleado y al administrador. No sirve como sesión de administrador.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['numeroEmpleado'], properties: { numeroEmpleado: { type: 'string' } } } } },
        },
        responses: { 201: { description: '{ token, expiraEn, numeroEmpleado }' }, 404: { description: 'Empleado no encontrado' } },
      },
    },
    '/api/biometria/enrolamiento': {
      get: {
        tags: ['Biometría'],
        summary: 'Datos del enrolamiento autorizado (token del Kiosco)',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: '{ empleado, expiraEn, capturasDisponibles }' }, 401: { description: 'Token inválido o expirado' } },
      },
    },
    '/api/biometria/enrolamiento/fotos': {
      post: {
        tags: ['Biometría'],
        summary: 'Enviar una captura del enrolamiento (token del Kiosco, máx. 3)',
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/FotoInput' } } } },
        responses: {
          201: { description: '{ capturasRestantes }' },
          401: { description: 'Token inválido, expirado o admin sin acceso' },
          429: { description: 'La autorización ya completó sus capturas' },
        },
      },
    },
    '/api/asistencias/exportar': {
      get: {
        tags: ['Asistencias'],
        summary: 'Exportar asistencias a Excel .xlsx (Protegido)',
        description:
          'Una hoja por día. Prioridad del periodo: fecha → desde/hasta (máx. 31 días) → mes → mes en curso (America/Mexico_City).',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'fecha', in: 'query', schema: { type: 'string' }, description: 'Día exacto YYYY-MM-DD' },
          { name: 'desde', in: 'query', schema: { type: 'string' }, description: 'Inicio del rango YYYY-MM-DD' },
          { name: 'hasta', in: 'query', schema: { type: 'string' }, description: 'Fin del rango YYYY-MM-DD' },
          { name: 'mes', in: 'query', schema: { type: 'string' }, description: 'Mes YYYY-MM' },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Nombre o número de empleado' },
          { name: 'sede', in: 'query', schema: { type: 'string' } },
          { name: 'area', in: 'query', schema: { type: 'string' } },
          { name: 'tipo', in: 'query', schema: { type: 'string', enum: ['ENTRADA', 'SALIDA_A_COMER', 'REGRESO_DE_COMIDA', 'SALIDA'] } },
        ],
        responses: {
          200: {
            description: 'Archivo Excel generado dinámicamente',
            content: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {} },
          },
          400: { description: 'Fecha, rango o mes no válido, o periodo mayor a 31 días' },
          401: { description: 'No autenticado' },
        },
      },
    },
    '/api/dashboard/resumen': {
      get: {
        tags: ['Dashboard'],
        summary: 'Métricas agregadas del día para el panel (Protegido)',
        description:
          'Conteos calculados en PostgreSQL: empleados por estado, marcajes del día por tipo, puntualidad y hora (America/Mexico_City), y los 5 marcajes más recientes.',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'fecha', in: 'query', schema: { type: 'string' }, description: 'Día YYYY-MM-DD (por defecto, hoy en México)' },
        ],
        responses: {
          200: {
            description: 'Resumen del día',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    fecha: { type: 'string', example: '2026-11-30' },
                    empleados: {
                      type: 'object',
                      properties: {
                        total: { type: 'integer' },
                        activos: { type: 'integer' },
                        inactivos: { type: 'integer' },
                      },
                    },
                    marcajes: {
                      type: 'object',
                      properties: {
                        total: { type: 'integer' },
                        empleadosConMarcaje: { type: 'integer' },
                        porTipo: {
                          type: 'object',
                          example: { ENTRADA: 40, SALIDA_A_COMER: 12, REGRESO_DE_COMIDA: 10, SALIDA: 0 },
                        },
                        porPuntualidad: {
                          type: 'object',
                          example: { A_TIEMPO: 35, RETARDO: 5, SALIDA_ANTICIPADA: 0, NO_APLICA: 22 },
                        },
                        minutosRetardoTotal: { type: 'integer', description: 'Suma de minutos de retardo del día' },
                        minutosSalidaAnticipadaTotal: { type: 'integer', description: 'Suma de minutos de salida anticipada del día' },
                        porHora: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: { hora: { type: 'integer', example: 9 }, total: { type: 'integer' } },
                          },
                        },
                      },
                    },
                    ultimos: {
                      type: 'array',
                      description: 'Mismo formato que los elementos de GET /api/asistencias',
                      items: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
          400: { description: 'Fecha no válida' },
          401: { description: 'No autenticado' },
        },
      },
    },
    '/api/asistencias/{id}': {
      patch: {
        tags: ['Asistencias'],
        summary: 'Corregir el tipo de una asistencia (Protegido)',
        description: 'No permite dejar una secuencia diaria inválida. El tipo anterior, el nuevo y el motivo quedan en auditoria_logs.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['tipo', 'motivo'],
                properties: {
                  tipo: { type: 'string', enum: ['ENTRADA', 'SALIDA_A_COMER', 'REGRESO_DE_COMIDA', 'SALIDA'] },
                  motivo: { type: 'string', minLength: 5, maxLength: 255, example: 'Marcaje duplicado por doble toque' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Asistencia corregida' },
          400: { description: 'Tipo o motivo inválido, o la corrección dejaría una secuencia incorrecta' },
          404: { description: 'Asistencia no encontrada' },
        },
      },
      delete: {
        tags: ['Asistencias'],
        summary: 'Eliminar una asistencia y su evidencia (Protegido)',
        description: 'Solo desde el último evento del día para no romper la secuencia. El motivo queda en auditoria_logs.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/MotivoInput' } } },
        },
        responses: {
          200: { description: 'Asistencia eliminada' },
          400: { description: 'Motivo inválido o dejaría secuencia inválida' },
          404: { description: 'Asistencia no encontrada' },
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

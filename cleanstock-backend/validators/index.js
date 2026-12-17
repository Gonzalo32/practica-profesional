// Reglas para revisar los datos que llegan antes de que lleguen al controlador; cada lista termina en validate
const { body, param, query } = require('express-validator');
const { validate } = require('../middlewares/validate');

// Valores permitidos para cada campo de lista
const ROLES = ['Administrador', 'Solicitante', 'Despachante', 'Usuario Responsable', 'Proveedor'];
const BRANCH_TYPES = ['filial', 'Zona', 'sucursal', 'dependencia', 'sector'];
const ORDER_STATUSES = ['EN_PREPARACION', 'DESPACHADO', 'ENTREGADO', 'RECHAZADO', 'CANCELADO'];
const INFORMAL_ENTRY_TYPES = ['ENCONTRADO', 'DONACION', 'DEVOLUCION', 'EXCEDENTE', 'SIN_OC'];
const EXIT_TYPES = ['VENTA', 'CONSUMO', 'ROTURA', 'VENCIDO', 'OTRO'];

// Campo obligatorio con formato de id de MongoDB
const mongoId = (field, label) => body(field).isMongoId().withMessage(`${label} inválido`);
// Id de MongoDB que puede venir vacío
const optionalMongoId = (field, label) => body(field).optional({ values: 'falsy' }).isMongoId().withMessage(`${label} inválido`);
// El id que viene en la URL
const idParam = (name = 'id') => param(name).isMongoId().withMessage('Identificador inválido');
// Número entero mayor a 0 (y lo convierte a número)
const positiveInt = (field, label) => body(field).isInt({ min: 1 }).withMessage(`${label} debe ser un número entero mayor a 0`).toInt();
// Texto obligatorio, sin espacios sobrantes y con largo máximo
const requiredText = (field, label, max = 200) => body(field)
  .isString().withMessage(`${label} es obligatorio`)
  .trim()
  .notEmpty().withMessage(`${label} es obligatorio`)
  .isLength({ max }).withMessage(`${label} no puede superar ${max} caracteres`);
// Texto que puede no venir, con largo máximo
const optionalText = (field, label, max = 500) => body(field)
  .optional({ values: 'null' })
  .isString().withMessage(`${label} debe ser texto`)
  .trim()
  .isLength({ max }).withMessage(`${label} no puede superar ${max} caracteres`);

// Login: usuario y contraseña obligatorios
const login = [
  requiredText('username', 'El usuario'),
  body('password').isString().notEmpty().withMessage('La contraseña es obligatoria'),
  validate
];

// Crear usuario: el usuario es un correo, la contraseña tiene al menos 6 caracteres y el rol tiene que existir
const createUser = [
  body('username').isEmail().withMessage('El correo electrónico no es válido').normalizeEmail({ gmail_remove_dots: false }),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('El correo electrónico no es válido').normalizeEmail({ gmail_remove_dots: false }),
  body('password').isString().isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres'),
  body('role').isIn(ROLES).withMessage('Rol inválido'),
  optionalMongoId('physicalSpaceId', 'Sucursal'),
  optionalMongoId('supplierId', 'Proveedor'),
  // Si el rol es Proveedor, la empresa proveedora es obligatoria
  body('supplierId').if(body('role').equals('Proveedor')).isMongoId().withMessage('Seleccioná la empresa proveedora del usuario'),
  optionalText('firstName', 'El nombre', 80),
  optionalText('lastName', 'El apellido', 80),
  validate
];

// Editar usuario: los mismos controles, pero todo es opcional
const updateUser = [
  idParam(),
  body('username').optional().isEmail().withMessage('El correo electrónico no es válido').normalizeEmail({ gmail_remove_dots: false }),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('El correo electrónico no es válido').normalizeEmail({ gmail_remove_dots: false }),
  body('password').optional({ values: 'falsy' }).isString().isLength({ min: 6 }).withMessage('La contraseña debe tener al menos 6 caracteres'),
  body('role').optional().isIn(ROLES).withMessage('Rol inválido'),
  optionalMongoId('physicalSpaceId', 'Sucursal'),
  optionalMongoId('supplierId', 'Proveedor'),
  validate
];

// Crear sucursal
const branch = [
  requiredText('name', 'El nombre de la sucursal', 100),
  body('type').optional().isIn(BRANCH_TYPES).withMessage('Tipo de sucursal inválido'),
  optionalText('address', 'La dirección', 200),
  optionalText('phone', 'El teléfono', 50),
  optionalText('description', 'La descripción', 200),
  validate
];

// Editar sucursal
const branchUpdate = [
  idParam(),
  body('name').optional().isString().trim().notEmpty().withMessage('El nombre no puede quedar vacío').isLength({ max: 100 }),
  body('type').optional().isIn(BRANCH_TYPES).withMessage('Tipo de sucursal inválido'),
  optionalText('address', 'La dirección', 200),
  optionalText('phone', 'El teléfono', 50),
  optionalText('description', 'La descripción', 200),
  validate
];

// Crear espacio físico
const space = [
  requiredText('name', 'El nombre del espacio', 100),
  body('type').isIn(BRANCH_TYPES).withMessage(`Tipo inválido. Debe ser uno de: ${BRANCH_TYPES.join(', ')}`),
  optionalText('description', 'La descripción', 200),
  validate
];

// Editar espacio físico
const spaceUpdate = [
  idParam(),
  body('name').optional().isString().trim().notEmpty().withMessage('El nombre no puede quedar vacío').isLength({ max: 100 }).withMessage('El nombre no puede superar 100 caracteres'),
  body('type').optional().isIn(BRANCH_TYPES).withMessage(`Tipo inválido. Debe ser uno de: ${BRANCH_TYPES.join(', ')}`),
  optionalText('description', 'La descripción', 200),
  validate
];

// Ajuste de stock: uno o varios lotes con cantidad (positiva suma, negativa resta) y motivo obligatorio
const stockAdjust = [
  idParam(),
  mongoId('productId', 'Producto'),
  body('quantity').if(body('adjustments').not().exists()).isInt().withMessage('La cantidad debe ser un número entero').toInt(),
  optionalMongoId('lotId', 'Lote'),
  body('adjustments').optional().isArray({ min: 1, max: 100 }).withMessage('Indicá al menos una variante a ajustar'),
  body('adjustments.*.quantity').isInt().withMessage('La cantidad de cada variante debe ser un número entero').toInt(),
  body('adjustments.*.lotId').optional({ values: 'falsy' }).isMongoId().withMessage('Lote inválido'),
  requiredText('reason', 'El motivo', 200),
  validate
];

// Crear categoría
const category = [
  requiredText('name', 'El nombre de la categoría', 80),
  optionalText('description', 'La descripción', 300),
  validate
];

// Crear marca (force la crea aunque haya una parecida)
const brand = [
  requiredText('name', 'El nombre de la marca', 60),
  body('force').optional().isBoolean().withMessage('Valor inválido').toBoolean(),
  validate
];

// Renombrar marca
const brandUpdate = [
  idParam(),
  requiredText('name', 'El nombre de la marca', 60),
  validate
];

// Editar categoría
const categoryUpdate = [
  idParam(),
  body('name').optional().isString().trim().notEmpty().withMessage('El nombre no puede quedar vacío').isLength({ max: 80 }),
  optionalText('description', 'La descripción', 300),
  validate
];

// Campos comunes de producto, para crear y editar
const productFields = [
  optionalMongoId('categoryId', 'Categoría'),
  optionalMongoId('brandId', 'Marca'),
  optionalText('description', 'La descripción', 500),
  body('minimumStock').optional().isInt({ min: 0 }).withMessage('El stock mínimo debe ser un número entero mayor o igual a 0').toInt(),
  body('sku').optional({ values: 'falsy' }).isString().trim().isLength({ max: 40 }).withMessage('El SKU no puede superar 40 caracteres'),
  body('perishable').optional().isBoolean().withMessage('Indicá si el producto tiene vencimiento').toBoolean(),
  body('requiresApproval').optional().isBoolean().withMessage('Indicá si el producto requiere aprobación').toBoolean()
];

// Crear producto: el nombre es obligatorio
const createProduct = [
  requiredText('name', 'El nombre del producto', 120),
  ...productFields,
  validate
];

// Editar producto
const updateProduct = [
  idParam(),
  body('name').optional().isString().trim().notEmpty().withMessage('El nombre no puede quedar vacío').isLength({ max: 120 }),
  ...productFields,
  validate
];

// Ingreso de stock: producto, sucursal y cantidad obligatorios; lote y vencimiento opcionales
const stockEntry = [
  mongoId('productId', 'Producto'),
  mongoId('branchId', 'Sucursal'),
  positiveInt('quantity', 'La cantidad'),
  optionalText('lotNumber', 'El número de lote', 60),
  body('expirationDate').optional({ values: 'falsy' }).isISO8601().withMessage('El vencimiento debe ser una fecha válida'),
  optionalMongoId('supplierId', 'Proveedor'),
  optionalMongoId('brandId', 'Marca'),
  validate
];

// Crear provisión: al menos un producto, cada uno con cantidad
const provisionCreate = [
  mongoId("branchId", "Sucursal"),
  optionalMongoId("supplierId", "Proveedor"),
  optionalText("notes", "Las notas", 300),
  body("items").isArray({ min: 1, max: 100 }).withMessage("Agregá al menos un producto a la provisión"),
  body("items.*.productId").isMongoId().withMessage("Producto inválido"),
  body("items.*.quantity").isInt({ min: 1 }).withMessage("La cantidad de cada producto debe ser un número entero mayor a 0").toInt(),
  body("items.*.lotNumber").optional({ values: "falsy" }).isString().trim().isLength({ max: 60 }).withMessage("El número de lote es demasiado largo"),
  body("items.*.expirationDate").optional({ values: "falsy" }).isISO8601().withMessage("El vencimiento debe ser una fecha válida"),
  body("items.*.brandId").optional({ values: "falsy" }).isMongoId().withMessage("Marca inválida"),
  validate
];

// Corregir provisión
const provisionUpdate = [
  idParam(),
  optionalMongoId("supplierId", "Proveedor"),
  optionalText("notes", "Las notas", 300),
  optionalText("reason", "El motivo", 200),
  body("items").optional().isArray({ max: 100 }).withMessage("Productos inválidos"),
  body("items.*.id").isMongoId().withMessage("Producto de la provisión inválido"),
  body("items.*.quantity").optional().isInt({ min: 1 }).withMessage("La cantidad de cada producto debe ser un número entero mayor a 0").toInt(),
  body("items.*.lotNumber").optional({ values: "null" }).isString().trim().isLength({ max: 60 }).withMessage("El número de lote es demasiado largo"),
  body("items.*.expirationDate").optional({ values: "falsy" }).isISO8601().withMessage("El vencimiento debe ser una fecha válida"),
  body("items.*.brandId").optional({ values: "falsy" }).isMongoId().withMessage("Marca inválida"),
  validate
];

// Ingreso informal: con tipo y descripción obligatorios
const informalEntry = [
  mongoId('productId', 'Producto'),
  mongoId('branchId', 'Sucursal'),
  positiveInt('quantity', 'La cantidad'),
  body('entryType').isIn(INFORMAL_ENTRY_TYPES).withMessage(`Tipo de ingreso inválido. Usar uno de: ${INFORMAL_ENTRY_TYPES.join(', ')}`),
  requiredText('description', 'La descripción', 500),
  validate
];

// Egreso de stock: con tipo de egreso
const stockExit = [
  mongoId('productId', 'Producto'),
  mongoId('branchId', 'Sucursal'),
  positiveInt('quantity', 'La cantidad'),
  body('exitType').isIn(EXIT_TYPES).withMessage(`Tipo de egreso inválido. Usar uno de: ${EXIT_TYPES.join(', ')}`),
  optionalText('description', 'El motivo', 500),
  validate
];

// Crear pedido: al menos un producto y cantidades enteras mayores a 0
const createOrder = [
  body('items').isArray({ min: 1 }).withMessage('El carrito está vacío'),
  body('items.*.productId').isMongoId().withMessage('Producto inválido en el pedido'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Las cantidades deben ser números enteros mayores a 0').toInt(),
  optionalMongoId('fromBranchId', 'Sucursal de origen'),
  optionalMongoId('toBranchId', 'Sucursal de destino'),
  optionalText('notes', 'Las notas', 500),
  validate
];

// Aprobar pedido: solo el id
const approveOrder = [
  idParam('orderId'),
  validate
];

// Eliminar pedido: solo el id
const deleteOrder = [
  idParam('orderId'),
  validate
];

// Editar pedido
const updateOrder = [
  idParam('orderId'),
  body('items').isArray({ min: 1 }).withMessage('El pedido tiene que tener al menos un producto. Para anularlo, cancelalo.'),
  body('items.*.productId').isMongoId().withMessage('Producto inválido en el pedido'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Las cantidades deben ser números enteros mayores a 0').toInt(),
  optionalText('notes', 'Las notas', 500),
  validate
];

// Cambio de estado: tiene que ser un estado permitido
const orderStatus = [
  idParam('orderId'),
  body('status').isIn(ORDER_STATUSES).withMessage('Estado inválido'),
  validate
];

// Preparar pedido: los lotes y cantidades de cada producto
const prepareOrder = [
  idParam('orderId'),
  body('items').isArray({ min: 1 }).withMessage('Indicá las variantes a enviar para los artículos del pedido'),
  body('items.*.productId').isMongoId().withMessage('Producto inválido'),
  body('items.*.variants').isArray().withMessage('Variantes inválidas'),
  body('items.*.variants.*.lotId').optional({ values: 'falsy' }).isMongoId().withMessage('Lote inválido'),
  body('items.*.variants.*.quantity').isInt({ min: 0 }).withMessage('La cantidad de cada variante debe ser un número entero mayor o igual a 0').toInt(),
  validate
];

// Stock mínimo por sucursal
const branchMinStock = [
  mongoId('branchId', 'Sucursal'),
  mongoId('productId', 'Producto'),
  body('branchMinStock').optional({ values: 'null' }).isInt({ min: 0 }).withMessage('El mínimo debe ser un entero mayor o igual a 0'),
  validate
];

// Crear proveedor: el CUIT tiene 11 dígitos
const supplier = [
  requiredText('name', 'La razón social', 120),
  body('cuit').optional({ values: 'falsy' }).matches(/^\d{2}-?\d{8}-?\d$/).withMessage('El CUIT debe tener 11 dígitos (ej: 30-12345678-9)'),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('El correo electrónico no es válido'),
  optionalText('contactName', 'El contacto', 100),
  optionalText('phone', 'El teléfono', 50),
  optionalText('address', 'La dirección', 200),
  optionalText('notes', 'Las notas', 500),
  body('productIds').optional().isArray().withMessage('Productos inválidos'),
  body('productIds.*').isMongoId().withMessage('Producto inválido'),
  validate
];

// Editar proveedor: el id más las mismas reglas
const supplierUpdate = [idParam(), ...supplier];

// Crear orden de compra
const purchaseOrder = [
  mongoId('supplierId', 'Proveedor'),
  mongoId('branchId', 'Sucursal'),
  body('items').isArray({ min: 1 }).withMessage('Agregá al menos un producto a la orden de compra'),
  body('items.*.productId').isMongoId().withMessage('Producto inválido'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Las cantidades deben ser enteros mayores a 0'),
  optionalText('notes', 'Las notas', 500),
  validate
];

// Recibir orden de compra con los lotes
const receivePurchaseOrder = [
  idParam(),
  body('lots').optional().isArray().withMessage('Lotes inválidos'),
  body('lots.*.productId').isMongoId().withMessage('Producto inválido'),
  body('lots.*.lotNumber').optional({ values: 'falsy' }).isString().trim(),
  body('lots.*.expirationDate').optional({ values: 'falsy' }).isISO8601().withMessage('Indicá una fecha de vencimiento válida'),
  validate
];

// Abrir conteo
const createCount = [
  mongoId('branchId', 'Sucursal'),
  optionalText('notes', 'Las notas', 500),
  validate
];

// Guardar cantidades contadas (no pueden ser negativas)
const updateCount = [
  idParam(),
  body('items').isArray().withMessage('Ítems inválidos'),
  body('items.*.productId').isMongoId().withMessage('Producto inválido'),
  body('items.*.countedQty').optional({ values: 'null' }).isInt({ min: 0 }).withMessage('Las cantidades contadas deben ser enteros mayores o iguales a 0'),
  validate
];

// Filtros de los listados que vienen en la URL: página, límite, sucursal, producto y fechas
const listQuery = [
  query('page').optional().isInt({ min: 1 }).withMessage('Página inválida'),
  query('limit').optional().isInt({ min: 0 }).withMessage('Límite inválido'),
  query('branchId').optional({ values: 'falsy' }).isMongoId().withMessage('Sucursal inválida'),
  query('productId').optional({ values: 'falsy' }).isMongoId().withMessage('Producto inválido'),
  query('from').optional({ values: 'falsy' }).isISO8601().withMessage('Fecha desde inválida'),
  query('to').optional({ values: 'falsy' }).isISO8601().withMessage('Fecha hasta inválida'),
  validate
];

// Configuración del negocio
const settings = [
  body('businessName').optional().isString().trim().notEmpty().withMessage('El nombre del negocio no puede quedar vacío').isLength({ max: 80 }),
  body('singleBranchMode').optional().isBoolean().withMessage('Modo de trabajo inválido').toBoolean(),
  optionalMongoId('mainBranchId', 'Local principal'),
  validate
];

// Solo revisa el id de la URL
const onlyId = [idParam(), validate];

// Exporta las reglas para usarlas en las rutas (v.login, v.createOrder, etc.)
module.exports = {
  login,
  createUser,
  updateUser,
  branch,
  branchUpdate,
  space,
  spaceUpdate,
  stockAdjust,
  provisionCreate,
  provisionUpdate,
  category,
  categoryUpdate,
  brand,
  brandUpdate,
  createProduct,
  updateProduct,
  stockEntry,
  informalEntry,
  stockExit,
  createOrder,
  approveOrder,
  deleteOrder,
  updateOrder,
  orderStatus,
  prepareOrder,
  branchMinStock,
  supplier,
  supplierUpdate,
  purchaseOrder,
  receivePurchaseOrder,
  createCount,
  updateCount,
  listQuery,
  settings,
  onlyId
};

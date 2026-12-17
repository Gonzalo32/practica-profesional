const { Supplier, Product, ActivityLog, PurchaseOrder, PhysicalSpace, nextSequence } = require('../models');
const stock = require('../services/stockService');
const { toId, formatPurchaseOrderCode } = require('../utils/format');

// Arma el proveedor para mandarlo a la pantalla, con sus productos
const formatSupplier = (s) => ({
  id: s._id.toString(),
  name: s.name,
  cuit: s.cuit,
  contactName: s.contactName,
  email: s.email,
  phone: s.phone,
  address: s.address,
  notes: s.notes,
  isActive: s.isActive,
  productIds: (s.productIds || []).map(toId),
  Products: (s.productIds || []).filter(p => p && typeof p === 'object' && p.name).map(p => ({ id: p._id.toString(), name: p.name })),
  createdAt: s.createdAt
});

// Lista los proveedores activos (all=true trae también los dados de baja)
const getSuppliers = async (req, res) => {
  try {
    // Por defecto solo los activos
    const filter = req.query.all === 'true' ? {} : { isActive: true };
    // El Proveedor solo se ve a sí mismo
    if (req.user.role === 'Proveedor') {
      if (!req.user.supplierId) return res.json([]);
      filter._id = req.user.supplierId;
    }
    const suppliers = await Supplier.find(filter).populate('productIds', 'name').sort({ name: 1 }).lean();
    res.json(suppliers.map(formatSupplier));
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo proveedores', error: error.message });
  }
};

// Toma del pedido solo los datos permitidos del proveedor
const pickSupplierFields = (body) => {
  const data = {};
  // Los campos que llegan vacíos se guardan como null
  ['name', 'cuit', 'contactName', 'email', 'phone', 'address', 'notes'].forEach(field => {
    if (body[field] !== undefined) data[field] = body[field] === '' ? null : body[field];
  });
  if (body.productIds !== undefined) data.productIds = body.productIds;
  return data;
};

// Arma el mensaje cuando el proveedor ya existe (mismo CUIT o misma razón social)
const duplicateSupplierMessage = (error) => (
  Object.keys(error.keyPattern || {})[0] === 'cuit'
    ? 'Ya existe un proveedor con ese CUIT.'
    : 'Ya existe un proveedor con esa razón social.'
);

// Crea un proveedor
const createSupplier = async (req, res) => {
  try {
    const supplier = await Supplier.create(pickSupplierFields(req.body));
    await ActivityLog.create({
      userId: req.user.id,
      action: 'CREATE_SUPPLIER',
      details: `Registró el proveedor "${supplier.name}"`
    });
    res.status(201).json(formatSupplier(supplier));
  } catch (error) {
    // Razón social o CUIT repetidos
    if (error.code === 11000) return res.status(400).json({ message: duplicateSupplierMessage(error) });
    res.status(500).json({ message: 'Error creando proveedor', error: error.message });
  }
};

// Edita un proveedor
const updateSupplier = async (req, res) => {
  try {
    const supplier = await Supplier.findByIdAndUpdate(req.params.id, pickSupplierFields(req.body), { returnDocument: 'after', runValidators: true });
    if (!supplier) return res.status(404).json({ message: 'Proveedor no encontrado' });
    await ActivityLog.create({
      userId: req.user.id,
      action: 'UPDATE_SUPPLIER',
      details: `Actualizó el proveedor "${supplier.name}"`
    });
    res.json(formatSupplier(supplier));
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ message: duplicateSupplierMessage(error) });
    res.status(500).json({ message: 'Error actualizando proveedor', error: error.message });
  }
};

// Da de baja un proveedor sin borrarlo
const deactivateSupplier = async (req, res) => {
  try {
    // No se borra: se marca como inactivo
    const supplier = await Supplier.findByIdAndUpdate(req.params.id, { isActive: false }, { returnDocument: 'after' });
    if (!supplier) return res.status(404).json({ message: 'Proveedor no encontrado' });
    await ActivityLog.create({
      userId: req.user.id,
      action: 'DEACTIVATE_SUPPLIER',
      details: `Dio de baja al proveedor "${supplier.name}"`
    });
    res.json({ message: 'Proveedor dado de baja' });
  } catch (error) {
    res.status(500).json({ message: 'Error dando de baja el proveedor', error: error.message });
  }
};

// Arma la orden de compra para mandarla a la pantalla
const formatPurchaseOrder = (po) => ({
  id: po._id.toString(),
  number: po.number,
  code: formatPurchaseOrderCode(po),
  status: po.status,
  notes: po.notes,
  supplierId: toId(po.supplierId),
  supplierName: po.supplierId?.name || null,
  branchId: toId(po.branchId),
  branchName: po.branchId?.name || null,
  createdBy: po.createdBy && typeof po.createdBy === 'object'
    ? { firstName: po.createdBy.firstName, lastName: po.createdBy.lastName, username: po.createdBy.username }
    : null,
  receivedAt: po.receivedAt,
  createdAt: po.createdAt,
  items: (po.items || []).map(i => ({
    productId: toId(i.productId),
    productName: i.productId?.name || null,
    perishable: i.productId?.perishable !== false,
    quantity: i.quantity
  }))
});

// Trae los datos relacionados de la orden: proveedor, sucursal, productos y quién la creó
const populatePurchaseOrder = (query) => query
  .populate('supplierId', 'name')
  .populate('branchId', 'name')
  .populate('items.productId', 'name perishable')
  .populate('createdBy', 'firstName lastName username');

// Lista las órdenes de compra, de la más nueva a la más vieja
const getPurchaseOrders = async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.supplierId) filter.supplierId = req.query.supplierId;
    // El Proveedor ve solo sus órdenes
    if (req.user.role === 'Proveedor') {
      if (!req.user.supplierId) return res.json([]);
      filter.supplierId = req.user.supplierId;
    }
    const orders = await populatePurchaseOrder(PurchaseOrder.find(filter).sort({ createdAt: -1 })).lean();
    res.json(orders.map(formatPurchaseOrder));
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo órdenes de compra', error: error.message });
  }
};

// Crea una orden de compra controlando que el proveedor, la sucursal y los productos existan
const createPurchaseOrder = async (req, res) => {
  try {
    const { supplierId, branchId, notes, items } = req.body;
    // El proveedor tiene que estar activo y los productos existir
    const [supplier, branch, productCount] = await Promise.all([
      Supplier.findOne({ _id: supplierId, isActive: true }),
      PhysicalSpace.findById(branchId),
      Product.countDocuments({ _id: { $in: items.map(i => i.productId) } })
    ]);
    if (!supplier) return res.status(404).json({ message: 'Proveedor no encontrado o dado de baja' });
    if (!branch) return res.status(404).json({ message: 'Sucursal no encontrada' });
    if (productCount !== new Set(items.map(i => String(i.productId))).size) {
      return res.status(400).json({ message: 'Uno o más productos no existen' });
    }

    // Crea la orden con el próximo número (OC-0001)
    const po = await PurchaseOrder.create({
      number: await nextSequence('purchaseOrder'),
      supplierId,
      branchId,
      notes: notes || null,
      items: items.map(i => ({
        productId: i.productId,
        quantity: parseInt(i.quantity, 10)
      })),
      createdBy: req.user.id
    });

    await ActivityLog.create({
      userId: req.user.id,
      action: 'CREATE_PURCHASE_ORDER',
      details: `Generó la orden de compra ${formatPurchaseOrderCode(po)} al proveedor "${supplier.name}" para "${branch.name}"`
    });

    const populated = await populatePurchaseOrder(PurchaseOrder.findById(po._id)).lean();
    res.status(201).json(formatPurchaseOrder(populated));
  } catch (error) {
    res.status(500).json({ message: 'Error creando la orden de compra', error: error.message });
  }
};

// Recibe la orden de compra: crea los lotes y suma el stock en la sucursal
const receivePurchaseOrder = async (req, res) => {
  try {
    const lots = req.body.lots || [];
    // Busca el lote que indicaron para cada producto
    const lotFor = (productId) => {
      const lot = lots.find(l => String(l.productId) === String(productId));
      return lot && lot.lotNumber ? { ...lot, expirationDate: lot.expirationDate || null } : null;
    };

    const pending = await PurchaseOrder.findById(req.params.id).populate('items.productId', 'name perishable');
    if (!pending) return res.status(404).json({ message: 'Orden de compra no encontrada' });
    // Solo se reciben órdenes pendientes
    if (pending.status !== 'PENDIENTE') return res.status(400).json({ message: `La orden ya está ${pending.status.toLowerCase()}` });

    // Si el producto vence, el lote y la fecha son obligatorios
    for (const item of pending.items) {
      const lot = lotFor(item.productId?._id);
      if (item.productId?.perishable !== false && !(lot && lot.lotNumber && lot.expirationDate)) {
        return res.status(400).json({ message: `"${item.productId?.name || 'Producto'}" tiene vencimiento: indicá el lote y la fecha de vencimiento.` });
      }
    }

    const po = await PurchaseOrder.findOneAndUpdate(
      // La marca RECIBIDA solo si sigue pendiente
      { _id: req.params.id, status: 'PENDIENTE' },
      { $set: { status: 'RECIBIDA', receivedBy: req.user.id, receivedAt: new Date() } },
      { returnDocument: 'after' }
    ).populate('supplierId', 'name').populate('branchId', 'name');
    if (!po) return res.status(409).json({ message: 'La orden fue modificada por otro usuario' });

    const code = formatPurchaseOrderCode(po);
    // Por cada producto: crea el lote, suma el stock y registra el movimiento
    for (const item of po.items) {
      const lot = lotFor(item.productId);
      if (lot) {
        await stock.createLot({
          productId: item.productId,
          branchId: po.branchId._id,
          lotNumber: lot.lotNumber,
          expirationDate: lot.expirationDate,
          quantity: item.quantity,
          supplierId: po.supplierId._id,
          registeredBy: req.user.id
        });
      }
      await stock.increaseStock(po.branchId._id, item.productId, item.quantity);
      await stock.recordMovement({
        type: 'INGRESO',
        subtype: 'ORDEN_COMPRA',
        branchId: po.branchId._id,
        productId: item.productId,
        quantity: item.quantity,
        lotNumber: lot ? lot.lotNumber : null,
        expirationDate: lot ? lot.expirationDate : null,
        supplierId: po.supplierId._id,
        purchaseOrderId: po._id,
        reason: `Recepción de ${code}`,
        userId: req.user.id
      });
    }

    await ActivityLog.create({
      userId: req.user.id,
      action: 'RECEIVE_PURCHASE_ORDER',
      details: `Recibió la orden de compra ${code} del proveedor "${po.supplierId.name}" en "${po.branchId.name}"`
    });

    res.json({ message: `Orden ${code} recibida e ingresada al stock` });
  } catch (error) {
    res.status(500).json({ message: 'Error recibiendo la orden de compra', error: error.message });
  }
};

// Cancela una orden de compra pendiente
const cancelPurchaseOrder = async (req, res) => {
  try {
    const po = await PurchaseOrder.findOneAndUpdate(
      // Solo se cancela si sigue pendiente
      { _id: req.params.id, status: 'PENDIENTE' },
      { $set: { status: 'CANCELADA' } },
      { returnDocument: 'after' }
    );
    if (!po) return res.status(400).json({ message: 'Solo se pueden cancelar órdenes pendientes' });
    await ActivityLog.create({
      userId: req.user.id,
      action: 'CANCEL_PURCHASE_ORDER',
      details: `Canceló la orden de compra ${formatPurchaseOrderCode(po)}`
    });
    res.json({ message: 'Orden de compra cancelada' });
  } catch (error) {
    res.status(500).json({ message: 'Error cancelando la orden de compra', error: error.message });
  }
};

// Exporta las funciones para usarlas en las rutas
module.exports = {
  getSuppliers,
  createSupplier,
  updateSupplier,
  deactivateSupplier,
  getPurchaseOrders,
  createPurchaseOrder,
  receivePurchaseOrder,
  cancelPurchaseOrder
};

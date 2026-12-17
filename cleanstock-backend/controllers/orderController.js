const { Order, OrderItem, Product, ActivityLog, PhysicalSpace, BranchStock, StockEntry, Counter, nextSequence } = require('../models');
const stock = require('../services/stockService');
const { toId, formatOrderCode, parsePagination } = require('../utils/format');
const { effectiveBranchId } = require('../services/settingsService');

// Junta en un solo renglón los productos repetidos del pedido
const mergeItems = (items) => {
  const merged = new Map();
  for (const item of items) {
    const key = String(item.productId);
    merged.set(key, (merged.get(key) || 0) + parseInt(item.quantity, 10));
  }
  return [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity }));
};

// Si un renglón pasa esta cantidad, el pedido va a Revisión
const VALIDATION_THRESHOLD = 50;

// Crea el pedido y reserva el stock en origen; si algo falla, devuelve las reservas
const createOrder = async (req, res) => {
  // Guarda lo que se va reservando, para devolverlo si algo falla
  const reserved = [];
  try {
    const { fromBranchId, toBranchId, notes } = req.body;
    const items = mergeItems(req.body.items);

    // Origen y destino no pueden ser la misma sucursal
    if (fromBranchId && toBranchId && String(fromBranchId) === String(toBranchId)) {
      return res.status(400).json({ message: 'La sucursal de origen y la de destino no pueden ser la misma.' });
    }

    // Busca los productos y las dos sucursales al mismo tiempo
    const [products, fromBranch, toBranch] = await Promise.all([
      Product.find({ _id: { $in: items.map(i => i.productId) } }).lean(),
      fromBranchId ? PhysicalSpace.findById(fromBranchId).lean() : null,
      toBranchId ? PhysicalSpace.findById(toBranchId).lean() : null
    ]);
    // Si falta algún producto, alguno no existe
    if (products.length !== items.length) {
      return res.status(400).json({ message: 'Uno o más productos del pedido no existen.' });
    }
    const productById = (id) => products.find(p => String(p._id) === String(id));
    const productName = (id) => productById(id)?.name || 'Producto';

    // Va a Revisión si un renglón pasa de 50 o si algún producto requiere aprobación
    const requiresValidation = items.some(item => item.quantity > VALIDATION_THRESHOLD || !!productById(item.productId)?.requiresApproval);

    // Reserva el stock de cada producto en la sucursal de origen
    if (fromBranchId) {
      for (const item of items) {
        const ok = await stock.reserveStock(fromBranchId, item.productId, item.quantity);
        // No alcanzó el disponible: busca cuánto había para armar el mensaje y corta
        if (!ok) {
          const record = await BranchStock.findOne({ branchId: fromBranchId, productId: item.productId }).lean();
          const total = record ? record.quantity : 0;
          const reservedQty = record ? (record.reservedQuantity || 0) : 0;
          const err = new Error(`Stock disponible insuficiente para "${productName(item.productId)}". Disponible: ${Math.max(0, total - reservedQty)} (Total: ${total}, Reservado: ${reservedQty}), Solicitado: ${item.quantity}`);
          err.status = 400;
          throw err;
        }
        reserved.push(item);
      }
    }

    // Datos del pedido nuevo
    const orderPayload = {
      solicitanteId: req.user.id,
      status: requiresValidation ? 'PENDIENTE_VALIDACION' : 'PENDIENTE',
      requiresValidation,
      fromBranchId: fromBranchId || null,
      toBranchId: toBranchId || null,
      notes: notes || null
    };

    // Pide el próximo número de pedido
    let number = await nextSequence('order');
    let order;
    try {
      order = await Order.create({ ...orderPayload, number });
    } catch (err) {
      // Si el número ya estaba usado, sincroniza el contador con el último pedido y vuelve a intentar
      if (err && err.code === 11000) {
        const lastOrder = await Order.findOne({ number: { $type: 'number' } }).sort({ number: -1 }).select('number').lean();
        const syncedSeq = (lastOrder?.number || 0) + 1;
        await Counter.findOneAndUpdate({ _id: 'order' }, { $max: { seq: syncedSeq } }, { upsert: true });
        number = syncedSeq;
        order = await Order.create({ ...orderPayload, number });
      } else {
        throw err;
      }
    }

    const branchInfo = fromBranch && toBranch
      ? ` (${fromBranch.name} → ${toBranch.name})`
      : fromBranch ? ` (${fromBranch.name})` : toBranch ? ` (${toBranch.name})` : '';

    // Guarda los renglones del pedido y lo registra en la auditoría
    await Promise.all([
      OrderItem.insertMany(items.map(item => ({
        orderId: order._id,
        productId: item.productId,
        quantity: item.quantity
      }))),
      ActivityLog.create({
        userId: req.user.id,
        action: 'CREATE_ORDER',
        details: `Generó el pedido ${formatOrderCode(order)}. Estado: ${order.status}${branchInfo}`,
        orderId: order._id
      })
    ]);

    res.status(201).json({
      message: 'Orden generada',
      order: { ...order.toObject(), id: order._id.toString(), code: formatOrderCode(order) }
    });
  } catch (error) {
    // Algo falló: devuelve todo lo que se había reservado
    for (const item of reserved) {
      await stock.releaseReservation(req.body.fromBranchId, item.productId, item.quantity).catch(() => {});
    }
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'Error creando la orden',
      ...(error.status ? {} : { error: error.message })
    });
  }
};

// Arma el pedido para mandarlo a la pantalla, con sucursales, solicitante y productos
const formatOrder = (o, items) => {
  // Si vienen con populate, arma los datos de las sucursales y del solicitante
  const fromObj = o.fromBranchId && typeof o.fromBranchId === 'object' ? { id: o.fromBranchId._id.toString(), name: o.fromBranchId.name, type: o.fromBranchId.type } : null;
  const toObj = o.toBranchId && typeof o.toBranchId === 'object' ? { id: o.toBranchId._id.toString(), name: o.toBranchId.name, type: o.toBranchId.type } : null;
  const solObj = o.solicitanteId && typeof o.solicitanteId === 'object' ? {
    id: toId(o.solicitanteId),
    username: o.solicitanteId.username,
    firstName: o.solicitanteId.firstName,
    lastName: o.solicitanteId.lastName,
    email: o.solicitanteId.email
  } : null;

  return {
    id: o._id.toString(),
    _id: o._id.toString(),
    number: o.number || null,
    code: formatOrderCode(o),
    status: o.status,
    requiresValidation: o.requiresValidation,
    solicitanteId: toId(o.solicitanteId),
    fromBranchId: toId(o.fromBranchId),
    toBranchId: toId(o.toBranchId),
    notes: o.notes,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    Solicitante: solObj,
    FromBranch: fromObj,
    ToBranch: toObj,
    SucursalOrigen: fromObj,
    SucursalDestino: toObj,
    OrderItems: items.map(it => ({
      id: it._id.toString(),
      _id: it._id.toString(),
      orderId: it.orderId.toString(),
      productId: toId(it.productId),
      quantity: it.quantity,
      dispatchedQuantity: it.dispatchedQuantity ?? null,
      preparedVariants: (it.preparedVariants || []).map(v => ({
        lotId: v.lotId ? v.lotId.toString() : null,
        lotNumber: v.lotNumber || null,
        expirationDate: v.expirationDate || null,
        brandId: v.brandId ? v.brandId.toString() : null,
        supplierId: v.supplierId ? v.supplierId.toString() : null,
        quantity: v.quantity
      })),
      Product: it.productId && typeof it.productId === 'object' ? { id: it.productId._id.toString(), name: it.productId.name } : null
    }))
  };
};

// Lista los pedidos según el rol: el Solicitante los suyos, el Responsable los de su sucursal
const getOrders = async (req, res) => {
  try {
    const query = {};
    const andConditions = [];

    // El Solicitante ve solo sus pedidos
    if (req.user.role === 'Solicitante') {
      query.solicitanteId = req.user.id;
    // El Responsable ve los que salen o llegan a su sucursal y los que hizo él
    } else if (req.user.role === 'Usuario Responsable') {
      const ownBranch = await effectiveBranchId(req.user);
      if (ownBranch) {
        andConditions.push({
          $or: [
            { fromBranchId: ownBranch },
            { toBranchId: ownBranch },
            { solicitanteId: req.user.id }
          ]
        });
      } else {
        query.solicitanteId = req.user.id;
      }
    }

    // Filtro por estado (pueden venir varios separados por coma)
    if (req.query.status) {
      const statuses = String(req.query.status).split(',').map(s => s.trim()).filter(Boolean);
      query.status = statuses.length > 1 ? { $in: statuses } : statuses[0];
    }

    // Filtro por sucursal, de origen o de destino
    if (req.query.branchId) {
      andConditions.push({
        $or: [
          { fromBranchId: req.query.branchId },
          { toBranchId: req.query.branchId }
        ]
      });
    }
    if (req.query.toBranchId) {
      query.toBranchId = req.query.toBranchId;
    }
    // Junta las condiciones en la consulta
    if (andConditions.length === 1) {
      Object.assign(query, andConditions[0]);
    } else if (andConditions.length > 1) {
      query.$and = andConditions;
    }

    // Si piden página, devuelve el listado en páginas de 20
    const paginated = req.query.page !== undefined;
    const { page, limit, skip } = parsePagination(req.query, 20);

    let cursor = Order.find(query)
      .populate('solicitanteId', 'username firstName lastName email')
      .populate('fromBranchId', 'name type')
      .populate('toBranchId', 'name type')
      .sort({ createdAt: -1 });
    if (paginated) cursor = cursor.skip(skip).limit(limit);

    const [rawOrders, total] = await Promise.all([
      cursor.lean(),
      paginated ? Order.countDocuments(query) : null
    ]);

    // Trae los renglones de todos los pedidos de una sola vez y los agrupa por pedido
    const allItems = await OrderItem.find({ orderId: { $in: rawOrders.map(o => o._id) } })
      .populate('productId', 'name')
      .lean();
    const itemsByOrder = new Map();
    for (const item of allItems) {
      const key = item.orderId.toString();
      if (!itemsByOrder.has(key)) itemsByOrder.set(key, []);
      itemsByOrder.get(key).push(item);
    }

    const formatted = rawOrders.map(o => formatOrder(o, itemsByOrder.get(o._id.toString()) || []));

    if (paginated) {
      return res.json({ items: formatted, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
    }
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo pedidos', error: error.message });
  }
};

// Puede aprobar el Administrador o el Responsable de la sucursal de origen
const canReviewOrder = (order, user) => user.role === 'Administrador' || (
  user.role === 'Usuario Responsable'
  && !!user.branchId
  && String(order.fromBranchId) === String(user.branchId)
);

// Aprueba un pedido en Revisión y lo pasa a Pendiente
const approveOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const current = await Order.findById(orderId).lean();
    if (!current) return res.status(404).json({ message: 'Orden no encontrada' });
    // Solo el Administrador o el Responsable de la sucursal de origen
    if (!canReviewOrder(current, req.user)) {
      return res.status(403).json({ message: 'Solo el administrador o el responsable de la sucursal de origen pueden aprobar este pedido.' });
    }

    const order = await Order.findOneAndUpdate(
      // Solo cambia si sigue en Revisión: si dos aprueban a la vez, uno solo lo logra
      { _id: orderId, status: 'PENDIENTE_VALIDACION' },
      { $set: { status: 'PENDIENTE', validatorId: req.user.id } },
      { returnDocument: 'after' }
    );
    // No se cambió: o no existe o no estaba en Revisión
    if (!order) {
      const exists = await Order.exists({ _id: orderId });
      return exists
        ? res.status(400).json({ message: 'La orden no requiere validación' })
        : res.status(404).json({ message: 'Orden no encontrada' });
    }

    await ActivityLog.create({
      userId: req.user.id,
      action: 'APPROVE_ORDER',
      details: `${req.user.role === 'Administrador' ? 'Administrador' : 'Responsable de la sucursal de origen'} aprobó el pedido ${formatOrderCode(order)}`,
      orderId: order._id
    });

    res.json({ message: 'Orden aprobada y enviada al Despachante', order: { ...order.toObject(), id: order._id.toString() } });
  } catch (error) {
    res.status(500).json({ message: 'Error aprobando la orden', error: error.message });
  }
};

// Decide si ese usuario puede pasar el pedido a ese estado, según su rol y el estado actual
const canTransition = (order, status, user) => {
  const current = order.status;
  const role = user.role;
  // Empezar a preparar: desde Pendiente, Despachante o Administrador
  if (status === 'EN_PREPARACION') {
    return current === 'PENDIENTE' && ['Despachante', 'Administrador'].includes(role);
  }
  // Despachar: desde Pendiente o En preparación, Despachante o Administrador
  if (status === 'DESPACHADO') {
    return ['PENDIENTE', 'EN_PREPARACION'].includes(current) && ['Despachante', 'Administrador'].includes(role);
  }
  // Confirmar la entrega: solo si está Despachado, el Administrador, quien lo pidió o el Responsable de destino
  if (status === 'ENTREGADO') {
    if (current !== 'DESPACHADO') return false;
    if (role === 'Administrador') return true;
    if (role === 'Solicitante') return String(order.solicitanteId) === String(user.id);
    if (role === 'Usuario Responsable') {
      return String(order.solicitanteId) === String(user.id) || (!!user.branchId && String(order.toBranchId) === String(user.branchId));
    }
    return false;
  }
  // Rechazar: el Administrador hasta En preparación; el Responsable solo en Revisión y si es de su sucursal
  if (status === 'RECHAZADO') {
    if (role === 'Administrador') return ['PENDIENTE_VALIDACION', 'PENDIENTE', 'EN_PREPARACION'].includes(current);
    return current === 'PENDIENTE_VALIDACION' && canReviewOrder(order, user);
  }
  // Cancelar: los mismos que pueden editar
  if (status === 'CANCELADO') {
    return canEditOrder(order, user);
  }
  return false;
};

// Estados en los que el pedido todavía se puede editar o cancelar
const EDITABLE_STATUSES = ['PENDIENTE_VALIDACION', 'PENDIENTE'];
// Puede editar quien hizo el pedido, un Responsable o el Administrador, mientras está en Revisión o Pendiente
const canEditOrder = (order, user) => EDITABLE_STATUSES.includes(order.status) && (
  user.role === 'Administrador'
  || user.role === 'Usuario Responsable'
  || String(order.solicitanteId) === String(user.id)
);

// Edita los productos del pedido y ajusta las reservas; si algo falla, deshace lo hecho
const updateOrder = async (req, res) => {
  // Guarda las reservas nuevas, para devolverlas si algo falla
  const applied = [];
  try {
    const { orderId } = req.params;
    const current = await Order.findById(orderId).lean();
    if (!current) return res.status(404).json({ message: 'Orden no encontrada' });
    // Si no se puede editar, explica por qué
    if (!canEditOrder(current, req.user)) {
      return res.status(400).json({ message: EDITABLE_STATUSES.includes(current.status)
        ? 'Solo quien hizo el pedido o el administrador pueden modificarlo.'
        : 'El pedido ya se empezó a preparar: no se puede modificar.' });
    }

    const items = mergeItems(req.body.items);
    const products = await Product.find({ _id: { $in: items.map(i => i.productId) } }).lean();
    if (products.length !== items.length) {
      return res.status(400).json({ message: 'Uno o más productos del pedido no existen.' });
    }
    const productById = (id) => products.find(p => String(p._id) === String(id));
    const productName = (id) => productById(id)?.name || 'Producto';

    // Compara las cantidades viejas con las nuevas para saber cuánto cambió cada producto
    const before = await OrderItem.find({ orderId }).lean();
    const oldQty = new Map(before.map(i => [String(i.productId), i.quantity]));
    const newQty = new Map(items.map(i => [String(i.productId), i.quantity]));
    const deltas = [...new Set([...oldQty.keys(), ...newQty.keys()])]
      .map(productId => ({ productId, delta: (newQty.get(productId) || 0) - (oldQty.get(productId) || 0) }))
      .filter(d => d.delta !== 0);

    // Reserva lo que se agregó; si no alcanza, corta
    if (current.fromBranchId) {
      for (const d of deltas.filter(x => x.delta > 0)) {
        const ok = await stock.reserveStock(current.fromBranchId, d.productId, d.delta);
        if (!ok) {
          const record = await BranchStock.findOne({ branchId: current.fromBranchId, productId: d.productId }).lean();
          const available = record ? Math.max(0, record.quantity - (record.reservedQuantity || 0)) : 0;
          const err = new Error(`No hay stock suficiente de "${productName(d.productId)}" para sumar ${d.delta} u. Disponible: ${available}.`);
          err.status = 400;
          throw err;
        }
        applied.push(d);
      }
    }

    // Vuelve a decidir si necesita Revisión con las cantidades nuevas
    const requiresValidation = items.some(item => item.quantity > VALIDATION_THRESHOLD || !!productById(item.productId)?.requiresApproval);
    const newStatus = requiresValidation ? 'PENDIENTE_VALIDACION' : 'PENDIENTE';
    const order = await Order.findOneAndUpdate(
      // Solo guarda si el estado no cambió mientras tanto (por ejemplo, si no lo empezaron a preparar)
      { _id: orderId, status: current.status },
      { $set: { status: newStatus, requiresValidation, ...(req.body.notes !== undefined ? { notes: req.body.notes || null } : {}) } },
      { returnDocument: 'after' }
    );
    if (!order) {
      const err = new Error('El pedido cambió mientras se modificaba (puede que ya se esté preparando). Actualizá la pantalla.');
      err.status = 409;
      throw err;
    }

    // Libera la reserva de lo que se sacó
    if (current.fromBranchId) {
      for (const d of deltas.filter(x => x.delta < 0)) {
        await stock.releaseReservation(current.fromBranchId, d.productId, -d.delta);
      }
    }
    // Reemplaza los renglones por los nuevos
    await OrderItem.deleteMany({ orderId });
    await OrderItem.insertMany(items.map(item => ({ orderId, productId: item.productId, quantity: item.quantity })));

    // Arma el texto de los cambios para la auditoría
    const changes = deltas.map(d => {
      const from = oldQty.get(d.productId) || 0;
      const to = newQty.get(d.productId) || 0;
      return from === 0 ? `agregó ${to} u. de "${productName(d.productId)}"`
        : to === 0 ? `quitó "${productName(d.productId) || 'producto'}"`
          : `"${productName(d.productId)}" ${from} → ${to}`;
    });
    if (newStatus !== current.status) {
      changes.push(newStatus === 'PENDIENTE_VALIDACION' ? 'ahora necesita aprobación del administrador' : 'ya no necesita aprobación');
    }
    await ActivityLog.create({
      userId: req.user.id,
      action: 'UPDATE_ORDER',
      details: `Modificó el pedido ${formatOrderCode(order)}: ${changes.join(', ') || 'sin cambios en los productos'}`,
      orderId: order._id
    });

    res.json({ message: 'Pedido modificado', changes, order: { ...order.toObject(), id: order._id.toString(), code: formatOrderCode(order) } });
  } catch (error) {
    // Algo falló: devuelve las reservas nuevas
    const fromBranchId = (await Order.findById(req.params.orderId).select('fromBranchId').lean().catch(() => null))?.fromBranchId;
    for (const d of applied) {
      if (fromBranchId) await stock.releaseReservation(fromBranchId, d.productId, d.delta).catch(() => {});
    }
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'Error modificando el pedido',
      ...(error.status ? {} : { error: error.message })
    });
  }
};

// Prepara el pedido con los lotes elegidos y lo deja Despachado (el stock se descuenta al entregar)
const prepareOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const current = await Order.findById(orderId).lean();
    if (!current) return res.status(404).json({ message: 'Orden no encontrada' });
    // Solo se preparan pedidos Pendientes o En preparación
    if (!['PENDIENTE', 'EN_PREPARACION'].includes(current.status)) {
      return res.status(400).json({ message: 'Solo se pueden preparar pedidos que están en estado Pendiente.' });
    }

    const orderItems = await OrderItem.find({ orderId }).populate('productId', 'name').lean();
    if (!orderItems.length) {
      return res.status(400).json({ message: 'El pedido no tiene artículos.' });
    }

    // Ordena por producto los lotes que eligió el despachante
    const inputByProduct = new Map();
    for (const item of req.body.items || []) {
      inputByProduct.set(String(item.productId), Array.isArray(item.variants) ? item.variants : []);
    }

    // Busca todos los lotes elegidos, solo de la sucursal de origen
    const allLotIds = [];
    for (const variants of inputByProduct.values()) {
      for (const v of variants) {
        if (v.lotId && (parseInt(v.quantity, 10) || 0) > 0) allLotIds.push(String(v.lotId));
      }
    }
    const lotDocs = (allLotIds.length && current.fromBranchId)
      ? await StockEntry.find({ _id: { $in: allLotIds }, branchId: current.fromBranchId }).lean()
      : [];
    const lotsById = new Map(lotDocs.map(l => [l._id.toString(), l]));

    const updates = [];
    let grandTotalDispatched = 0;

    // Revisa cada producto del pedido
    for (const orderItem of orderItems) {
      const prodId = String(orderItem.productId?._id || orderItem.productId);
      const prodName = orderItem.productId?.name || 'Artículo';
      const requestedQty = orderItem.quantity;
      const rawVariants = inputByProduct.get(prodId) || [];

      const preparedVariants = [];
      let totalForProduct = 0;
      const seenLots = new Set();

      for (const v of rawVariants) {
        const qty = parseInt(v.quantity, 10) || 0;
        if (qty <= 0) continue;
        const lotKey = v.lotId ? String(v.lotId) : '__NO_LOT__';
        // No se puede elegir dos veces el mismo lote
        if (seenLots.has(lotKey)) {
          return res.status(400).json({ message: `Hay una variante repetida en "${prodName}".` });
        }
        seenLots.add(lotKey);

        if (v.lotId) {
          const lot = lotsById.get(String(v.lotId));
          // El lote tiene que ser de ese producto y de la sucursal de origen
          if (!lot || String(lot.productId) !== prodId) {
            return res.status(400).json({ message: `El lote indicado para "${prodName}" no pertenece a la sucursal de origen.` });
          }
          // No se puede sacar más de lo que le queda al lote
          if (qty > (lot.remaining || 0)) {
            return res.status(400).json({ message: `El lote ${lot.lotNumber} de "${prodName}" tiene ${lot.remaining || 0} u. disponibles; no se pueden enviar ${qty}.` });
          }
          preparedVariants.push({
            lotId: lot._id,
            lotNumber: lot.lotNumber,
            expirationDate: lot.expirationDate,
            brandId: lot.brandId || null,
            supplierId: lot.supplierId || null,
            quantity: qty
          });
        } else {
          // Sin lote (productos que no vencen)
          preparedVariants.push({
            lotId: null,
            lotNumber: null,
            expirationDate: null,
            brandId: null,
            supplierId: null,
            quantity: qty
          });
        }
        totalForProduct += qty;
      }

      // No se puede enviar más de lo pedido (sí menos)
      if (totalForProduct > requestedQty) {
        return res.status(400).json({
          message: `No se pueden enviar más unidades de "${prodName}" (${totalForProduct}) que las solicitadas (${requestedQty}).`
        });
      }

      grandTotalDispatched += totalForProduct;
      updates.push({
        orderItem,
        prodId,
        prodName,
        requestedQty,
        dispatchedQuantity: totalForProduct,
        preparedVariants
      });
    }

    // Tiene que enviar al menos una unidad
    if (grandTotalDispatched <= 0) {
      return res.status(400).json({ message: 'Seleccioná al menos 1 unidad para enviar en el pedido.' });
    }

    const order = await Order.findOneAndUpdate(
      { _id: orderId, status: current.status },
      // Lo pasa a Despachado solo si nadie lo cambió mientras tanto
      { $set: { status: 'DESPACHADO' } },
      { returnDocument: 'after' }
    );
    if (!order) {
      return res.status(409).json({ message: 'El pedido fue modificado por otro usuario. Actualizá la pantalla.' });
    }

    // Guarda lo enviado y los lotes de cada producto
    for (const u of updates) {
      await OrderItem.updateOne(
        { _id: u.orderItem._id },
        { $set: { dispatchedQuantity: u.dispatchedQuantity, preparedVariants: u.preparedVariants } }
      );
      const unfulfilled = u.requestedQty - u.dispatchedQuantity;
      // Si se envió menos de lo pedido, libera la reserva de lo que no se envió
      if (unfulfilled > 0 && current.fromBranchId) {
        await stock.releaseReservation(current.fromBranchId, u.prodId, unfulfilled);
      }
    }

    const code = formatOrderCode(order);
    const summaryParts = updates.map(u => {
      const varDesc = u.preparedVariants.map(v => `${v.lotNumber ? `Lote ${v.lotNumber}` : 'Sin lote'}: ${v.quantity}`).join(', ');
      return `"${u.prodName}" ${u.dispatchedQuantity}/${u.requestedQty} u.${varDesc ? ` (${varDesc})` : ''}`;
    });

    await ActivityLog.create({
      userId: req.user.id,
      action: 'PREPARE_ORDER',
      details: `Preparó y despachó el pedido ${code}: ${summaryParts.join(' · ')}`,
      orderId: order._id
    });

    res.json({
      message: 'Pedido preparado y despachado',
      order: { ...order.toObject(), id: order._id.toString(), code }
    });
  } catch (error) {
    res.status(500).json({ message: 'Error preparando el pedido', error: error.message });
  }
};

// Cambia el estado: al rechazar o cancelar libera la reserva, al entregar mueve el stock de origen a destino
const updateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    const current = await Order.findById(orderId);
    if (!current) return res.status(404).json({ message: 'Orden no encontrada' });

    // Controla que ese rol pueda hacer ese cambio desde el estado actual
    if (!canTransition(current, status, req.user)) {
      return res.status(400).json({
        message: `Transición de estado inválida de ${current.status} a ${status} para el rol ${req.user.role}`
      });
    }

    const order = await Order.findOneAndUpdate(
      // Cambia el estado solo si nadie lo cambió mientras tanto
      { _id: orderId, status: current.status },
      { $set: { status } },
      { returnDocument: 'after' }
    );
    if (!order) {
      return res.status(409).json({ message: 'El pedido fue modificado por otro usuario. Actualizá la pantalla.' });
    }

    const code = formatOrderCode(order);
    const orderItems = await OrderItem.find({ orderId }).populate('productId', 'name').lean();

    await ActivityLog.create({
      userId: req.user.id,
      action: 'UPDATE_STATUS',
      details: `Usuario ${req.user.username} (${req.user.role}) cambió el estado del pedido ${code} a ${status}`,
      orderId: order._id
    });

    const [fromSpace, toSpace] = await Promise.all([
      order.fromBranchId ? PhysicalSpace.findById(order.fromBranchId) : null,
      order.toBranchId ? PhysicalSpace.findById(order.toBranchId) : null
    ]);
    const fromName = fromSpace ? fromSpace.name : 'Central';
    const toName = toSpace ? toSpace.name : 'General';

    // Rechazado o cancelado: libera la reserva en origen
    if (['RECHAZADO', 'CANCELADO'].includes(status) && order.fromBranchId) {
      for (const item of orderItems) {
        if (!item.productId) continue;
        // Si ya se preparó, libera lo enviado; si no, lo pedido
        const reservedToRelease = item.dispatchedQuantity !== null && item.dispatchedQuantity !== undefined
          ? item.dispatchedQuantity
          : item.quantity;
        if (reservedToRelease > 0) {
          await stock.releaseReservation(order.fromBranchId, item.productId._id, reservedToRelease);
        }
      }
      await ActivityLog.create({
        userId: req.user.id,
        action: 'RESERVATION_RELEASED',
        details: `Reserva liberada por ${status === 'CANCELADO' ? 'cancelación' : 'rechazo'} del pedido ${code} en sucursal "${fromName}"`,
        orderId: order._id
      });
    }

    const discrepancies = [];
    // Entregado: mueve el stock de origen a destino
    if (status === 'ENTREGADO' && (order.fromBranchId || order.toBranchId)) {
      for (const item of orderItems) {
        if (!item.productId) continue;
        const prodId = item.productId._id;
        const productName = item.productId.name;
        const qty = item.dispatchedQuantity !== null && item.dispatchedQuantity !== undefined
          ? item.dispatchedQuantity
          : item.quantity;
        if (qty <= 0) continue;
        let movedLots = [];

        // En origen: descuenta el stock reservado y los lotes elegidos
        if (order.fromBranchId) {
          const { missing } = await stock.consumeReservedStock(order.fromBranchId, prodId, qty);
          movedLots = await stock.consumePreparedVariants(order.fromBranchId, prodId, item.preparedVariants, qty);

          await stock.recordMovement({
            type: 'TRANSFERENCIA_SALIDA',
            branchId: order.fromBranchId,
            productId: prodId,
            quantity: -qty,
            lotNumber: movedLots.map(l => l.lotNumber).filter(Boolean).join(', ') || null,
            orderId: order._id,
            reason: `Entrega del pedido ${code} a "${toName}"`,
            userId: req.user.id
          });

          // Si en origen había menos de lo enviado, lo registra como discrepancia
          if (missing > 0) {
            discrepancies.push({ productName, missing });
            await stock.recordMovement({
              type: 'DISCREPANCIA',
              branchId: order.fromBranchId,
              productId: prodId,
              quantity: missing,
              orderId: order._id,
              reason: `Se despacharon ${qty} unidades pero el sistema registraba ${qty - missing}. Faltante de inventario: ${missing}`,
              userId: req.user.id
            });
            await ActivityLog.create({
              userId: req.user.id,
              action: 'STOCK_DISCREPANCY',
              details: `Discrepancia en sucursal "${fromName}" al entregar el pedido ${code}: faltaban ${missing} unidades de "${productName}" en el sistema`,
              orderId: order._id
            });
          }
        }

        // En destino: suma el stock y crea los mismos lotes
        if (order.toBranchId) {
          await stock.increaseStock(order.toBranchId, prodId, qty);
          for (const lot of movedLots) {
            await stock.createLot({ ...lot, productId: prodId, branchId: order.toBranchId, registeredBy: req.user.id });
          }
          await stock.recordMovement({
            type: 'TRANSFERENCIA_ENTRADA',
            branchId: order.toBranchId,
            productId: prodId,
            quantity: qty,
            lotNumber: movedLots.map(l => l.lotNumber).filter(Boolean).join(', ') || null,
            orderId: order._id,
            reason: `Recepción del pedido ${code} desde "${fromName}"`,
            userId: req.user.id
          });
        }

        await ActivityLog.create({
          userId: req.user.id,
          action: 'STOCK_MOVEMENT',
          details: `Movimiento por entrega del pedido ${code}: -${qty} en sucursal "${fromName}" → +${qty} en sucursal "${toName}" — Producto: "${productName}"`,
          orderId: order._id
        });
      }
    }

    res.json({
      message: 'Estado del pedido actualizado',
      order: { ...order.toObject(), id: order._id.toString(), code },
      discrepancies
    });
  } catch (error) {
    res.status(500).json({ message: 'Error actualizando estado del pedido', error: error.message });
  }
};

// Devuelve el historial de cambios del pedido (el Solicitante solo de los suyos)
const getOrderHistory = async (req, res) => {
  try {
    const { orderId } = req.params;

    // El Solicitante solo puede ver el historial de sus pedidos
    if (req.user.role === 'Solicitante') {
      const own = await Order.exists({ _id: orderId, solicitanteId: req.user.id });
      if (!own) return res.status(403).json({ message: 'Solo podés ver el historial de tus pedidos.' });
    }

    // Trae los registros de auditoría del pedido, del más viejo al más nuevo
    const history = await ActivityLog.find({ orderId })
      .populate('userId', 'username role firstName lastName')
      .sort({ createdAt: 1 })
      .lean();

    const formatted = history.map(h => ({
      id: h._id.toString(),
      _id: h._id.toString(),
      action: h.action,
      details: h.details,
      timestamp: h.timestamp || h.createdAt,
      createdAt: h.createdAt,
      User: h.userId && typeof h.userId === 'object' ? {
        username: h.userId.username,
        firstName: h.userId.firstName,
        lastName: h.userId.lastName,
        role: h.userId.role
      } : null
    }));

    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo historial del pedido', error: error.message });
  }
};

// Elimina el pedido de la base (borrado real) y libera la reserva; solo mientras está en Revisión o Pendiente
const deleteOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const current = await Order.findById(orderId);
    if (!current) return res.status(404).json({ message: 'Orden no encontrada' });

    // Controla que ese usuario pueda eliminarlo (el Responsable, solo los pedidos de su sucursal)
    if (!canDeleteOrder(current, req.user)) {
      return res.status(403).json({ message: 'Solo se pueden eliminar pedidos en Revisión o Pendientes, y el Responsable solo los de su sucursal' });
    }

    // Lo borra solo si el estado no cambió mientras tanto (por ejemplo, si no lo empezaron a preparar)
    const order = await Order.findOneAndDelete({ _id: orderId, status: current.status });
    if (!order) {
      return res.status(409).json({ message: 'El pedido cambió mientras se eliminaba (puede que ya se esté preparando). Actualizá la pantalla.' });
    }

    const code = formatOrderCode(order);
    const orderItems = await OrderItem.find({ orderId }).populate('productId', 'name').lean();

    // Libera lo reservado de cada renglón en la sucursal de origen
    if (order.fromBranchId) {
      for (const item of orderItems) {
        if (!item.productId || item.quantity <= 0) continue;
        await stock.releaseReservation(order.fromBranchId, item.productId._id, item.quantity);
      }
    }
    // Borra los renglones del pedido
    await OrderItem.deleteMany({ orderId });

    // Deja registro en la auditoría, aunque el pedido ya no exista
    const detalle = orderItems.filter(i => i.productId).map(i => `${i.quantity} u. de "${i.productId.name}"`).join(', ');
    await ActivityLog.create({
      userId: req.user.id,
      action: 'DELETE_ORDER',
      details: `Usuario ${req.user.username} (${req.user.role}) eliminó el pedido ${code}${detalle ? `: ${detalle}` : ''}. Se liberó la reserva.`
    });

    res.json({ message: `Pedido ${code} eliminado y reserva liberada` });
  } catch (error) {
    res.status(500).json({ message: 'Error eliminando el pedido', error: error.message });
  }
};

// Puede eliminar: el Administrador, quien hizo el pedido, o el Responsable de la sucursal que lo pidió (destino); solo en Revisión o Pendiente
const canDeleteOrder = (order, user) => {
  if (!EDITABLE_STATUSES.includes(order.status)) return false;
  if (user.role === 'Administrador') return true;
  if (user.role === 'Usuario Responsable') return !!user.branchId && String(order.toBranchId) === String(user.branchId);
  return String(order.solicitanteId) === String(user.id);
};

// Exporta las funciones de pedidos para usarlas en las rutas
module.exports = {
  createOrder,
  getOrders,
  approveOrder,
  updateOrder,
  prepareOrder,
  updateOrderStatus,
  deleteOrder,
  getOrderHistory
};

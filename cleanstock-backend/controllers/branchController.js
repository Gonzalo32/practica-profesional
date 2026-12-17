const { PhysicalSpace, BranchStock, Product, User, ActivityLog, StockEntry, StockMovement } = require('../models');
const stock = require('../services/stockService');
const { toId, parsePagination, startOfDay } = require('../utils/format');
const { getSettings, effectiveBranchId } = require('../services/settingsService');

// Lista todas las sucursales ordenadas por nombre
const getBranches = async (req, res) => {
  try {
    const branches = await PhysicalSpace.find().sort({ name: 1 }).lean();
    const formatted = branches.map(b => ({
      ...b,
      id: b._id.toString()
    }));
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo sucursales', error: error.message });
  }
};

// Crea una sucursal y lo registra en la auditoría
const createBranch = async (req, res) => {
  try {
    const { name, description, address, phone, type } = req.body;

    if (!name) {
      return res.status(400).json({ message: 'El nombre de la sucursal es obligatorio' });
    }

    const branch = await PhysicalSpace.create({
      name,
      description: description || null,
      address: address || null,
      phone: phone || null,
      type: type || 'sucursal'
    });

    await ActivityLog.create({
      userId: req.user.id,
      action: 'CREATE_BRANCH',
      details: `Administrador creó la sucursal "${name}"`
    });

    res.status(201).json(branch);
  } catch (error) {
    // El nombre de la sucursal ya existe
    if (error.code === 11000) {
      return res.status(400).json({ message: 'Ya existe una sucursal con ese nombre.' });
    }
    console.error('Error creando sucursal:', error);
    res.status(500).json({ message: 'Error creando sucursal', error: error.message });
  }
};

// Elimina una sucursal, le saca la sucursal a sus usuarios y borra su stock (no deja borrar el local principal en modo un solo local)
const deleteBranch = async (req, res) => {
  try {
    const { id } = req.params;
    const branch = await PhysicalSpace.findById(id);

    if (!branch) {
      return res.status(404).json({ message: 'Sucursal no encontrada' });
    }

    const settings = await getSettings();
    // No se puede borrar el local principal en modo un solo local
    if (settings.singleBranchMode && String(settings.mainBranchId) === String(id)) {
      return res.status(400).json({ message: 'No se puede eliminar el local principal mientras el negocio trabaja en modo de un solo local.' });
    }

    // Les saca la sucursal a sus usuarios y borra su stock
    await User.updateMany({ physicalSpaceId: id }, { physicalSpaceId: null });

    await BranchStock.deleteMany({ branchId: id });

    const branchName = branch.name;
    await PhysicalSpace.findByIdAndDelete(id);

    await ActivityLog.create({
      userId: req.user.id,
      action: 'DELETE_BRANCH',
      details: `Administrador eliminó la sucursal "${branchName}"`
    });

    res.json({ message: 'Sucursal eliminada exitosamente' });
  } catch (error) {
    res.status(500).json({ message: 'Error eliminando sucursal', error: error.message });
  }
};

// Edita una sucursal controlando que no se repita el nombre
const updateBranch = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, address, type } = req.body;

    const branch = await PhysicalSpace.findById(id);
    if (!branch) {
      return res.status(404).json({ message: 'Sucursal no encontrada' });
    }

    // Si cambia el nombre, controla que no lo tenga otra sucursal
    if (name) {
      const nameExists = await PhysicalSpace.findOne({ name });
      if (nameExists && nameExists._id.toString() !== id) {
        return res.status(400).json({ message: 'Ya existe otra sucursal con ese nombre' });
      }
      branch.name = name;
    }

    if (description !== undefined) branch.description = description;
    if (address !== undefined) branch.address = address;
    if (req.body.phone !== undefined) branch.phone = req.body.phone;
    if (type) branch.type = type;

    await branch.save();

    await ActivityLog.create({
      userId: req.user.id,
      action: 'UPDATE_BRANCH',
      details: `Administrador actualizó la sucursal "${branch.name}"`
    });

    res.json({ message: 'Sucursal actualizada exitosamente', branch });
  } catch (error) {
    res.status(500).json({ message: 'Error actualizando sucursal', error: error.message });
  }
};
// Devuelve los productos con stock en una sucursal y cuánto hay disponible (total menos reservado)
const getAvailableProducts = async (req, res) => {
  try {
    const branch = await PhysicalSpace.findById(req.params.id).lean();
    if (!branch) return res.status(404).json({ message: 'Sucursal no encontrada' });
    // Calcula en la base el disponible de cada producto (total menos reservado)
    const rows = await BranchStock.aggregate([
      { $match: { branchId: branch._id } },
      {
        $project: {
          productId: 1,
          quantity: 1,
          reservedQuantity: { $ifNull: ['$reservedQuantity', 0] },
          available: { $subtract: ['$quantity', { $ifNull: ['$reservedQuantity', 0] }] }
        }
      },
      { $match: { quantity: { $gt: 0 } } }
    ]);
    // Con includeTotal devuelve también el total y lo reservado
    if (req.query.includeTotal === 'true') {
      return res.json(rows.map(r => ({
        productId: r.productId.toString(),
        quantity: r.quantity,
        reservedQuantity: r.reservedQuantity,
        available: Math.max(0, r.available)
      })));
    }
    // Si no, solo los que tienen algo disponible
    res.json(rows.filter(r => r.available > 0).map(r => ({ productId: r.productId.toString(), available: r.available })));
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo los productos disponibles', error: error.message });
  }
};

// Devuelve el stock de una sucursal con los lotes de cada producto
const getBranchStock = async (req, res) => {
  try {
    const { id } = req.params;

    const branch = await PhysicalSpace.findById(id);
    if (!branch) {
      return res.status(404).json({ message: 'Sucursal no encontrada' });
    }

    // Trae el stock y, de cada producto, cuántos lotes tiene y cuándo vence el próximo
    const [stockItems, lotsByProduct] = await Promise.all([
      BranchStock.find({ branchId: id })
        .populate({
          path: 'productId',
          populate: { path: 'categoryId' }
        })
        .lean(),
      StockEntry.aggregate([
        { $match: { branchId: branch._id, remaining: { $gt: 0 } } },
        { $group: { _id: '$productId', nextExpiration: { $min: '$expirationDate' }, lots: { $sum: 1 } } }
      ])
    ]);
    const lotInfo = new Map(lotsByProduct.map(l => [l._id.toString(), l]));

    const enrichedItems = stockItems.map(item => {
      const productObj = item.productId && typeof item.productId === 'object' ? item.productId : null;
      const categoryObj = productObj && productObj.categoryId && typeof productObj.categoryId === 'object' ? productObj.categoryId : null;

      // Mínimo de la sucursal o, si no tiene, el general del producto
      const effectiveMin = item.branchMinStock !== null && item.branchMinStock !== undefined
        ? item.branchMinStock
        : (productObj?.minimumStock || 0);
      const reserved = item.reservedQuantity || 0;
      const available = Math.max(0, item.quantity - reserved);
      const lots = productObj ? lotInfo.get(productObj._id.toString()) : null;

      return {
        id: item._id.toString(),
        _id: item._id.toString(),
        branchId: item.branchId.toString(),
        productId: productObj ? productObj._id.toString() : item.productId,
        quantity: item.quantity,
        reservedQuantity: reserved,
        branchMinStock: item.branchMinStock,
        availableQuantity: available,
        effectiveMinStock: effectiveMin,
        isLow: item.quantity <= effectiveMin && effectiveMin > 0,
        isCritical: item.quantity === 0,
        nextExpiration: lots ? lots.nextExpiration : null,
        lotCount: lots ? lots.lots : 0,
        Producto: productObj ? {
          id: productObj._id.toString(),
          _id: productObj._id.toString(),
          name: productObj.name,
          sku: productObj.sku || null,
          perishable: productObj.perishable !== false,
          description: productObj.description,
          minimumStock: productObj.minimumStock,
          Category: categoryObj ? {
            id: categoryObj._id.toString(),
            name: categoryObj.name
          } : null
        } : null
      };
    });

    res.json({
      branch: {
        id: branch._id.toString(),
        name: branch.name,
        type: branch.type,
        address: branch.address,
        phone: branch.phone
      },
      stockItems: enrichedItems
    });
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo stock de sucursal', error: error.message });
  }
};

// Ajuste manual de stock por lote (suma o resta); si algo falla a mitad de camino, deshace lo hecho
const adjustBranchStock = async (req, res) => {
  try {
    const { id } = req.params;
    const { productId, reason } = req.body;

    // Arma la lista de ajustes (uno o varios lotes) y descarta los que valen 0
    const lines = (Array.isArray(req.body.adjustments)
      ? req.body.adjustments
      : [{ lotId: req.body.lotId, quantity: req.body.quantity }])
      .map(l => ({ lotId: l.lotId ? String(l.lotId) : null, quantity: parseInt(l.quantity, 10) || 0 }))
      .filter(l => l.quantity !== 0);

    if (!lines.length) {
      return res.status(400).json({ message: 'La cantidad del ajuste no puede ser 0' });
    }
    const lotIds = lines.filter(l => l.lotId).map(l => l.lotId);
    // No se puede repetir un lote
    if (new Set(lotIds).size !== lotIds.length) {
      return res.status(400).json({ message: 'Hay un lote repetido en el ajuste' });
    }
    if (lines.filter(l => !l.lotId).length > 1) {
      return res.status(400).json({ message: 'El ajuste sin lote se indica una sola vez' });
    }

    const [branch, product, lotDocs] = await Promise.all([
      PhysicalSpace.findById(id),
      Product.findById(productId),
      lotIds.length ? StockEntry.find({ _id: { $in: lotIds }, branchId: id, productId }).lean() : []
    ]);
    if (!branch) return res.status(404).json({ message: 'Sucursal no encontrada' });
    if (!product) return res.status(404).json({ message: 'Producto no encontrado' });
    // Todos los lotes tienen que ser de ese producto en esta sucursal
    if (lotDocs.length !== lotIds.length) {
      return res.status(404).json({ message: 'El lote no corresponde a ese producto en esta sucursal' });
    }
    const lotsById = new Map(lotDocs.map(l => [l._id.toString(), l]));

    // No se puede restar de un lote más de lo que tiene
    for (const line of lines) {
      const lot = line.lotId && lotsById.get(line.lotId);
      if (lot && line.quantity < 0 && -line.quantity > lot.remaining) {
        return res.status(400).json({ message: `El lote ${lot.lotNumber} tiene ${lot.remaining} u.; no se pueden descontar ${-line.quantity}.` });
      }
    }

    // Suma de todos los ajustes: si es negativa resta stock, si es positiva suma
    const net = lines.reduce((sum, l) => sum + l.quantity, 0);
    let stockRecord;
    if (net < 0) {
      stockRecord = await stock.decreaseAvailableStock(id, productId, -net);
      if (!stockRecord) {
        const current = await BranchStock.findOne({ branchId: id, productId }).lean();
        return res.status(400).json({
          message: `Stock insuficiente. Stock actual: ${current?.quantity || 0}, reservado para pedidos: ${current?.reservedQuantity || 0}, ajuste solicitado: ${net}`
        });
      }
    } else if (net > 0) {
      stockRecord = await stock.increaseStock(id, productId, net);
    } else {
      stockRecord = await BranchStock.findOne({ branchId: id, productId });
    }

    const applied = [];
    // Deshace lo hecho si un lote falla a mitad de camino
    const undo = async () => {
      for (const a of applied) {
        await StockEntry.updateOne({ _id: a.lot._id }, { $inc: { remaining: -a.quantity }, $set: { status: a.lot.status } });
      }
      if (net < 0) await stock.increaseStock(id, productId, -net);
      else if (net > 0) await stock.decreaseAvailableStock(id, productId, net);
    };
    // Ajusta cada lote; si queda en 0 pasa a AGOTADO
    for (const line of lines.filter(l => l.lotId)) {
      const lot = lotsById.get(line.lotId);
      const newRemaining = { $add: ['$remaining', line.quantity] };
      const updated = await StockEntry.findOneAndUpdate(
        { _id: lot._id, remaining: { $gte: Math.max(0, -line.quantity) } },
        [{ $set: {
          remaining: newRemaining,
          status: { $cond: [{ $eq: [newRemaining, 0] }, 'AGOTADO', { $cond: [{ $eq: ['$status', 'AGOTADO'] }, 'DISPONIBLE', '$status'] }] }
        } }],
        { returnDocument: 'after', updatePipeline: true }
      );
      // Otro cambió el lote mientras tanto: deshace todo
      if (!updated) {
        await undo();
        return res.status(409).json({ message: `El lote ${lot.lotNumber} cambió mientras se ajustaba. Volvé a abrir el ajuste e intentá de nuevo.` });
      }
      applied.push({ lot, quantity: line.quantity });
    }

    const general = lines.find(l => !l.lotId);
    let generalLots = [];
    // Si resta sin indicar lote, descuenta de los lotes que vencen primero
    if (general && general.quantity < 0 && !Array.isArray(req.body.adjustments)) {
      generalLots = await stock.consumeLots(id, productId, -general.quantity);
    }

    // Registra un movimiento por cada ajuste
    for (const line of lines) {
      const lot = line.lotId && lotsById.get(line.lotId);
      await stock.recordMovement({
        type: 'AJUSTE',
        branchId: id,
        productId,
        quantity: line.quantity,
        lotNumber: lot ? lot.lotNumber : (generalLots.map(l => l.lotNumber).join(', ') || null),
        reason: reason || 'Sin motivo',
        userId: req.user.id
      });
    }

    const detail = lines.map(l => {
      const lot = l.lotId && lotsById.get(l.lotId);
      return `${l.quantity > 0 ? '+' : ''}${l.quantity}${lot ? ` (lote ${lot.lotNumber})` : lines.length > 1 ? ' (sin lote)' : ''}`;
    }).join(', ');
    await ActivityLog.create({
      userId: req.user.id,
      action: net >= 0 ? 'STOCK_ENTRY' : 'STOCK_EXIT',
      details: `Ajuste manual de stock de "${product.name}" en sucursal "${branch.name}": ${detail} unidades. Motivo: ${reason || 'Sin motivo'}`
    });

    res.json({ message: 'Stock ajustado correctamente', stockRecord, adjusted: lines.length });
  } catch (error) {
    res.status(500).json({ message: 'Error ajustando stock', error: error.message });
  }
};

// Historial de movimientos de stock con filtros y páginas (el que no es Administrador ve solo su sucursal)
const getStockMovements = async (req, res) => {
  try {
    const { branchId, productId, type, from, to } = req.query;
    const filter = {};

    // El que no es Administrador ve solo su sucursal
    if (req.user.role !== 'Administrador') {
      const ownBranch = await effectiveBranchId(req.user);
      if (!ownBranch) return res.json({ items: [], total: 0, page: 1, pages: 1 });
      filter.branchId = ownBranch;
    } else if (branchId) {
      filter.branchId = branchId;
    }
    if (productId) filter.productId = productId;
    if (type) filter.type = { $in: String(type).split(',') };
    // Filtro por fechas: desde el inicio del día "desde" hasta el final del día "hasta"
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = startOfDay(from);
      if (to) {
        const end = startOfDay(to);
        end.setDate(end.getDate() + 1);
        filter.createdAt.$lt = end;
      }
    }

    const { page, limit, skip } = parsePagination(req.query, 20);

    const [movements, total] = await Promise.all([
      StockMovement.find(filter)
        .populate('userId', 'username role firstName lastName')
        .populate('productId', 'name')
        .populate('branchId', 'name')
        .populate('supplierId', 'name')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      StockMovement.countDocuments(filter)
    ]);

    const items = movements.map(m => ({
      id: m._id.toString(),
      type: m.type,
      subtype: m.subtype,
      quantity: m.quantity,
      lotNumber: m.lotNumber,
      expirationDate: m.expirationDate,
      reason: m.reason,
      createdAt: m.createdAt,
      productId: toId(m.productId),
      productName: m.productId?.name || null,
      branchId: toId(m.branchId),
      branchName: m.branchId?.name || null,
      supplierName: m.supplierId?.name || null,
      orderId: toId(m.orderId),
      User: m.userId && typeof m.userId === 'object' ? {
        username: m.userId.username,
        firstName: m.userId.firstName,
        lastName: m.userId.lastName,
        role: m.userId.role
      } : null
    }));

    res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo movimientos', error: error.message });
  }
};

// Exporta las funciones para usarlas en las rutas
module.exports = {
  getBranches,
  createBranch,
  updateBranch,
  deleteBranch,
  getBranchStock,
  getAvailableProducts,
  adjustBranchStock,
  getStockMovements
};

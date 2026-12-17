const { InventoryCount, BranchStock, Product, PhysicalSpace, ActivityLog } = require('../models');
const { canAccessBranch } = require('../middlewares/authMiddleware');
const { effectiveBranchId } = require('../services/settingsService');
const stock = require('../services/stockService');
const { toId } = require('../utils/format');

// Arma el conteo para mandarlo a la pantalla, con cuántos productos se contaron y cuántos tienen diferencia
const formatCount = (c, includeItems = true) => ({
  id: c._id.toString(),
  branchId: toId(c.branchId),
  branchName: c.branchId?.name || null,
  status: c.status,
  notes: c.notes,
  createdAt: c.createdAt,
  closedAt: c.closedAt,
  createdBy: c.createdBy && typeof c.createdBy === 'object'
    ? { firstName: c.createdBy.firstName, lastName: c.createdBy.lastName, username: c.createdBy.username }
    : null,
  totalItems: c.items.length,
  countedItems: c.items.filter(i => i.countedQty !== null && i.countedQty !== undefined).length,
  differences: c.items.filter(i => i.countedQty !== null && i.countedQty !== undefined && i.countedQty !== i.systemQty).length,
  items: includeItems ? c.items.map(i => ({
    productId: toId(i.productId),
    productName: i.productId?.name || null,
    sku: i.productId?.sku || null,
    systemQty: i.systemQty,
    countedQty: i.countedQty,
    appliedDifference: i.appliedDifference
  })) : undefined
});

// Busca un conteo con la sucursal, los productos y quién lo creó
const loadCount = (id) => InventoryCount.findById(id)
  .populate('branchId', 'name')
  .populate('items.productId', 'name sku')
  .populate('createdBy', 'firstName lastName username');

// Lista los últimos 50 conteos (el que no es Administrador ve solo su sucursal)
const getCounts = async (req, res) => {
  try {
    const filter = {};
    if (req.query.branchId) filter.branchId = req.query.branchId;
    // El que no es Administrador ve solo su sucursal
    if (req.user.role !== 'Administrador') {
      const ownBranch = await effectiveBranchId(req.user);
      if (!ownBranch) return res.json([]);
      filter.branchId = ownBranch;
    }
    const counts = await InventoryCount.find(filter)
      .populate('branchId', 'name')
      .populate('createdBy', 'firstName lastName username')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json(counts.map(c => formatCount(c, false)));
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo conteos', error: error.message });
  }
};

// Devuelve un conteo con sus productos, si es de una sucursal a la que tiene acceso
const getCount = async (req, res) => {
  try {
    const count = await loadCount(req.params.id).lean();
    if (!count) return res.status(404).json({ message: 'Conteo no encontrado' });
    if (!(await canAccessBranch(req.user, toId(count.branchId)))) {
      return res.status(403).json({ message: 'No tenés acceso a esta sucursal' });
    }
    res.json(formatCount(count));
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo el conteo', error: error.message });
  }
};

// Abre un conteo con todos los productos y el stock que dice el sistema (uno abierto por sucursal)
const createCount = async (req, res) => {
  try {
    const { branchId, notes } = req.body;
    // Solo puede contar su propia sucursal
    if (!(await canAccessBranch(req.user, branchId))) {
      return res.status(403).json({ message: 'Solo podés contar el stock de tu sucursal' });
    }
    const branch = await PhysicalSpace.findById(branchId);
    if (!branch) return res.status(404).json({ message: 'Sucursal no encontrada' });

    // Solo puede haber un conteo abierto por sucursal
    const open = await InventoryCount.exists({ branchId, status: 'ABIERTO' });
    if (open) return res.status(400).json({ message: 'Ya hay un conteo abierto para esta sucursal. Cerralo o cancelalo primero.' });

    const [products, stockItems] = await Promise.all([
      Product.find().sort({ name: 1 }).lean(),
      BranchStock.find({ branchId }).lean()
    ]);
    // Guarda lo que dice el sistema de cada producto en el momento de abrir
    const qtyByProduct = new Map(stockItems.map(s => [s.productId.toString(), s.quantity]));

    const count = await InventoryCount.create({
      branchId,
      notes: notes || null,
      createdBy: req.user.id,
      items: products.map(p => ({
        productId: p._id,
        systemQty: qtyByProduct.get(p._id.toString()) || 0,
        countedQty: null
      }))
    });

    await ActivityLog.create({
      userId: req.user.id,
      action: 'OPEN_INVENTORY_COUNT',
      details: `Abrió un conteo de inventario en la sucursal "${branch.name}"`
    });

    res.status(201).json(formatCount(await loadCount(count._id).lean()));
  } catch (error) {
    res.status(500).json({ message: 'Error creando el conteo', error: error.message });
  }
};

// Guarda las cantidades contadas mientras el conteo está abierto
const updateCountItems = async (req, res) => {
  try {
    const count = await InventoryCount.findById(req.params.id);
    if (!count) return res.status(404).json({ message: 'Conteo no encontrado' });
    if (!(await canAccessBranch(req.user, count.branchId))) return res.status(403).json({ message: 'No tenés acceso a esta sucursal' });
    // Solo se puede cargar mientras está abierto
    if (count.status !== 'ABIERTO') return res.status(400).json({ message: 'El conteo ya está cerrado' });

    // Guarda lo contado de cada producto (vacío queda sin contar)
    for (const entry of req.body.items) {
      const item = count.items.find(i => String(i.productId) === String(entry.productId));
      if (!item) continue;
      item.countedQty = entry.countedQty === null || entry.countedQty === '' ? null : parseInt(entry.countedQty, 10);
    }
    await count.save();

    res.json(formatCount(await loadCount(count._id).lean()));
  } catch (error) {
    res.status(500).json({ message: 'Error guardando el conteo', error: error.message });
  }
};

// Cierra el conteo y deja el stock igual a lo contado en los productos con diferencia
const closeCount = async (req, res) => {
  try {
    const pending = await InventoryCount.findById(req.params.id);
    if (!pending) return res.status(404).json({ message: 'Conteo no encontrado' });
    if (!(await canAccessBranch(req.user, pending.branchId))) return res.status(403).json({ message: 'No tenés acceso a esta sucursal' });

    const count = await InventoryCount.findOneAndUpdate(
      // Lo cierra solo si sigue abierto: si dos lo cierran a la vez, uno solo lo logra
      { _id: req.params.id, status: 'ABIERTO' },
      { $set: { status: 'CERRADO', closedBy: req.user.id, closedAt: new Date() } },
      { returnDocument: 'after' }
    ).populate('branchId', 'name').populate('items.productId', 'name');
    if (!count) return res.status(400).json({ message: 'El conteo ya está cerrado' });

    let adjusted = 0;
    // Recorre los productos contados
    for (const item of count.items) {
      if (item.countedQty === null || item.countedQty === undefined) continue;
      // Deja el stock igual a lo contado y calcula la diferencia
      const previous = await stock.setStockQuantity(count.branchId._id, item.productId._id, item.countedQty);
      const difference = item.countedQty - previous;
      item.appliedDifference = difference;
      if (difference === 0) continue;
      adjusted++;

      let lots = [];
      // Si faltaba mercadería, descuenta de los lotes que vencen primero
      if (difference < 0) lots = await stock.consumeLots(count.branchId._id, item.productId._id, -difference);

      await stock.recordMovement({
        type: 'CONTEO',
        branchId: count.branchId._id,
        productId: item.productId._id,
        quantity: difference,
        lotNumber: lots.map(l => l.lotNumber).join(', ') || null,
        countId: count._id,
        reason: `Conteo físico: sistema ${previous}, contado ${item.countedQty}`,
        userId: req.user.id
      });
    }
    await count.save();

    await ActivityLog.create({
      userId: req.user.id,
      action: 'CLOSE_INVENTORY_COUNT',
      details: `Cerró el conteo de inventario de "${count.branchId.name}" con ${adjusted} diferencia(s) ajustada(s)`
    });

    res.json({ message: `Conteo cerrado. Se ajustaron ${adjusted} producto(s).`, adjusted });
  } catch (error) {
    res.status(500).json({ message: 'Error cerrando el conteo', error: error.message });
  }
};

// Cancela un conteo abierto sin tocar el stock
const cancelCount = async (req, res) => {
  try {
    const pending = await InventoryCount.findById(req.params.id);
    if (!pending) return res.status(404).json({ message: 'Conteo no encontrado' });
    if (!(await canAccessBranch(req.user, pending.branchId))) return res.status(403).json({ message: 'No tenés acceso a esta sucursal' });

    const count = await InventoryCount.findOneAndUpdate(
      // Solo se cancela si sigue abierto
      { _id: req.params.id, status: 'ABIERTO' },
      { $set: { status: 'CANCELADO', closedBy: req.user.id, closedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!count) return res.status(400).json({ message: 'Solo se pueden cancelar conteos abiertos' });
    res.json({ message: 'Conteo cancelado' });
  } catch (error) {
    res.status(500).json({ message: 'Error cancelando el conteo', error: error.message });
  }
};

// Exporta las funciones para usarlas en las rutas
module.exports = {
  getCounts,
  getCount,
  createCount,
  updateCountItems,
  closeCount,
  cancelCount
};

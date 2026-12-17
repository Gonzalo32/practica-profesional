const { BranchStock, StockEntry, StockMovement } = require('../models');
const { todayAsUTCDate } = require('../utils/format');

// Condición para MongoDB: que el disponible (total menos reservado) alcance la cantidad pedida
const availableAtLeast = (qty) => ({
  $expr: { $gte: [{ $subtract: ['$quantity', { $ifNull: ['$reservedQuantity', 0] }] }, qty] }
});

// Resta de lo reservado sin dejarlo nunca por debajo de 0
const subtractReserved = (qty) => ({
  $max: [0, { $subtract: [{ $ifNull: ['$reservedQuantity', 0] }, qty] }]
});

// Suma stock, si el producto no estaba en esa sucursal, se crea el registro
const increaseStock = async (branchId, productId, qty) => {
  const update = { $inc: { quantity: qty }, $setOnInsert: { reservedQuantity: 0 } };
  const options = { returnDocument: 'after', upsert: true };
  // Si dos peticiones crean el mismo registro a la vez, una falla por duplicado (11000) y se reintenta
  try {
    return await BranchStock.findOneAndUpdate({ branchId, productId }, update, options);
  } catch (error) {
    if (error.code === 11000) {
      return BranchStock.findOneAndUpdate({ branchId, productId }, update, options);
    }
    throw error;
  }
};

// Resta stock solo si el disponible alcanza (si no, devuelve null)
const decreaseAvailableStock = (branchId, productId, qty) => BranchStock.findOneAndUpdate(
  { branchId, productId, ...availableAtLeast(qty) },
  { $inc: { quantity: -qty } },
  { returnDocument: 'after' }
);

// Reserva unidades para un pedido solo si el disponible alcanza
const reserveStock = (branchId, productId, qty) => BranchStock.findOneAndUpdate(
  { branchId, productId, ...availableAtLeast(qty) },
  { $inc: { reservedQuantity: qty } },
  { returnDocument: 'after' }
);

// Devuelve la reserva si el pedido se rechaza, se cancela o se envía menos
const releaseReservation = (branchId, productId, qty) => BranchStock.findOneAndUpdate(
  { branchId, productId },
  [{ $set: { reservedQuantity: subtractReserved(qty) } }],
  { returnDocument: 'after', updatePipeline: true }
);

// Descuenta del stock lo reservado, si no alcanza, saca lo que hay e informa lo que faltó
const consumeReservedStock = async (branchId, productId, qty) => {
  // Hasta 3 intentos por si otra petición cambia el stock al mismo tiempo
  for (let attempt = 0; attempt < 3; attempt++) {
    const full = await BranchStock.findOneAndUpdate(
      { branchId, productId, quantity: { $gte: qty } },
      [{ $set: { quantity: { $subtract: ['$quantity', qty] }, reservedQuantity: subtractReserved(qty) } }],
      { returnDocument: 'after', updatePipeline: true }
    );
    // Alcanzó: descontó todo
    if (full) return { removed: qty, missing: 0 };

    // No alcanzaba: deja el stock en 0 y calcula lo que faltó
    const before = await BranchStock.findOneAndUpdate(
      { branchId, productId, quantity: { $lt: qty } },
      [{ $set: { quantity: 0, reservedQuantity: subtractReserved(qty) } }],
      { returnDocument: 'before', updatePipeline: true }
    );
    if (before) return { removed: before.quantity, missing: qty - before.quantity };

    // Si el producto no está en la sucursal, falta todo
    const exists = await BranchStock.exists({ branchId, productId });
    if (!exists) return { removed: 0, missing: qty };
  }
  // Si después de 3 intentos no pudo, avisa el error
  throw new Error('No se pudo descontar el stock por cambios concurrentes. Intentá de nuevo.');
};

// Reemplaza el stock por la cantidad contada y devuelve la que había antes
const setStockQuantity = async (branchId, productId, newQty) => {
  const before = await BranchStock.findOneAndUpdate(
    { branchId, productId },
    { $set: { quantity: newQty }, $setOnInsert: { reservedQuantity: 0 } },
    { returnDocument: 'before', upsert: true }
  );
  return before ? before.quantity : 0;
};

// Crea un lote nuevo; lo que queda arranca igual a la cantidad que entró
const createLot = (data) => StockEntry.create({ ...data, remaining: data.quantity });

// Descuenta de los lotes ordenados por vencimiento (FEFO)
const consumeLots = async (branchId, productId, qty) => {
  const lots = await StockEntry.find({ branchId, productId, remaining: { $gt: 0 } })
    .sort({ expirationDate: 1, createdAt: 1 })
    .lean();

  // pending es lo que falta sacar
  let pending = qty;
  const used = [];
  // Recorre los lotes y de cada uno saca lo menor entre lo que tiene y lo que falta
  for (const lot of lots) {
    if (pending <= 0) break;
    const take = Math.min(lot.remaining, pending);
    const newRemaining = { $subtract: ['$remaining', take] };
    const updated = await StockEntry.findOneAndUpdate(
      { _id: lot._id, remaining: { $gte: take } },
      [{ $set: { remaining: newRemaining, status: { $cond: [{ $eq: [newRemaining, 0] }, 'AGOTADO', '$status'] } } }],
      { returnDocument: 'after', updatePipeline: true }
    );
    // Si otro lo cambió justo antes, pasa al siguiente lote
    if (!updated) continue;
    pending -= take;
  used.push({
      lotNumber: lot.lotNumber,
      expirationDate: lot.expirationDate,
      quantity: take,
      supplierId: lot.supplierId || null,
      brandId: lot.brandId || null
    });
  }
  return used;
};

// Descuenta de los lotes que eligió el despachante y, si a un lote le falta, completa por FEFO
const consumePreparedVariants = async (branchId, productId, preparedVariants, totalQty) => {
  // Si no eligió lotes, descuenta por FEFO
  if (!Array.isArray(preparedVariants) || !preparedVariants.length) {
    return consumeLots(branchId, productId, totalQty);
  }
  const used = [];
  let generalNeeded = 0;

  // Recorre los lotes elegidos por el despachante
  for (const v of preparedVariants) {
    const qty = Number(v.quantity) || 0;
    if (qty <= 0) continue;
    if (v.lotId) {
      const lot = await StockEntry.findOne({ _id: v.lotId, branchId, productId }).lean();
      // Si el lote existe y tiene stock, descuenta de ahí
      if (lot && (lot.remaining || 0) > 0) {
        const take = Math.min(lot.remaining, qty);
        const newRemaining = { $subtract: ['$remaining', take] };
        const updated = await StockEntry.findOneAndUpdate(
          { _id: lot._id, remaining: { $gte: take } },
          [{ $set: { remaining: newRemaining, status: { $cond: [{ $eq: [newRemaining, 0] }, 'AGOTADO', '$status'] } } }],
          { returnDocument: 'after', updatePipeline: true }
        );
        if (updated) {
          used.push({
            lotNumber: lot.lotNumber,
            expirationDate: lot.expirationDate,
            quantity: take,
            supplierId: lot.supplierId || null,
            brandId: lot.brandId || null
          });
          // Si al lote no le alcanzaba, lo que faltó se completa después por FEFO
          if (take < qty) generalNeeded += (qty - take);
          continue;
        }
      }
      // El lote no sirvió: todo se completa por FEFO
      generalNeeded += qty;
    }
  }

  // Completa lo que faltó con los lotes que vencen primero
  if (generalNeeded > 0) {
    const fefoUsed = await consumeLots(branchId, productId, generalNeeded);
    used.push(...fefoUsed);
  }
  return used;
};

// Marca "VENCIDO" todo lote con stock y fecha pasada
const markExpiredLots = async () => {
  const result = await StockEntry.updateMany(
    { status: 'DISPONIBLE', remaining: { $gt: 0 }, expirationDate: { $ne: null, $lt: todayAsUTCDate() } },
    { $set: { status: 'VENCIDO' } }
  );
  return result.modifiedCount || 0;
};

// Registra un movimiento de stock (entrada, salida o ajuste) para el historial
const recordMovement = (data) => StockMovement.create(data);

// Exporta las funciones de stock para usarlas en los controllers
module.exports = {
  increaseStock,
  decreaseAvailableStock,
  reserveStock,
  releaseReservation,
  consumeReservedStock,
  setStockQuantity,
  createLot,
  consumeLots,
  consumePreparedVariants,
  markExpiredLots,
  recordMovement
};

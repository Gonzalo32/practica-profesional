const { mongoose } = require('../config/database');

// Un producto dentro del conteo
const countItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  // Lo que decía el sistema al abrir el conteo
  systemQty: { type: Number, required: true },
  // Lo que se contó (null si todavía no se contó)
  countedQty: { type: Number, default: null, min: 0 },
  // La diferencia que se ajustó al cerrar
  appliedDifference: { type: Number, default: null }
}, { _id: false });

// Conteo físico de una sucursal
const inventoryCountSchema = new mongoose.Schema({
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'PhysicalSpace', required: true },
  status: { type: String, enum: ['ABIERTO', 'CERRADO', 'CANCELADO'], default: 'ABIERTO' },
  items: [countItemSchema],
  notes: { type: String, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  closedAt: { type: Date, default: null }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Crea el modelo (si ya existía, lo reutiliza)
const InventoryCount = mongoose.models.InventoryCount || mongoose.model('InventoryCount', inventoryCountSchema);

module.exports = InventoryCount;

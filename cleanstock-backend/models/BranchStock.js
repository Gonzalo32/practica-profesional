const { mongoose } = require('../config/database');

// Stock de un producto en una sucursal
const branchStockSchema = new mongoose.Schema({
  branchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PhysicalSpace',
    required: true
  },
  productId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  // Unidades que hay (min: 0 impide stock negativo)
  quantity: { type: Number, required: true, default: 0, min: 0 },
  // Unidades reservadas para pedidos; disponible = quantity - reservedQuantity
  reservedQuantity: { type: Number, required: true, default: 0, min: 0 },
  // Mínimo propio de esta sucursal (null usa el mínimo general del producto)
  branchMinStock: { type: Number, default: null }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// No puede haber dos registros del mismo producto en la misma sucursal
branchStockSchema.index({ branchId: 1, productId: 1 }, { unique: true });

// Crea el modelo (si ya existía, lo reutiliza)
const BranchStock = mongoose.models.BranchStock || mongoose.model('BranchStock', branchStockSchema);

module.exports = BranchStock;

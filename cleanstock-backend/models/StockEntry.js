const { mongoose } = require('../config/database');

// Lote de stock
const stockEntrySchema = new mongoose.Schema({
  lotNumber: { type: String, required: true },
  expirationDate: { type: Date, default: null },
  // Cantidad que entró
  quantity: { type: Number, required: true, min: 1 },
  // Cantidad que queda
  remaining: { type: Number, default: null, min: 0 },
  // DISPONIBLE, AGOTADO (remaining en 0) o VENCIDO (lo marca el servidor cada hora)
  status: {
    type: String,
    enum: ['DISPONIBLE', 'AGOTADO', 'VENCIDO'],
    default: 'DISPONIBLE'
  },
  productId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  branchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PhysicalSpace',
    default: null
  },
  supplierId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Supplier',
    default: null
  },
  brandId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Brand',
    default: null
  },
  registeredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Al crear el lote, lo que queda arranca igual a lo que entró
stockEntrySchema.pre('save', function () {
  if (this.isNew && (this.remaining === null || this.remaining === undefined)) {
    this.remaining = this.quantity;
  }
});

// Índice para buscar rápido los lotes por sucursal, producto y vencimiento (FEFO)
stockEntrySchema.index({ branchId: 1, productId: 1, expirationDate: 1 });

// Crea el modelo (si ya existía, lo reutiliza)
const StockEntry = mongoose.models.StockEntry || mongoose.model('StockEntry', stockEntrySchema);

module.exports = StockEntry;

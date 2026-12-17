const { mongoose } = require('../config/database');

// Un producto de la provisión, con su lote
const provisionItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  quantity: { type: Number, required: true, min: 1 },
  lotNumber: { type: String, default: null },
  expirationDate: { type: Date, default: null },
  brandId: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null },
  // Lote que se creó al aprobar
  stockEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'StockEntry', default: null },
  movementId: { type: mongoose.Schema.Types.ObjectId, ref: 'StockMovement', default: null }
});

// Provisión: mercadería que llega y no toca el stock hasta que se aprueba
const provisionSchema = new mongoose.Schema({
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'PhysicalSpace', required: true },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', default: null },
  notes: { type: String, default: null },
  items: {
    type: [provisionItemSchema],
    // Tiene que tener al menos un producto
    validate: { validator: (v) => Array.isArray(v) && v.length > 0, message: 'La provisión necesita al menos un producto' }
  },
  // PENDIENTE hasta que se aprueba
  status: { type: String, enum: ['PENDIENTE', 'APROBADA'], default: 'PENDIENTE' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvedAt: { type: Date, default: null },
  editedAt: { type: Date, default: null },
  editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Índices para buscar rápido por sucursal o proveedor
provisionSchema.index({ branchId: 1, createdAt: -1 });
provisionSchema.index({ supplierId: 1, createdAt: -1 });

// Crea el modelo (si ya existía, lo reutiliza)
const Provision = mongoose.models.Provision || mongoose.model('Provision', provisionSchema);

module.exports = Provision;

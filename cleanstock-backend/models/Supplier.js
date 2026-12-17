const { mongoose } = require('../config/database');

// Proveedor (razón social única)
const supplierSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  cuit: { type: String, default: null, trim: true },
  contactName: { type: String, default: null },
  email: { type: String, default: null },
  phone: { type: String, default: null },
  address: { type: String, default: null },
  notes: { type: String, default: null },
  // Productos que vende
  productIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
  // false si se dio de baja (no se borra)
  isActive: { type: Boolean, default: true }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// El CUIT no se puede repetir (los que no tienen CUIT no cuentan)
supplierSchema.index({ cuit: 1 }, { unique: true, partialFilterExpression: { cuit: { $type: 'string' } } });

// Crea el modelo (si ya existía, lo reutiliza)
const Supplier = mongoose.models.Supplier || mongoose.model('Supplier', supplierSchema);

module.exports = Supplier;

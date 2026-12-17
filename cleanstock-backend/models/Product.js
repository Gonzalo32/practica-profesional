const { mongoose } = require('../config/database');

// Producto del catálogo
const productSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    // El nombre se guarda siempre en mayúscula y sin espacios sobrantes
    set: val => (val ? val.toUpperCase().trim() : val)
  },
  description: { type: String, default: null },
  // Mínimo general: por debajo aparece la alerta de stock bajo
  minimumStock: { type: Number, default: 0 },
  // Código interno, también en mayúscula
  sku: {
    type: String,
    default: null,
    set: val => (val ? String(val).toUpperCase().trim() : null)
  },
  // Si vence, al ingresar pide lote y fecha de vencimiento
  perishable: { type: Boolean, default: true },
  // Si es true, todo pedido con este producto pasa por Revisión
  requiresApproval: { type: Boolean, default: false },
  categoryId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    default: null
  },
  brandId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Brand',
    default: null
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// No puede haber dos productos con el mismo nombre y la misma marca
productSchema.index({ name: 1, brandId: 1 }, { unique: true });

// El código interno no se puede repetir (los productos sin código no cuentan)
productSchema.index({ sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: 'string' } } });

// Crea el modelo (si ya existía, lo reutiliza)
const Product = mongoose.models.Product || mongoose.model('Product', productSchema);

module.exports = Product;

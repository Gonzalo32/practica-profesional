const { mongoose } = require('../config/database');

// De qué lote salió cada parte del renglón al preparar
const preparedVariantSchema = new mongoose.Schema({
  lotId: { type: mongoose.Schema.Types.ObjectId, ref: 'StockEntry', default: null },
  lotNumber: { type: String, default: null },
  expirationDate: { type: Date, default: null },
  brandId: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', default: null },
  quantity: { type: Number, required: true, min: 1 }
}, { _id: false });

// Un renglón del pedido: producto y cantidad
const orderItemSchema = new mongoose.Schema({
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    required: true
  },
  productId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  // Cantidad pedida
  quantity: { type: Number, required: true, min: 1 },
  // Cantidad que se envió (puede ser menos que la pedida)
  dispatchedQuantity: { type: Number, default: null, min: 0 },
  // Lotes elegidos al preparar
  preparedVariants: { type: [preparedVariantSchema], default: [] }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Crea el modelo (si ya existía, lo reutiliza)
const OrderItem = mongoose.models.OrderItem || mongoose.model('OrderItem', orderItemSchema);

module.exports = OrderItem;

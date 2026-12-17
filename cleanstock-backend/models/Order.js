const { mongoose } = require('../config/database');

// Pedido entre sucursales (los productos van en OrderItem)
const orderSchema = new mongoose.Schema({
  // Número del pedido (PED-0004)
  number: { type: Number, default: null },
  // Estado del pedido; PENDIENTE_VALIDACION es "Revisión" en pantalla
  status: {
    type: String,
    enum: ['PENDIENTE_VALIDACION', 'PENDIENTE', 'EN_PREPARACION', 'DESPACHADO', 'ENTREGADO', 'RECHAZADO', 'CANCELADO'],
    default: 'PENDIENTE'
  },
  // true si el pedido tuvo que pasar por Revisión
  requiresValidation: { type: Boolean, default: false },
  // Quién hizo el pedido
  solicitanteId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // Quién lo aprobó
  validatorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  // Sucursal de origen (de donde sale el stock)
  fromBranchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PhysicalSpace',
    default: null
  },
  // Sucursal de destino (la que lo pidió)
  toBranchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PhysicalSpace',
    default: null
  },
  notes: { type: String, default: null }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// El número de pedido no se puede repetir (los pedidos viejos sin número no cuentan)
orderSchema.index({ number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'number' } } });

// Crea el modelo (si ya existía, lo reutiliza)
const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);

module.exports = Order;

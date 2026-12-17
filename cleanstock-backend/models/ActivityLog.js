const { mongoose } = require('../config/database');

// Registro de auditoría: quién hizo qué y cuándo
const activityLogSchema = new mongoose.Schema({
  // Usuario que hizo la acción
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  // Código de la acción (por ejemplo CREATE_ORDER)
  action: { type: String, required: true },
  details: { type: String, default: null },
  timestamp: { type: Date, default: Date.now },
  // Pedido relacionado, si corresponde (sirve para el historial del pedido)
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    default: null
  }
}, {
  // Agrega solo createdAt y updatedAt
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Crea el modelo (si ya existía, lo reutiliza)
const ActivityLog = mongoose.models.ActivityLog || mongoose.model('ActivityLog', activityLogSchema);

module.exports = ActivityLog;

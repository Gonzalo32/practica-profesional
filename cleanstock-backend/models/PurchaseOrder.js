const { mongoose } = require('../config/database');

// Un producto de la orden de compra
const purchaseOrderItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  quantity: { type: Number, required: true, min: 1 }
}, { _id: false });

// Orden de compra a un proveedor
const purchaseOrderSchema = new mongoose.Schema({
  number: { type: Number, required: true, unique: true },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'PhysicalSpace', required: true },
  items: { type: [purchaseOrderItemSchema], validate: v => v.length > 0 },
  // PENDIENTE, RECIBIDA (sumó stock) o CANCELADA
  status: {
    type: String,
    enum: ['PENDIENTE', 'RECIBIDA', 'CANCELADA'],
    default: 'PENDIENTE'
  },
  notes: { type: String, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  receivedAt: { type: Date, default: null }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Crea el modelo (si ya existía, lo reutiliza)
const PurchaseOrder = mongoose.models.PurchaseOrder || mongoose.model('PurchaseOrder', purchaseOrderSchema);

module.exports = PurchaseOrder;

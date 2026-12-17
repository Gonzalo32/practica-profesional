const { mongoose } = require('../config/database');

// Sucursal o espacio físico (nombre único)
const physicalSpaceSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  description: { type: String, default: null },
  address: { type: String, default: null },
  phone: { type: String, default: null },
  // Tipo de espacio
  type: {
    type: String,
    enum: ['filial', 'Zona', 'sucursal', 'dependencia', 'sector'],
    default: 'sucursal'
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Crea el modelo (si ya existía, lo reutiliza)
const PhysicalSpace = mongoose.models.PhysicalSpace || mongoose.model('PhysicalSpace', physicalSpaceSchema);

module.exports = PhysicalSpace;

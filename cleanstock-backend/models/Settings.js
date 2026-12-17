const { mongoose } = require('../config/database');

// Configuración del negocio: un solo documento con id "general"
const settingsSchema = new mongoose.Schema({
  _id: { type: String, default: 'general' },
  businessName: { type: String, default: 'Mi Negocio', trim: true },
  // Modo de un solo local: los usuarios sin sucursal usan el local principal
  singleBranchMode: { type: Boolean, default: false },
  mainBranchId: { type: mongoose.Schema.Types.ObjectId, ref: 'PhysicalSpace', default: null }
}, {
  timestamps: true
});

// Crea el modelo (si ya existía, lo reutiliza)
const Settings = mongoose.models.Settings || mongoose.model('Settings', settingsSchema);

module.exports = Settings;

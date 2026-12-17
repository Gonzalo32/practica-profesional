const { mongoose } = require('../config/database');

// Usuario del sistema
const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  firstName: { type: String, default: null },
  lastName: { type: String, default: null },
  email: { type: String, default: null },
  phone: { type: String, default: null },
  document: { type: String, default: null },
  cuil: { type: String, default: null },
  birthDate: { type: String, default: null },
  address: { type: String, default: null },
  zipCode: { type: String, default: null },
  // La contraseña encriptada con bcrypt (nunca la real)
  passwordHash: { type: String, required: true },
  // Rol del usuario; Proveedor existe pero no se usa
  role: {
    type: String,
    enum: ['Administrador', 'Solicitante', 'Despachante', 'Usuario Responsable', 'Proveedor'],
    default: 'Solicitante'
  },
  // false si se dio de baja: no puede iniciar sesión
  isActive: { type: Boolean, default: true },
  supplierId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Supplier',
    default: null
  },
  // Sucursal del usuario (en el token va como branchId)
  physicalSpaceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PhysicalSpace',
    default: null
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Crea el modelo (si ya existía, lo reutiliza)
const User = mongoose.models.User || mongoose.model('User', userSchema);

module.exports = User;

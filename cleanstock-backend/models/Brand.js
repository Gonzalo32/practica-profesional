const { mongoose } = require('../config/database');

// Pasa el nombre a una forma comparable: sin tildes, en minúscula y sin símbolos
const normalizeBrand = (name) => String(name || '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Marca de un producto
const brandSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  // Nombre normalizado y único: impide "Ayudín" y "ayudin" a la vez
  normalizedName: { type: String, required: true, unique: true }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Antes de guardar, limpia los espacios y calcula el nombre normalizado
brandSchema.pre('validate', function () {
  if (this.name) {
    this.name = this.name.replace(/\s+/g, ' ').trim();
    this.normalizedName = normalizeBrand(this.name);
  }
});

// Crea el modelo (si ya existía, lo reutiliza)
const Brand = mongoose.models.Brand || mongoose.model('Brand', brandSchema);

// Exporta el modelo y la función para normalizar
module.exports = Brand;
module.exports.normalizeBrand = normalizeBrand;

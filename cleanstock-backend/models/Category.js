const { mongoose } = require('../config/database');

// Categoría de productos (nombre único)
const categorySchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  description: { type: String, default: null }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Crea el modelo (si ya existía, lo reutiliza)
const Category = mongoose.models.Category || mongoose.model('Category', categorySchema);

module.exports = Category;

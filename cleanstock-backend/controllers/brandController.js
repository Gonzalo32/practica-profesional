const { Brand, Product, ActivityLog } = require('../models');
const { normalizeBrand } = require('../models/Brand');
const { escapeRegex } = require('../utils/format');

// Cuenta cuántas letras hay que cambiar para pasar de un nombre a otro (sirve para detectar marcas mal escritas)
const editDistance = (a, b) => {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
};

// Busca hasta 3 marcas parecidas al nombre escrito
const similarBrands = async (normalized, excludeId = null) => {
  const all = await Brand.find(excludeId ? { _id: { $ne: excludeId } } : {}).lean();
  // Cuántas letras distintas se aceptan: 1 si el nombre es corto, 2 si es largo
  const tolerance = normalized.length <= 4 ? 1 : 2;
  return all
    .map(b => ({ b, d: editDistance(normalized, b.normalizedName) }))
    .filter(x => x.d <= tolerance || (normalized.length >= 4 && (x.b.normalizedName.startsWith(normalized) || normalized.startsWith(x.b.normalizedName))))
    .sort((x, y) => x.d - y.d)
    .slice(0, 3)
    .map(x => ({ id: x.b._id.toString(), name: x.b.name }));
};

// Arma la marca para mandarla a la pantalla
const format = (b, products = 0) => ({ id: b._id.toString(), name: b.name, products });

// Lista las marcas con la cantidad de productos que usa cada una
const getBrands = async (req, res) => {
  try {
    const filter = {};
    const q = normalizeBrand(req.query.q);
    // Si buscan, filtra por el nombre normalizado
    if (q) filter.normalizedName = new RegExp(escapeRegex(q));
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 500));
    const [brands, counts] = await Promise.all([
      Brand.find(filter).sort({ normalizedName: 1 }).limit(limit).lean(),
      Product.aggregate([{ $match: { brandId: { $ne: null } } }, { $group: { _id: '$brandId', n: { $sum: 1 } } }])
    ]);
    const byBrand = new Map(counts.map(c => [String(c._id), c.n]));
    res.json(brands.map(b => format(b, byBrand.get(b._id.toString()) || 0)));
  } catch (error) {
    res.status(500).json({ message: 'Error obteniendo marcas', error: error.message });
  }
};

// Crea una marca; si ya existe o hay una parecida avisa con 409 (force la crea igual)
const createBrand = async (req, res) => {
  try {
    const name = String(req.body.name || '').replace(/\s+/g, ' ').trim();
    const normalized = normalizeBrand(name);
    if (!normalized) return res.status(400).json({ message: 'Escribí el nombre de la marca.' });

    // Si ya existe con otra forma de escribirse, avisa cuál es
    const existing = await Brand.findOne({ normalizedName: normalized }).lean();
    if (existing) {
      return res.status(409).json({ message: `La marca "${existing.name}" ya existe.`, existing: format(existing) });
    }
    // Si hay una parecida, pregunta "¿Quisiste decir...?" (force la crea igual)
    if (!req.body.force) {
      const similar = await similarBrands(normalized);
      if (similar.length) {
        return res.status(409).json({ message: `¿Quisiste decir ${similar.map(s => `"${s.name}"`).join(' o ')}?`, similar });
      }
    }

    const brand = await Brand.create({ name });
    await ActivityLog.create({ userId: req.user.id, action: 'CREATE_BRAND', details: `Agregó la marca "${brand.name}"` });
    res.status(201).json(format(brand));
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Esa marca ya existe.' });
    res.status(500).json({ message: 'Error creando la marca', error: error.message });
  }
};

// Renombra una marca controlando que no exista otra igual
const updateBrand = async (req, res) => {
  try {
    const brand = await Brand.findById(req.params.id);
    if (!brand) return res.status(404).json({ message: 'Marca no encontrada' });
    const name = String(req.body.name || '').replace(/\s+/g, ' ').trim();
    const normalized = normalizeBrand(name);
    if (!normalized) return res.status(400).json({ message: 'Escribí el nombre de la marca.' });

    // No puede quedar igual a otra marca
    const clash = await Brand.findOne({ normalizedName: normalized, _id: { $ne: brand._id } }).lean();
    if (clash) return res.status(409).json({ message: `Ya existe la marca "${clash.name}".`, existing: format(clash) });

    const before = brand.name;
    brand.name = name;
    await brand.save();
    await ActivityLog.create({ userId: req.user.id, action: 'UPDATE_BRAND', details: `Renombró la marca "${before}" a "${brand.name}"` });
    res.json(format(brand));
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Esa marca ya existe.' });
    res.status(500).json({ message: 'Error actualizando la marca', error: error.message });
  }
};

// Elimina una marca solo si ningún producto la usa
const deleteBrand = async (req, res) => {
  try {
    const brand = await Brand.findById(req.params.id).lean();
    if (!brand) return res.status(404).json({ message: 'Marca no encontrada' });
    // Si algún producto la usa, no se puede eliminar
    const linked = await Product.countDocuments({ brandId: brand._id });
    if (linked) {
      return res.status(400).json({ message: `No se puede eliminar "${brand.name}": la usan ${linked} producto(s). Cambiales la marca primero.` });
    }
    await Brand.deleteOne({ _id: brand._id });
    await ActivityLog.create({ userId: req.user.id, action: 'DELETE_BRAND', details: `Eliminó la marca "${brand.name}"` });
    res.json({ message: 'Marca eliminada' });
  } catch (error) {
    res.status(500).json({ message: 'Error eliminando la marca', error: error.message });
  }
};

// Exporta las funciones para usarlas en las rutas
module.exports = { getBrands, createBrand, updateBrand, deleteBrand, similarBrands, editDistance };

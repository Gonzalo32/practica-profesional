const { mongoose } = require('../config/database');

// Contador para numerar pedidos y órdenes (PED-0001, OC-0001)
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 }
});

// Crea el modelo (si ya existía, lo reutiliza)
const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);

// Suma 1 al contador y devuelve el número nuevo; con $inc dos pedidos nunca reciben el mismo número
const nextSequence = async (name) => {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );
  return counter.seq;
};

// Exporta el modelo y la función
module.exports = { Counter, nextSequence };

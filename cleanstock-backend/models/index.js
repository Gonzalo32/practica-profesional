// Junta todos los modelos en un solo lugar
const { connectDB, mongoose } = require('../config/database');
const User = require('./User');
const ActivityLog = require('./ActivityLog');
const Category = require('./Category');
const Brand = require('./Brand');
const Product = require('./Product');
const StockEntry = require('./StockEntry');
const Order = require('./Order');
const OrderItem = require('./OrderItem');
const PhysicalSpace = require('./PhysicalSpace');
const BranchStock = require('./BranchStock');
const Supplier = require('./Supplier');
const PurchaseOrder = require('./PurchaseOrder');
const StockMovement = require('./StockMovement');
const InventoryCount = require('./InventoryCount');
const Provision = require('./Provision');
const { Counter, nextSequence } = require('./Counter');
const Settings = require('./Settings');

// Conecta la base (la llama server.js al arrancar)
const syncDatabase = async () => {
  await connectDB();
};

// Exporta todo para importarlo con require('../models')
module.exports = {
  mongoose,
  connectDB,
  syncDatabase,
  User,
  ActivityLog,
  Category,
  Brand,
  Product,
  StockEntry,
  Order,
  OrderItem,
  PhysicalSpace,
  BranchStock,
  Supplier,
  PurchaseOrder,
  StockMovement,
  InventoryCount,
  Provision,
  Counter,
  nextSequence,
  Settings
};

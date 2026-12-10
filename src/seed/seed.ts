import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { validateEnv } from '../config/env';
import {
  BusinessSettings,
  Category,
  Customer,
  CustomerAddress,
  MilkCollection,
  Organization,
  Plant,
  Product,
  Production,
  ProductionBatch,
  Shop,
  Supplier,
  User,
} from '../models';
import { ensureLocationGalaAccounts, recordGalaTransaction } from '../services/galaService';
import { addStock } from '../services/inventoryService';
import { GALA_TYPES, ROLES } from '../utils/constants';

export async function seedDatabase(options?: { silent?: boolean }) {
  const log = (...args: unknown[]) => {
    if (!options?.silent) console.log(...args);
  };

  log('Cleaning existing collections...');
  const collections = await mongoose.connection.db!.collections();
  for (const col of collections) {
    await col.deleteMany({});
  }

  // 1. Organization & Business Settings
  const org = await Organization.create({
    name: 'Suddhanta Dairy',
    code: 'SUDDHANTA',
    email: 'suddhanta9@gmail.com',
    phone: '+91 7693945313, 8435324237',
    address: 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth, Dist - Mandsaur, M.P. - 458880',
    isActive: true,
  });

  await BusinessSettings.create({
    organizationId: org._id,
    companyName: 'SUDDHANTA DAIRY',
    tagline: 'Pure Farm-to-Home Dairy & Artisan Sweets',
    logoUrl: '/logo.jpg',
    address: 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth, Dist - Mandsaur, M.P. - 458880',
    phone: '+91 7693945313, 8435324237',
    email: 'suddhanta9@gmail.com',
    gstNumber: '27AABCS1429B1Z5',
    taxEnabled: true,
    defaultTaxRate: 0,
    defaultDeliveryCharge: 20,
    minOrderAmount: 100,
    freeDeliveryThreshold: 500,
    upiId: 'suddhantadairy@okicici',
    upiDisplayName: 'Suddhanta Dairy Pvt Ltd',
    upiQrNote: 'Suddhanta Dairy Order Payment',
    invoicePrefix: 'SD',
    invoiceFooter: 'Thank you for trusting Suddhanta Dairy. Freshness Guaranteed!',
    businessOpenTime: '05:30',
    businessCloseTime: '22:00',
    lowStockThresholdDefault: 15,
    expiryAlertDays: 3,
  });

  // 2. Plants & Shops
  const plant1 = await Plant.create({
    organizationId: org._id,
    name: 'Suddhanta Central Processing Plant',
    code: 'PLT-01',
    address: 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth',
    city: 'Mandsaur',
    state: 'Madhya Pradesh',
    pincode: '458880',
    phone: '+91 7693945313, 8435324237',
    email: 'suddhanta9@gmail.com',
    capacityLitresPerDay: 25000,
    managerName: 'Vikram Kulkarni',
  });
  await ensureLocationGalaAccounts(String(org._id), 'PLANT', String(plant1._id), null);

  const [shop1, shop2, shop3] = await Shop.create([
    {
      organizationId: org._id,
      name: 'Suddhanta Kothrud Flagship',
      code: 'SHP-01',
      address: 'Shop 4, Paud Road, Kothrud',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      phone: '+91 98220 20001',
      email: 'shop1@suddhantadairy.com',
      linkedPlantId: plant1._id,
      upiId: 'suddhanta.kothrud@okicici',
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Baner Fresh',
      code: 'SHP-02',
      address: 'High Street Annex, Baner Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411045',
      phone: '+91 98220 20002',
      email: 'shop2@suddhantadairy.com',
      linkedPlantId: plant1._id,
      upiId: 'suddhanta.baner@okicici',
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Viman Nagar',
      code: 'SHP-03',
      address: 'Datta Mandir Chowk, Viman Nagar',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411014',
      phone: '+91 98220 20003',
      email: 'shop3@suddhantadairy.com',
      linkedPlantId: plant1._id,
      upiId: 'suddhanta.viman@okicici',
    },
  ]);

  for (const s of [shop1, shop2, shop3]) {
    await ensureLocationGalaAccounts(String(org._id), 'SHOP', null, String(s._id));
  }

  // Opening balances for Galas
  await recordGalaTransaction({
    organizationId: String(org._id),
    locationType: 'PLANT',
    plantId: String(plant1._id),
    accountType: GALA_TYPES.CASH_GALA,
    transactionType: 'OPENING_BALANCE',
    direction: 'IN',
    amount: 25000,
    referenceType: 'SEED',
    reason: 'Initial Plant Cash Gala Opening Balance',
  });
  await recordGalaTransaction({
    organizationId: String(org._id),
    locationType: 'SHOP',
    shopId: String(shop1._id),
    accountType: GALA_TYPES.CASH_GALA,
    transactionType: 'OPENING_BALANCE',
    direction: 'IN',
    amount: 5000,
    referenceType: 'SEED',
    reason: 'Initial Shop 1 Cash Gala Opening Balance',
  });
  await recordGalaTransaction({
    organizationId: String(org._id),
    locationType: 'SHOP',
    shopId: String(shop2._id),
    accountType: GALA_TYPES.CASH_GALA,
    transactionType: 'OPENING_BALANCE',
    direction: 'IN',
    amount: 4000,
    referenceType: 'SEED',
    reason: 'Initial Shop 2 Cash Gala Opening Balance',
  });

  // 3. Users across all 7 roles
  const hash = async (pw: string) => bcrypt.hash(pw, 12);

  const superAdmin = await User.create({
    organizationId: org._id,
    name: 'Rajesh Deshmukh (Super Admin)',
    email: 'admin@suddhantadairy.com',
    phone: '9822000001',
    passwordHash: await hash('Admin@123'),
    role: ROLES.SUPER_ADMIN,
  });

  await User.create([
    {
      organizationId: org._id,
      name: 'Vikram Kulkarni (Plant Admin)',
      email: 'plant1@suddhantadairy.com',
      phone: '9822000002',
      passwordHash: await hash('Plant@123'),
      role: ROLES.PLANT_ADMIN,
      plantId: plant1._id,
    },
    {
      organizationId: org._id,
      name: 'Suresh Jadhav (Plant Staff)',
      email: 'plantstaff1@suddhantadairy.com',
      phone: '9822000003',
      passwordHash: await hash('Staff@123'),
      role: ROLES.PLANT_STAFF,
      plantId: plant1._id,
    },
    {
      organizationId: org._id,
      name: 'Sneha Joshi (Kothrud Admin)',
      email: 'shop1@suddhantadairy.com',
      phone: '9822000004',
      passwordHash: await hash('Shop@123'),
      role: ROLES.SHOP_ADMIN,
      shopId: shop1._id,
    },
    {
      organizationId: org._id,
      name: 'Amit Pawar (Kothrud Cashier)',
      email: 'shop1staff@suddhantadairy.com',
      phone: '9822000005',
      passwordHash: await hash('Staff@123'),
      role: ROLES.SHOP_STAFF,
      shopId: shop1._id,
    },
    {
      organizationId: org._id,
      name: 'Priya Nair (Baner Admin)',
      email: 'shop2@suddhantadairy.com',
      phone: '9822000006',
      passwordHash: await hash('Shop@123'),
      role: ROLES.SHOP_ADMIN,
      shopId: shop2._id,
    },
    {
      organizationId: org._id,
      name: 'Karan Mehta (Viman Nagar Admin)',
      email: 'shop3@suddhantadairy.com',
      phone: '9822000007',
      passwordHash: await hash('Shop@123'),
      role: ROLES.SHOP_ADMIN,
      shopId: shop3._id,
    },
    {
      organizationId: org._id,
      name: 'Ramesh Shinde (Delivery - Shop 1)',
      email: 'delivery1@suddhantadairy.com',
      phone: '9822000008',
      passwordHash: await hash('Delivery@123'),
      role: ROLES.DELIVERY_BOY,
      shopId: shop1._id,
    },
    {
      organizationId: org._id,
      name: 'Deepak Mane (Delivery - Shop 2)',
      email: 'delivery2@suddhantadairy.com',
      phone: '9822000009',
      passwordHash: await hash('Delivery@123'),
      role: ROLES.DELIVERY_BOY,
      shopId: shop2._id,
    },
  ]);

  // Online Customer + Shop Credit Customer
  const onlineCustomerProfile = await Customer.create({
    organizationId: org._id,
    name: 'Ananya Verma',
    phone: '9876543210',
    email: 'customer@suddhantadairy.com',
    address: 'Flat 302, Green Meadows, Kothrud, Pune',
  });
  const customerUser = await User.create({
    organizationId: org._id,
    name: 'Ananya Verma',
    email: 'customer@suddhantadairy.com',
    phone: '9876543210',
    passwordHash: await hash('Customer@123'),
    role: ROLES.CUSTOMER,
    customerId: onlineCustomerProfile._id,
  });
  onlineCustomerProfile.userId = customerUser._id as typeof onlineCustomerProfile.userId;
  await onlineCustomerProfile.save();

  await CustomerAddress.create([
    {
      organizationId: org._id,
      customerId: onlineCustomerProfile._id,
      label: 'Home',
      fullName: 'Ananya Verma',
      phone: '9876543210',
      line1: 'Flat 302, Green Meadows Society',
      line2: 'Near Karve Statue, Kothrud',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411038',
      isDefault: true,
    },
    {
      organizationId: org._id,
      customerId: onlineCustomerProfile._id,
      label: 'Office',
      fullName: 'Ananya Verma',
      phone: '9876543210',
      line1: '4th Floor, Tech Park One, Baner',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411045',
      isDefault: false,
    },
  ]);

  await Customer.create({
    organizationId: org._id,
    createdByShopId: shop1._id,
    name: 'Rahul Sharma',
    phone: '9811122233',
    email: 'rahul.sharma@example.com',
    address: 'Lane 5, Ideal Colony, Kothrud',
    shopAccounts: [
      {
        shopId: shop1._id,
        openingBalance: 0,
        currentOutstanding: 0,
        creditLimit: 10000,
        dueDate: new Date(Date.now() + 15 * 86400000),
        lastPaymentDate: null,
      },
    ],
  });

  // 4. Categories
  const [catMilk, catCurd, catPaneer, catGhee, catSweets, catBev] = await Category.create([
    { organizationId: org._id, name: 'Fresh Milk', slug: 'fresh-milk', description: 'Farm-fresh Cow & Buffalo Milk', sortOrder: 1 },
    { organizationId: org._id, name: 'Curd & Dahi', slug: 'curd-dahi', description: 'Thick creamy Matka & pouch Dahi', sortOrder: 2 },
    { organizationId: org._id, name: 'Paneer & Butter', slug: 'paneer-butter', description: 'Soft Malai Paneer & White Butter', sortOrder: 3 },
    { organizationId: org._id, name: 'Pure Desi Ghee', slug: 'pure-ghee', description: 'Traditional A2 & Buffalo Bilona Ghee', sortOrder: 4 },
    { organizationId: org._id, name: 'Dairy Sweets', slug: 'dairy-sweets', description: 'Artisanal Mithai crafted from pure Khoya', sortOrder: 5 },
    { organizationId: org._id, name: 'Buttermilk & Lassi', slug: 'buttermilk-lassi', description: 'Refreshing Chhach & Punjabi Lassi', sortOrder: 6 },
  ]);

  // 5. Products
  const products = await Product.create([
    {
      organizationId: org._id,
      name: 'Suddhanta Fresh Cow Milk (1 L)',
      sku: 'MILK-COW-1L',
      barcode: '8901001001',
      categoryId: catMilk._id,
      description: 'Pure, farm-fresh A2 Gir & Sahiwal Cow Milk, chilled within 2 hours of milking and hygienically packed.',
      images: ['/images/products/milk.jpg'],
      unit: 'Litre',
      packSize: 1,
      purchasePrice: 48,
      defaultSellingPrice: 60,
      taxRate: 0,
      minStock: 20,
      shelfLifeDays: 2,
      sectionTag: 'FRESH_MILK',
      isFeatured: true,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Rich Buffalo Milk (1 L)',
      sku: 'MILK-BUF-1L',
      barcode: '8901001002',
      categoryId: catMilk._id,
      description: 'Thick, high-cream buffalo milk (6.5% Fat) ideal for tea, coffee, kheer, and homemade malai.',
      images: ['/images/products/milk.jpg'],
      unit: 'Litre',
      packSize: 1,
      purchasePrice: 56,
      defaultSellingPrice: 72,
      taxRate: 0,
      minStock: 20,
      shelfLifeDays: 2,
      sectionTag: 'FRESH_MILK',
      isFeatured: true,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Malai Paneer (500 g)',
      sku: 'PAN-MAL-500G',
      barcode: '8901002001',
      categoryId: catPaneer._id,
      description: 'Ultra-soft, preservative-free fresh cottage cheese made daily from pure full-cream milk.',
      images: ['/images/products/paneer.jpg'],
      unit: 'Packet',
      packSize: 500,
      purchasePrice: 135,
      defaultSellingPrice: 180,
      taxRate: 0,
      minStock: 10,
      shelfLifeDays: 5,
      sectionTag: 'GHEE_PANEER',
      isFeatured: true,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Classic Matka Curd / Dahi (1 Kg)',
      sku: 'CURD-MAT-1KG',
      barcode: '8901003001',
      categoryId: catCurd._id,
      description: 'Thick, naturally set creamy dahi with live probiotic cultures and zero added starch.',
      images: ['/images/products/curd.jpg'],
      unit: 'Kilogram',
      packSize: 1,
      purchasePrice: 58,
      defaultSellingPrice: 80,
      taxRate: 0,
      minStock: 15,
      shelfLifeDays: 4,
      sectionTag: 'CURD_LASSI',
      isFeatured: true,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Bilona Cow Desi Ghee (500 ml)',
      sku: 'GHEE-COW-500',
      barcode: '8901004001',
      categoryId: catGhee._id,
      description: 'Aromatic golden Bilona Ghee slow-churned from cultured curd butter using traditional methods.',
      images: ['/images/products/ghee.jpg'],
      unit: 'Box',
      packSize: 500,
      purchasePrice: 420,
      defaultSellingPrice: 540,
      taxRate: 12,
      minStock: 8,
      shelfLifeDays: 180,
      sectionTag: 'GHEE_PANEER',
      isFeatured: true,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Unsalted White Butter / Makhan (250 g)',
      sku: 'BUT-WHT-250G',
      barcode: '8901004002',
      categoryId: catPaneer._id,
      description: 'Churned fresh every morning—light, fluffy, and completely free of added salt or color.',
      images: ['/images/products/butter.jpg'],
      unit: 'Packet',
      packSize: 250,
      purchasePrice: 110,
      defaultSellingPrice: 145,
      taxRate: 12,
      minStock: 10,
      shelfLifeDays: 10,
      sectionTag: 'GHEE_PANEER',
      isFeatured: false,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Spiced Masala Chhach / Buttermilk (500 ml)',
      sku: 'CHH-MAS-500',
      barcode: '8901005001',
      categoryId: catBev._id,
      description: 'Cooling traditional buttermilk tempered with roasted cumin, rock salt, and fresh coriander.',
      images: ['/images/products/lassi.jpg'],
      unit: 'Packet',
      packSize: 500,
      purchasePrice: 15,
      defaultSellingPrice: 25,
      taxRate: 0,
      minStock: 25,
      shelfLifeDays: 3,
      sectionTag: 'CURD_LASSI',
      isFeatured: false,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Kesar Punjabi Lassi (250 ml)',
      sku: 'LAS-KES-250',
      barcode: '8901005002',
      categoryId: catBev._id,
      description: 'Thick, velvety sweet lassi infused with pure Kashmiri saffron and cardamom.',
      images: ['/images/products/lassi.jpg'],
      unit: 'Piece',
      packSize: 250,
      purchasePrice: 26,
      defaultSellingPrice: 40,
      taxRate: 0,
      minStock: 20,
      shelfLifeDays: 4,
      sectionTag: 'CURD_LASSI',
      isFeatured: true,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Malai Kesar Peda (500 g Box)',
      sku: 'SWT-PED-500G',
      barcode: '8901006001',
      categoryId: catSweets._id,
      description: 'Melt-in-mouth Mathura-style Malai Kesar Peda crafted from slow-reduced pure milk khoya.',
      images: ['/images/products/peda.jpg'],
      unit: 'Box',
      packSize: 500,
      purchasePrice: 220,
      defaultSellingPrice: 320,
      taxRate: 5,
      minStock: 10,
      shelfLifeDays: 10,
      sectionTag: 'SWEETS',
      isFeatured: true,
    },
    {
      organizationId: org._id,
      name: 'Suddhanta Shahi Gulab Jamun (1 Kg)',
      sku: 'SWT-GLB-1KG',
      barcode: '8901006002',
      categoryId: catSweets._id,
      description: 'Soft khoya dumplings fried in pure ghee and steeped in rose-cardamom syrup.',
      images: ['/images/products/gulab-jamun.jpg'],
      unit: 'Box',
      packSize: 1,
      purchasePrice: 240,
      defaultSellingPrice: 360,
      taxRate: 5,
      minStock: 8,
      shelfLifeDays: 7,
      sectionTag: 'SWEETS',
      isFeatured: false,
    },
  ]);

  // 6. Suppliers (Farmers) + Milk Collections
  const [farmer1, farmer2] = await Supplier.create([
    {
      organizationId: org._id,
      plantId: plant1._id,
      name: 'Kisan Dairy Cooperative — Mulshi',
      phone: '9850011122',
      address: 'Mulshi Taluka, Pune',
      supplierType: 'FARMER',
      defaultMilkRate: 44,
    },
    {
      organizationId: org._id,
      plantId: plant1._id,
      name: 'Ganesh Agro Farms',
      phone: '9850033344',
      address: 'Khed, Chakan Road, Pune',
      supplierType: 'FARMER',
      defaultMilkRate: 50,
    },
  ]);

  await MilkCollection.create([
    {
      organizationId: org._id,
      plantId: plant1._id,
      supplierId: farmer1._id,
      shift: 'MORNING',
      milkType: 'COW',
      quantityLitres: 850,
      fatPercent: 4.3,
      snfPercent: 8.6,
      qualityStatus: 'ACCEPTED',
      ratePerLitre: 44,
      totalAmount: 37400,
      paidAmount: 0,
      paymentMethod: 'CREDIT',
      paymentStatus: 'UNPAID',
      createdBy: superAdmin._id,
    },
    {
      organizationId: org._id,
      plantId: plant1._id,
      supplierId: farmer2._id,
      shift: 'MORNING',
      milkType: 'BUFFALO',
      quantityLitres: 600,
      fatPercent: 6.8,
      snfPercent: 9.1,
      qualityStatus: 'ACCEPTED',
      ratePerLitre: 52,
      totalAmount: 31200,
      paidAmount: 0,
      paymentMethod: 'CREDIT',
      paymentStatus: 'UNPAID',
      createdBy: superAdmin._id,
    },
  ]);

  // 7. Production Batches + Plant & Shop Initial Stock
  for (const prod of products) {
    const batchNumber = `${prod.sku}-B01`;
    const expiry = new Date(Date.now() + prod.shelfLifeDays * 86400000);

    const production = await Production.create({
      organizationId: org._id,
      plantId: plant1._id,
      batchNumber,
      productId: prod._id,
      productionDate: new Date(),
      expiryDate: expiry,
      inputMilkLitres: 80,
      outputQuantity: 150,
      wastageQuantity: 2,
      productionCost: prod.purchasePrice * 150,
      costPerUnit: prod.purchasePrice,
      status: 'COMPLETED',
      createdBy: superAdmin._id,
    });

    await ProductionBatch.create({
      organizationId: org._id,
      plantId: plant1._id,
      productionId: production._id,
      productId: prod._id,
      batchNumber,
      manufacturedDate: new Date(),
      expiryDate: expiry,
      initialQuantity: 150,
      remainingQuantity: 150,
      costPerUnit: prod.purchasePrice,
      status: 'ACTIVE',
    });

    await addStock({
      organizationId: String(org._id),
      locationType: 'PLANT',
      plantId: String(plant1._id),
      productId: String(prod._id),
      batchNumber,
      expiryDate: expiry,
      quantity: 120,
      costPrice: prod.purchasePrice,
      movementType: 'PRODUCTION_IN',
      referenceType: 'PRODUCTION',
      referenceId: String(production._id),
      reason: 'Seed initial plant stock',
      createdBy: String(superAdmin._id),
    });

    // Seed initial stock in Shop 1, Shop 2, Shop 3 so POS & Online fulfillment work immediately
    for (const s of [shop1, shop2, shop3]) {
      await addStock({
        organizationId: String(org._id),
        locationType: 'SHOP',
        shopId: String(s._id),
        productId: String(prod._id),
        batchNumber,
        expiryDate: expiry,
        quantity: 40,
        costPrice: prod.purchasePrice,
        movementType: 'TRANSFER_IN',
        referenceType: 'SEED',
        reason: `Initial stock for ${s.name}`,
        createdBy: String(superAdmin._id),
      });
    }
  }

  log('Suddhanta Dairy database seeded successfully!');
  log('---------------------------------------------');
  log('Super Admin : admin@suddhantadairy.com / Admin@123');
  log('Plant Admin : plant1@suddhantadairy.com / Plant@123');
  log('Shop 1 Admin: shop1@suddhantadairy.com / Shop@123');
  log('Shop 2 Admin: shop2@suddhantadairy.com / Shop@123');
  log('Shop 3 Admin: shop3@suddhantadairy.com / Shop@123');
  log('Delivery 1  : delivery1@suddhantadairy.com / Delivery@123');
  log('Customer    : customer@suddhantadairy.com / Customer@123');
}

if (require.main === module) {
  (async () => {
    validateEnv();
    await connectDatabase();
    await seedDatabase();
    await disconnectDatabase();
    process.exit(0);
  })().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}

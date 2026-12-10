import { connectDatabase, disconnectDatabase } from '../config/db';
import { validateEnv } from '../config/env';
import { BusinessSettings, Organization, Plant, Product } from '../models';

async function updateBrandInfo() {
  validateEnv();
  await connectDatabase();

  const address = 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth, Dist - Mandsaur, M.P. - 458880';
  const phone = '+91 7693945313, 8435324237';
  const email = 'suddhanta9@gmail.com';

  await Organization.updateMany({}, { $set: { email, phone, address } });
  await BusinessSettings.updateMany({}, { $set: { logoUrl: '/logo.jpg', email, phone, address } });
  await Plant.updateOne(
    { code: 'PLT-01' },
    {
      $set: {
        address: 'Sathkehda Road, Barkheda Ganagsa, Tehsil Garoth',
        city: 'Mandsaur',
        state: 'Madhya Pradesh',
        pincode: '458880',
        phone,
        email,
      },
    }
  );

  const imageMap: Record<string, string> = {
    'MILK-COW-1L': '/images/products/milk.jpg',
    'MILK-BUF-1L': '/images/products/milk.jpg',
    'PAN-MAL-500G': '/images/products/paneer.jpg',
    'CURD-MAT-1KG': '/images/products/curd.jpg',
    'GHEE-COW-500': '/images/products/ghee.jpg',
    'BUT-WHT-250G': '/images/products/butter.jpg',
    'CHH-MAS-500': '/images/products/lassi.jpg',
    'LAS-KES-250': '/images/products/lassi.jpg',
    'SWT-PED-500G': '/images/products/peda.jpg',
    'SWT-GLB-1KG': '/images/products/gulab-jamun.jpg',
  };

  for (const [sku, url] of Object.entries(imageMap)) {
    await Product.updateOne({ sku }, { $set: { images: [url] } });
  }

  console.log('Updated Organization, BusinessSettings, Plant PLT-01, and Product images in MongoDB!');
  await disconnectDatabase();
}

updateBrandInfo().catch((err) => {
  console.error('Failed to update brand info:', err);
  process.exit(1);
});

